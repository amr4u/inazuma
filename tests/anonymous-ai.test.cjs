const test=require('node:test');
const assert=require('node:assert/strict');
const {choices,expected,field,snapshot,comparison}=require('./anonymous-cases.cjs');
const lib=name=>require('../.test-dist/src/'+name+'.js');
const {eligible,localPlan}=lib('decision/local');
const {resolveActions}=lib('decision/resolve');
const {assist}=lib('decision/assist');
const {CloudflareClefOmniProvider}=lib('providers/clef-omni');

// Synthetic labels stay in the local fixtures. Never execute the original
// witness scripts: they assert that a *bad* recommendation was produced.
const vocabulary=[
  ["Příjmení", "family_name"],
  ["Křestní jméno", "given_name"],
  ["Nazwisko", "family_name"],
  ["Imię", "given_name"],
  ["Achternaam", "family_name"],
  ["Voornaam", "given_name"],
  ["Soyadı", "family_name"],
  ["Adı", "given_name"],
  ["성", "family_name"],
  ["이름", "given_name"],
  ["Nom de famille", "family_name"],
  ["Prénom", "given_name"],
  ["Apellido", "family_name"],
  ["Nombre", "given_name"],
  ["Mobiltelefon", "phone"],
  ["Nr. kontaktowy", "phone"],
  ["E-posta", "email"],
  ["Indirizzo", "address"],
  ["Ulice", "address"],
  ["Město", "city"],
  ["Miasto", "city"]
];
const paired=[
  ["Příjmení", "family-name", "family_name"],
  ["Křestní jméno", "given-name", "given_name"],
  ["Soyadı", "family-name", "family_name"],
  ["Adı", "given-name", "given_name"],
  ["Nr. kontaktowy", "tel", "phone"],
  ["Ulice", "street-address", "address"],
  ["Město", "address-level2", "city"]
];
const profile={id:'synthetic',name:'Synthetic local-only',fields:choices.map(key=>({
  key,type:'text',label:'local-only '+key,value:'local-only-'+key
}))};
const schema=comparison().schema;

async function simulate(page,confidence,answers){
  const doc={providers:[{id:'cloudflare-clef-omni',accountId:'offline',token:'offline'}]};
  const vault={read:()=>doc,update:async fn=>fn(doc)};
  const bodies=[];
  const plan=localPlan(page,schema);
  const local=resolveActions(page,plan,profile).actions;
  const original=global.fetch;
  try{
    global.fetch=async (_,init)=>{
      const request=JSON.parse(init.body);
      bodies.push(request);
      const result={};
      for(const [i,key] of answers.entries()){
        const criteria=request.questions['f'+i]?.criteria??{};
        const choice=Object.keys(criteria).find(k=>criteria[k]===key?.replaceAll('_',' '));
        result['f'+i]={type:'choice',choice:choice??'skip',confidence};
      }
      return new Response(JSON.stringify({success:true,result:{answers:result,usage:{total_tokens:0}}}));
    };
    const ai=await assist(page,schema,plan,new Map(),vault,()=>true);
    return {local,bodies,ai,actions:resolveActions(page,plan,profile).actions,
      plan:plan.fields.map(decision=>decision.profileKey),usage:doc.aiUsage};
  } finally { global.fetch=original; }
}

test('0425: seven locally unresolved labels lose their roles before transmission',async()=>{
  const distinct=new Set(),missing=[];
  assert.equal(vocabulary.length,21);
  for(const [caption,key] of vocabulary){
    const page=snapshot([field(caption)]);
    const matched=localPlan(page,schema).fields[0].profileKey;
    if(matched){assert.equal(matched,key);continue;}
    missing.push(key);
    let signal;
    const adapter=new CloudflareClefOmniProvider('offline','offline',async(_,init)=>{
      signal=JSON.parse(init.body).state.fields[0];
      return new Response('{"result":{"answers":{}}}');
    },page);
    await adapter.decide(page,schema);
    distinct.add(JSON.stringify(signal));
    assert.deepEqual(signal,{id:'f0',kind:'text',hints:[],required:true,near:['target']});
  }
  assert.deepEqual(missing,paired.map(([, ,key])=>key));
  assert.equal(distinct.size,1);
});

test('0455: standard tokens resolve all seven examples, absent, edited and excluded controls stay untouched',()=>{
  let runs=0;
  for(const [caption,token,key] of paired){
    for(const mode of ['absent','semantic','manual','excluded']){
      const item=field(caption,0,{autocomplete:mode==='absent'?'':mode==='excluded'?'one-time-code':token,
        filled:mode==='manual'});
      const page=snapshot([item]);
      const actions=resolveActions(page,localPlan(page,schema),profile).actions;
      if(mode==='semantic')assert.deepEqual(actions,[{fieldId:item.id,value:'local-only-'+key}]);
      else assert.deepEqual(actions,[]);
      if(mode==='absent')assert.ok(eligible(item));
      if(mode==='excluded')assert.ok(!eligible(item));
      runs++;
    }
  }
  assert.equal(runs,28);
});

test('0525: an identical 99% answer cannot populate either isolated name',async()=>{
  let writes=0,requests=0;
  for(const [label] of paired.slice(0,2)){
    const r=await simulate(snapshot([field(label)]),.99,['family_name']);
    assert.deepEqual(r.local,[]);
    writes+=r.actions.length;
    requests+=r.bodies.length;
  }
  assert.deepEqual({writes,requests},{writes:0,requests:0});
});

test('0555: order, neighbors, length and certainty do not disambiguate weak signals',async()=>{
  const failures=[];
  for(const first of [0,2])for(const confidence of [.89,.9,.99,1]){
    const page=snapshot(paired.slice(first,first+2).map(([label],i)=>field(label,i)));
    const r=await simulate(page,confidence,['family_name','family_name']);
    assert.deepEqual(r.local,[]);
    if(r.actions.length || r.ai.agreed.size || r.bodies.length || r.usage)
      failures.push({first,confidence,actions:r.actions.length,requests:r.bodies.length});
  }
  assert.deepEqual(failures,[]);
});

test('weak local-only metadata stays out of a mixed request, and never gets a suggestion',async()=>{
  const weak=['Reference','Contact','Mail route','Name detail','Name of first applicant','Last day','First class',
    'Contact mailing preference','Course name','Mail delivery',''].map((label,i)=>
      field(label,i,{context:'first contact',name:'entry'+i,placeholder:'mail route',maxLength:30+i}));
  const strong=field('Contact mail',weak.length);
  const page=snapshot([...weak,strong]);
  const r=await simulate(page,1,['email']);
  assert.deepEqual(r.local,[]);
  assert.deepEqual(r.actions,[{fieldId:strong.id,value:'local-only-email'}]);
  assert.deepEqual([...r.ai.agreed],[strong.id]);
  assert.equal(r.bodies.length,1);
  assert.deepEqual(Object.keys(r.bodies[0].questions),['f0']);
  assert.deepEqual(r.bodies[0].state.fields[0].hints,['contact','mail']);
  const unrelated=weak.find(f=>f.label==='Course name');
  assert.equal(eligible(unrelated),false);
  assert.deepEqual([...r.ai.abstained.keys()],weak.filter(f=>f!==unrelated).map(f=>f.id));
});

test('distinguishable comparison requires matching evidence, one request, unchanged threshold and no raw metadata',async()=>{
  for(const confidence of [.7999,.89,.90,.99,1]){
    const {page}=comparison();
    const r=await simulate(page,confidence,expected);
    assert.equal(r.bodies.length,1);
    assert.deepEqual(r.local,[]);
    const body=r.bodies[0];
    assert.deepEqual(body.state.fields.map(f=>f.hints),[['first','name'],['last','name'],['contact','mail']]);
    assert.ok(!/fixture\.invalid|local-only|Name \(|Contact mail|entry\d|test-\d/.test(JSON.stringify(body)));
    assert.deepEqual(r.plan,confidence>=.9?expected:[null,null,null]);
    assert.equal(r.actions.length,confidence>=.9?3:0);
    assert.equal(r.ai.agreed.size,r.actions.length);
    assert.equal(r.usage.requests,1);
  }
  const {page}=comparison();
  const wrong=await simulate(page,1,['family_name','given_name','city']);
  assert.deepEqual(wrong.actions,[]);
  assert.equal(wrong.ai.agreed.size,0);
  assert.equal(wrong.ai.abstained.size,3);
});

test('a clear phrase cannot override missing public data, prior choices, or identity exclusions',async()=>{
  const page=snapshot([
    field('Name (first)',0,{filled:true}),
    field('Name (last)',1,{party:'unassigned'}),
    field('Contact mail',2,{captionConflict:true}),
    field('Contact mail',3),
    field('Name (first)',4),
    field('Name (last)',5),
    field('Name (first)',6,{inputType:'number'}),
    field('Contact mail',7,{kind:'textarea',inputType:'textarea'})
  ]);
  const restricted={...schema,fields:[{key:'email',label:'private',type:'secret'},
    {key:'family_name',label:'Last name',type:'text'}]};
  const remembered=new Map([['test-5',null]]);
  const plan=localPlan(page,restricted);
  const ai=await assist(page,restricted,plan,remembered,
    {read(){throw Error('provider settings must be untouched')}},()=>true);
  assert.deepEqual([...ai.agreed],[]);
  assert.deepEqual([...ai.abstained.keys()],['test-3','test-4','test-6','test-7']);
  for(const i of [3,4])assert.match(ai.abstained.get('test-'+i),/沒有可用/);
  for(const i of [6,7])assert.match(ai.abstained.get('test-'+i),/匿名線索不足/);
});

test('only fixed vocabulary survives equivalent punctuation and unrelated metadata',async()=>{
  const page=snapshot(['Your NAME: (FIRST)*','Ｎａｍｅ（Ｌａｓｔ）','Mail for contact'].map((label,i)=>
    field(label,i,{name:'private_entry'+i,placeholder:'local-only',context:'shipping first address'})));
  const result=await simulate(page,.95,expected);
  assert.deepEqual(result.local,[]);
  assert.deepEqual(result.plan,expected);
  const signals=result.bodies[0].state.fields;
  assert.deepEqual(signals.map(f=>f.hints),[['first','name'],['last','name'],['contact','mail']]);
  assert.ok(!/private_entry|shipping|local-only|FIRST|Ｌａｓｔ/.test(JSON.stringify(signals)));
});

test('frozen anonymous replay measures raw errors separately from accepted suggestions',async()=>{
  const {replay}=require('../scripts/clef-comparison.cjs');
  const empty={correct:0,wrong:0,omitted:3};
  const good=await replay(['p1=0.9','p0=1','p2=0.99']);
  assert.equal(good.externalRequests,0);
  assert.deepEqual(good.baseline,empty);
  assert.deepEqual(good.accepted,{correct:3,wrong:0,omitted:0});
  assert.equal(good.additionalCorrect,3);
  const mixed=await replay(['p0=1','p0=0.7999','skip=0.9']);
  assert.deepEqual(mixed.raw,{correct:1,wrong:1,omitted:1});
  assert.deepEqual(mixed.accepted,empty);
  assert.deepEqual((await replay(['missing','p2=1','missing'])).accepted,empty);
  await assert.rejects(replay(['p0=1','p1=2','missing']));
  await assert.rejects(replay(['--live']));
});

test('ja, en and zh-TW replay separates local coverage, AI uplift and unsafe guesses',async()=>{
  const rows=[
    ['ja',['名（下の名前）','姓（名字）','メールアドレス'],['入力欄 A','入力欄 B','連絡先の種類']],
    ['en',['Given name','Family name','Email address'],['Entry A','Entry B','Contact method']],
    ['zh-TW',['名字','姓氏','電子郵件'],['資料欄 A','資料欄 B','聯絡方式類別']],
  ];
  const tokens=['given-name','family-name','email'];
  const baselineFor=page=>resolveActions(page,localPlan(page,schema),profile).actions;
  const correct=keys=>keys.map((key,i)=>({fieldId:'test-'+i,value:'local-only-'+key}));
  for(const [locale,clear,weak] of rows){
    const localPage=snapshot(clear.map((label,i)=>field(label,i,{autocomplete:tokens[i]})));
    const local=await simulate(localPage,1,['family_name','given_name','city']);
    assert.deepEqual(baselineFor(localPage),correct(expected),locale);
    assert.deepEqual(local.actions,correct(expected),locale);
    assert.equal(local.bodies.length,0,locale);

    const weakPage=snapshot(weak.map((label,i)=>field(label,i)));
    const unknown=await simulate(weakPage,1,['family_name','family_name','email']);
    assert.deepEqual(baselineFor(weakPage),[],locale);
    assert.deepEqual(unknown.actions,[],locale);
    assert.equal(unknown.bodies.length,0,locale);
  }
  const english=comparison().page;
  const good=await simulate(english,1,expected);
  const wrong=await simulate(english,1,['family_name','given_name','city']);
  assert.deepEqual(good.local,[]);
  assert.deepEqual(good.actions,correct(expected));
  assert.deepEqual(wrong.actions,[]);
  assert.equal(good.bodies.length,1);
  assert.equal(wrong.bodies.length,1);
});

test('one contact-mail question discloses only the matching standard category',async()=>{
 const {bodies,actions}=await simulate(snapshot([field('Contact mail')]),1,['email']);
 assert.equal(actions.length,1);
 const {skip,...offered}=bodies[0].questions.f0.criteria;
 assert.ok(skip);
 assert.deepEqual(Object.values(offered),['email']);
});

test('a category needed only beyond the batch limit stays out of all 64 questions',async()=>{
 const page=snapshot(Array.from({length:65},(_,i)=>field(i===64?'Contact mail':'Name (last)',i)));
 const {bodies,ai}=await simulate(page,1,[]);
 assert.equal(bodies.length,1);
 const questions=Object.values(bodies[0].questions);
 assert.equal(questions.length,64);
 for(const {criteria:{skip,...offered}} of questions){
  assert.ok(skip);
  assert.deepEqual(Object.values(offered),['family name']);
 }
 assert.match(ai.abstained.get('test-64'),/上限/);
});
