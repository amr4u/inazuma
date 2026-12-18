const test=require('node:test');
const assert=require('node:assert/strict');
const lib=name=>require('../.test-dist/src/'+name+'.js');
const {localPlan,eligible}=lib('decision/local');
const {resolveActions}=lib('decision/resolve');
const {partyActions}=lib('decision/party');
const {fingerprintFields,recalledKeys,createMappings}=lib('decision/site-mappings');
const {ProfileService}=lib('profile/service');
const {ProfileVault}=lib('profile/vault');
const {MemoryProfileRepository}=lib('profile/repository');
const {birthPart,birthdayValue}=lib('decision/birthday');
const {assist}=lib('decision/assist');
const {countryValue}=lib('decision/regions');
const registration=['email','password','password','target','address','phone'];
const field=(label,extra={})=>({id:'a',group:1,label,name:'',inputType:'text',kind:'text',elementId:'',placeholder:'',context:'',autocomplete:'',filled:false,...extra});
const conflict=field('氏名 必須',{name:'username',registration});
const snapshot=(...fields)=>({url:'https://example.invalid/signup?private=yes',title:'private',fields});
const make=(id,values,sources)=>({id,name:id,sources,fields:Object.entries(values).map(([key,value])=>({key,label:key,type:'text',value}))});
const user=make('one',{family_name:'山田',given_name:'花子',email:'private@example.invalid'});
const actions=(s,p=user)=>resolveActions(s,localPlan(s,p),p).actions;
async function setup(){
 const v=new ProfileVault(new MemoryProfileRepository());await v.create('local-test-only',1200);
 const service=new ProfileService(v);await service.save(user);
 return {v,service};
}
test('ambiguous account names require positive registration evidence and no competing name',()=>{
 assert.deepEqual(actions(snapshot(conflict)),[{fieldId:'a',value:'山田花子'}]);
 for(const delta of [{autocomplete:'username'},{context:'Login'},{inputType:'password'},{label:'用户名'},
  {label:'ユーザー名'},{label:'昵称'},{registration:undefined},{elementId:'payment'},
  {registration:[...registration,'name']},{registration:[...registration,'login']},
  {registration:['target','email','password','phone','address']},{placeholder:'Login ID'}])
   assert.equal(eligible({...conflict,...delta}),false,JSON.stringify(delta));
 const plan={fields:[{fieldId:'a',profileKey:'email'}]};
 assert.deepEqual(resolveActions(snapshot(conflict),plan,user).actions,[]);
 assert.deepEqual(actions(snapshot({...conflict,filled:true})),[]);
});
test('derived full name requires explicit mapping, invalidated by path or registration context',async()=>{
 const s=snapshot(conflict), hashes=await fingerprintFields(s);
 const rules=createMappings(s,hashes,user,[{fieldId:'a',key:'full_name'}],false);
 assert.equal(recalledKeys(s,hashes,rules,user).get('a'),'full_name');
 assert.throws(()=>createMappings(s,hashes,user,[{fieldId:'a',key:'email'}],false));
 for(const other of [{...s,url:'https://example.invalid/login'},snapshot({...conflict,registration:[...registration,'birthday']})]){
   assert.equal(recalledKeys(other,await fingerprintFields(other),rules,user).size,0);
 }
});
test('shared sources stay live, preserve local values, block deletion and cycles, never copy secrets',async()=>{
 const {v,service}=await setup();
 const src=make('two',{email:'alt@example.invalid',phone:'555'});
 src.fields[1].type='secret';await service.save(src);
 const linked={...user,sources:{contact:'two'}};
 await service.save(linked);
 assert.equal(service.get('one').fields[2].value,'private@example.invalid');
 assert.equal(service.getActiveProfile().fields.at(-1).value,'alt@example.invalid');
 assert.equal(service.getActiveProfile().fields.some(f=>f.key==='phone'),false);
 await assert.rejects(service.remove('two'));
 await assert.rejects(service.save({...src,sources:{contact:'one'}}));
 src.fields[0].value='new@example.invalid';await service.save(src);
 v.lock();await v.unlock('local-test-only');
 assert.equal(service.getActiveProfile().fields.at(-1).value,'new@example.invalid');
 await service.save(user);await service.remove('two');
 assert.deepEqual(service.getActiveProfile(),user);
});
test('secondary contacts never fall back to primary or fill multiple ambiguous groups',async()=>{
 const r=field('姓名',{name:'recipientName',party:'recipient',partyGroup:1,context:'收件人'});
 const s=snapshot(r,field('密碼',{...r,id:'pass',name:'recipientPassword'}));
 assert.deepEqual(actions(s),[]);
 assert.equal((await fingerprintFields(s)).size,0);
 assert.deepEqual(partyActions(s,'recipient',make('two',{family_name:'陳',given_name:'小測'})),[{fieldId:'a',value:'陳小測'}]);
 assert.deepEqual(partyActions(snapshot(r,{...r,id:'b',partyGroup:2}),'recipient',user),[]);
});
test('calendar transitions, international dates and country codes',()=>{
 assert.equal(birthdayValue(field('生日（民國年）'),'1995-03-08'),'84');
 assert.equal(birthdayValue(field('生年月日 和暦年'),'2019-04-30'),'平成31年');
 assert.equal(birthdayValue(field('生年月日 和暦年'),'2019-05-01'),'令和元年');
 assert.equal(birthdayValue(field('生日',{placeholder:'DD/MM/YYYY'}),'1995-03-08'),'08/03/1995');
 assert.equal(birthPart(field('生日',{context:'家屬'})),undefined);
 assert.equal(countryValue(field('Country',{maxLength:2}),'日本'),'JP');
});
test('bounded anonymous AI suggestions do not replace reviewed names, budgets stop calls and errors fall back',async()=>{
 const {v,service}=await setup();await service.saveProvider('fake','fake');
 const s=snapshot(conflict), schema=service.getSchema('one'), plan=localPlan(s,schema);
 const old=global.fetch;let count=0;
 try{
  global.fetch=async(url,options)=>{
    count++;
    assert(!/private|氏名|山田|花子|example.invalid/.test(options.body));
    const body=JSON.parse(options.body);
    assert.deepEqual(body.state.fields[0].neighbours,registration);
    return new Response(JSON.stringify({result:{usage:{input_tokens:307,output_tokens:0},answers:{f0:{choice:'full',confidence:.473}}}}));
  };
  const run=keys=>assist(s,schema,plan,keys??new Map(),v,()=>true);
  const result=await run();assert.match(result.notes.get('a'),/47%/);
  assert.equal(v.read().aiUsage.tokens,307);
  await run(new Map([['a','full_name']]));assert.equal(count,1);
  await v.update(doc=>{doc.aiUsage.limit=300;});
  await run();assert.equal(count,1);
  await v.update(doc=>{doc.aiUsage.limit=500;});
  global.fetch=async()=>{count++;throw Error('offline')};
  assert.match((await run()).message,/保留本機/);
  await run();assert.equal(count,2);
  assert.equal(plan.fields[0].profileKey,'full_name');
 }finally{global.fetch=old}
});

test('pausing a key blocks linked and composed values after unlock without losing data',async()=>{
 const {v,service}=await setup();
 const source=make('source',{email:'alt@example.invalid'});
 source.fields[0].disabled=true;
 await service.save(source);
 const profile=make('one',{family_name:'林',given_name:'花',full_name:'林花',email:'original@example.invalid'},{contact:'source'});
 profile.fields[2].disabled=true;
 await service.save(profile);
 v.lock();await v.unlock('local-test-only');
 assert.deepEqual(service.resolve('one',['email','full_name']),{});
 assert.equal(service.get('source').fields[0].value,'alt@example.invalid');
 assert.equal(service.getSchema('one').fields.length,2);
 assert.equal(actions(snapshot(field('姓名')),service.getActiveProfile()).length,0);
 source.fields[0].disabled=false;await service.save(source);
 assert.equal(service.resolve('one',['email']).email,'alt@example.invalid');
 profile.fields[3].disabled=true;await service.save(profile);
 assert.deepEqual(service.resolve('one',['email']),{});
});

test('semantic memory tolerates regenerated IDs, reads legacy hashes and refuses ambiguous duplicates',async()=>{
 const old=field('Email',{autocomplete:'email',name:'random-1',inputType:'email'});
 const s=snapshot(old);
 const hashes=await fingerprintFields(s);
 const rules=createMappings(s,hashes,user,[{fieldId:'a',key:'email'}],false);
 const updated={...old,id:'b',name:'random-2'};
 const next=snapshot(field('住所'),updated);
 assert.equal(recalledKeys(next,await fingerprintFields(next),rules,user).get('b'),'email');
 const duplicate=snapshot(old,updated);
 assert.equal((await fingerprintFields(duplicate)).size,0);
 const legacy=require('node:crypto').createHash('sha256')
  .update(JSON.stringify([1,'email','email','','Email','random-1','',null,null])).digest('hex');
 assert.equal(recalledKeys(s,hashes,[{...rules[0],fingerprint:legacy}],user).get('a'),'email');
});

test('address line and floor signals never borrow unrelated names or address values',()=>{
 const profile=make('p',{address:'1 Test',building:'Unit 3',middle_name:'Lee',city:'Toronto',prefecture:'ON'});
 for(const [name,value] of [['address-level1','ON'],['address-level2','Toronto'],['homeAddrLine1','1 Test'],['address-line2','Unit 3']])
   assert.equal(actions(snapshot(field('',{name})),profile)[0].value,value);
 assert.equal(eligible(field('Floor',{autocomplete:'additional-name'})),false);
 assert.equal(eligible(field('',{name:'address-line3'})),false);
 assert.equal(eligible(field('Address',{inputType:'search'})),false);
 assert.equal(actions(snapshot(field('Street Address',{inputType:'search',autocomplete:'street-address'})),profile)[0].value,'1 Test');
});

test('contradictory name signals stay review-only, whether a high-confidence AI is right or wrong',async()=>{
 const {v,service}=await setup();await service.saveProvider('mock','mock');
 const saved=global.fetch;
 try{
  for(const key of ['family name','given name']){
   const s=snapshot(field('First name',{name:'last_name'}),field('Email',{id:'b',name:'private-id',inputType:'email'}));
   const schema=service.getSchema('one'),plan=localPlan(s,schema);
   assert.equal(plan.fields[0].profileKey,'family_name');
   global.fetch=async(_,opts)=>{
    const req=JSON.parse(opts.body);
    const id=Object.keys(req.questions.f0.criteria).find(k=>req.questions.f0.criteria[k]===key);
    assert.deepEqual(req.state.fields[0].near,['target','email']);
    assert(!/private|last_name|First name|example.invalid/.test(opts.body));
    return new Response(JSON.stringify({result:{usage:{total_tokens:100},answers:{f0:{choice:id,confidence:.999}}}}));
   };
   const result=await assist(s,schema,plan,new Map(),v,()=>true);
   assert.match(result.notes.get('a'),key==='family name'?/同意/:/另建議/);
   assert.equal(plan.fields[0].profileKey,'family_name');
   assert.equal(result.agreed.size,0);
  }
 }finally{global.fetch=saved}
});

test('multilingual payment controls remain outside analysis, even with generic IDs',()=>{
 for(const label of ['Kartennummer','Kartenmarke','Name auf der Karte','Titulaire','Prüfnummer','Numéro de carte','gültig bis','KKMonth','CCNr'])
  assert.equal(eligible(field(label,{name:'name'})),false,label);
});
test('extension uses only an explicitly identified numeric business extension',()=>{
 const f=field('分機',{name:'extension',autocomplete:'tel-extension',inputType:'tel'});
 assert.deepEqual(actions(snapshot(f),make('work',{extension:'047',phone:'123456'})),[{fieldId:'a',value:'047'}]);
 assert.deepEqual(actions(snapshot(f),make('work',{extension:'not digits',phone:'123456'})),[]);
 assert.equal(eligible({...f,name:'password'}),false);
});

test('one AI batch per preview, no overflow, no guessing from invalid or absent answers',async()=>{
 const {v,service}=await setup();
 await service.saveProvider('mock','mock');
 await v.update(doc=>{doc.aiUsage={month:new Date().toISOString().slice(0,7),requests:0,tokens:0,limit:500,unknown:0}});
 const fields=Array.from({length:68},(_,i)=>field('Name (last)',{id:'private-'+i,name:'entry'+i}));
 const s=snapshot(...fields),schema=service.getSchema('one'),plan=localPlan(s,schema);
 const saved=global.fetch;
 let calls=0;
 try{
  global.fetch=async(_,opts)=>{
   calls++;
   const req=JSON.parse(opts.body);
   assert.equal(Object.keys(req.questions).length,64);
   assert(!/private-|Name \(last\)|山田|example.invalid/.test(opts.body));
   return new Response(JSON.stringify({answers:{
    f0:{choice:'p0',confidence:.95},f1:{choice:'p0',confidence:2},
    f2:{choice:'p999',confidence:1},f3:{choice:'p1',confidence:.4},
    f64:{choice:'p0',confidence:1}
   }}));
  };
  const run=()=>assist(s,schema,plan,new Map(),v,()=>true);
  const result=await run();
  assert.deepEqual([...result.agreed],['private-0']);
  assert.match(result.message,/64/);
  assert.equal(v.read().aiUsage.unknown,1);
  await run();
  assert.equal(calls,1);
 }finally{global.fetch=saved}
});

test('secondary names preserve surname semantics and reject contradictory hints and repeated roles',()=>{
  const makeField=(id,label,extra={})=>field(label,{id,context:'Family member #2',party:'family',partyGroup:7,...extra});
  const surname=makeField('s','Family name',{name:'familyName'});
  const given=makeField('g','Given name');
  const second=make('two',{family_name:'Example',given_name:'Blair',full_name:'Blair Example'});
  const both=snapshot(surname,given);
  assert.deepEqual(actions(both),[]);
  assert.deepEqual(partyActions(both,'family',second),[
    {fieldId:'s',value:'Example'}, {fieldId:'g',value:'Blair'}
  ]);
  const conflicting=makeField('c','Last name',{autocomplete:'section-test given-name'});
  assert.deepEqual(partyActions(snapshot(conflicting),'family',second),[]);
  const occupied=makeField('prior','Surname',{filled:true});
  assert.deepEqual(partyActions(snapshot(occupied,surname,given),'family',second),[{fieldId:'g',value:'Blair'}]);
  assert.deepEqual(partyActions(snapshot({...occupied,partyGroup:8},given),'family',second),[]);
});

test('unassigned and nested contacts receive no primary, remembered or external suggestions',async()=>{
  const other=field('Email',{context:'Passenger 1',party:'unassigned',partyGroup:4,inputType:'email'});
  const family=field('City',{id:'b',context:'家屬',party:'family',partyGroup:5,otherContexts:['聯絡資料']});
  const s=snapshot(other,family);
  const p=make('one',{email:'owner@example.invalid',city:'North'});
  const forced={fields:[{fieldId:'a',profileKey:'email'},{fieldId:'b',profileKey:'city'}]};
  assert.deepEqual(resolveActions(s,forced,p,true).actions,[]);
  assert.equal((await fingerprintFields(s)).size,0);
  const plan=localPlan(s,p);
  const result=await assist(s,p,plan,new Map(),{read(){throw Error('should not open provider settings')}},()=>true);
  assert.equal(result.agreed.size,0);
  assert.deepEqual(partyActions(snapshot(family),'family',p),[{fieldId:'b',value:'North'}]);
  assert.deepEqual(partyActions(snapshot({...family,otherContexts:['Payment']}),'family',p),[]);
  assert.deepEqual(partyActions(snapshot({...family,partyConflict:true}),'family',p),[]);
});

test('truncated scans cannot prove a remembered mapping or a second person is unique',async()=>{
  const owner=field('Email',{inputType:'email'});
  const contact=field('Email',{id:'b',context:'家屬',party:'family',partyGroup:5,inputType:'email'});
  const full=snapshot(owner,contact);
  assert.equal((await fingerprintFields(full)).size,1);
  assert.equal(partyActions(full,'family',user).length,1);
  const partial={...full,truncated:true};
  assert.equal((await fingerprintFields(partial)).size,0);
  assert.deepEqual(partyActions(partial,'family',user),[]);
});

test('a duplicated legacy site exclusion or approval blocks every semantic twin until unique again',async()=>{
 const old=field('Email',{name:'random-1',inputType:'email',autocomplete:'email'});
 const twin={...old,id:'b',name:'random-2'};
 const legacy=require('node:crypto').createHash('sha256')
  .update(JSON.stringify([1,'email','email','','Email','random-1','',null,null])).digest('hex');
 for(const fields of [[old,twin],[twin,old]]){
   const s=snapshot(...fields);
   const hashes=await fingerprintFields(s);
   assert.equal(hashes.size,0);
   assert.equal(recalledKeys(s,hashes,[],user).size,0);
   for(const key of [null,'email']){
     const rules=[{fingerprint:legacy,key}];
     const recalled=recalledKeys(s,hashes,rules,user);
     assert.equal(recalled.get('a'),null);
     assert.equal(recalled.get('b'),null);
     const unique=snapshot(old);
     assert.equal(recalledKeys(unique,await fingerprintFields(unique),rules,user).get('a'),key);
   }
 }
});

test('contact ambiguity and duplicate skips leave no candidates before provider lookup',async()=>{
 const profile=make('fixture',{given_name:'Robin',email:'robin@example.invalid'});
 const schema={id:profile.id,name:profile.name,fields:profile.fields.map(({value,...rest})=>rest)};
 const mail=field('Email',{name:'mail',inputType:'email',autocomplete:'email'});
 const original=snapshot(mail);
 const rules=createMappings(original,await fingerprintFields(original),profile,[{fieldId:'a',key:null}],false);
 const s=snapshot(mail,{...mail,id:'b',name:'other'},
  field('Email',{id:'c',party:'unassigned',context:'Guest 2'}),
  field('Email',{id:'d',party:'unassigned',repeatedContact:true,context:'Contact'}),
  field('Given name',{id:'e',captionConflict:true}),
  field('Given name',{id:'f'}));
 const hashes=await fingerprintFields(s);
 assert.deepEqual([...hashes.keys()],['f']);
 const remembered=recalledKeys(s,hashes,rules,profile);
 assert.deepEqual([...remembered.keys()],['a','b']);
 const plan=localPlan(s,schema);
 for(const decision of plan.fields)if(remembered.has(decision.fieldId))
  decision.profileKey=remembered.get(decision.fieldId);
 let reads=0;
 // No credentials, provider or request. Count entry into provider lookup itself.
 const empty={read(){reads++;return {providers:[]}}};
 const result=await assist(s,schema,plan,remembered,empty,()=>true);
 assert.equal(reads,0);
 assert.equal(result.agreed.size,0);
 assert.deepEqual(resolveActions(s,plan,profile).actions,[{fieldId:'f',value:'Robin'}]);
 const weak=snapshot(field('Reference'));
 const skipped=await assist(weak,schema,localPlan(weak,schema),new Map(),empty,()=>true);
 assert.equal(reads,0);
 assert.match(skipped.abstained.get('a'),/匿名線索不足/);
 // Positive control: a distinguishable unresolved field reaches configuration lookup.
 const other=snapshot(field('Contact mail'));
 const unavailable=await assist(other,schema,localPlan(other,schema),new Map(),empty,()=>true);
 assert.ok(reads>0);
 assert.match(unavailable.message,/未啟用/);
});

test('unrelated names cannot be authorized by an autocomplete token, AI, memory or a forced decision',async()=>{
 const owner=make('owner',{given_name:'Robin',family_name:'Example',full_name:'Robin Example'});
 const s=snapshot(...['Your project name','Name of your dog','School name','Pet’s first name'].map(
   (label,i)=>field(label,{id:'other-'+i,autocomplete:'given-name',name:'first_name'})));
 assert.equal((await fingerprintFields(s)).size,0);
 assert.deepEqual(actions(s,owner),[]);
 const force={fields:s.fields.map(f=>({fieldId:f.id,profileKey:'given_name'}))};
 assert.deepEqual(resolveActions(s,force,owner).actions,[]);
 const ai=await assist(s,owner,localPlan(s,owner),new Map(),{read(){throw Error('unexpected lookup')}},()=>true);
 assert.equal(ai.agreed.size,0);
});

test('abbreviations are complete identifier tokens, not suffixes of ordinary words',()=>{
 const labels=['School name','Shelf name','Travel name','Ritual name','Corresponding local name','ShelfName'];
 const owner=make('fixture',{given_name:'Robin',family_name:'Example'});
 for(const label of labels)for(const source of ['label','name','elementId','placeholder']){
   const f=field('',{[source]:label});
   assert.deepEqual(actions(snapshot(f),owner),[],source+' '+label);
 }
 for(const [code,expected] of [['sender.fname','Robin'],['record[lname]','Example'],['buyerFName','Robin'],['user_lname','Example']]){
   assert.deepEqual(actions(snapshot(field('',{name:code})),owner),[{fieldId:'a',value:expected}]);
 }
});

test('contact word fragments, technical addresses and form questions are not profile fields',async()=>{
 const profile=make('fixture',{given_name:'Robin',company:'Sample Workshop',address:'1 Sample Lane',
   city:'Delft',prefecture:'Sample Province',email:'robin@example.invalid',phone:'0200000000',postal_code:'1234AB'});
 const captions=['Capacity','Publicity','Electricity','Real estate','Headphones','Microphone','Mobile device',
   'Phone model','Phone manufacturer','Company headcount','Organization size','Company website',
   'Email subject','Describe your city','Email notification frequency','May we email you?',
   'IP address','Device IP address','MAC address','Web address','ZIP archive','School address','Employer address'];
 for(const caption of captions){
   for(const source of ['label','name','elementId','placeholder']){
     const s=snapshot(field('',{[source]:caption}));
     assert.deepEqual(actions(s,profile),[],caption+' '+source);
   }
 }
 const good={'Address city':'Delft',shipAddress:'1 Sample Lane',membershipAddress:'1 Sample Lane',billingCity:'Delft',shippingcity:'Delft',homePhone:'0200000000',
   'user[phone]':'0200000000','Telephone':'0200000000','State / Province':'Sample Province',
   'Postal code':'1234AB','E-mail address':'robin@example.invalid','Company name':'Sample Workshop'};
 for(const [name,value] of Object.entries(good)){
   assert.deepEqual(actions(snapshot(field('',{name})),profile),[{fieldId:'a',value}],name);
 }
});

test('an incompatible native type cannot be forced by a site mapping or model',async()=>{
 const owner=make('fixture',{given_name:'Robin',email:'robin@example.invalid',phone:'0200000000'});
 const s=snapshot(field('Name (first)',{inputType:'email'}),
   field('Contact',{inputType:'tel',autocomplete:'email',id:'b'}),
   field('First name',{inputType:'tel',id:'c'}));
 assert.equal((await fingerprintFields(s)).size,0);
 assert.deepEqual(actions(s,owner),[]);
 const forced={fields:s.fields.map(f=>({fieldId:f.id,profileKey:'email'}))};
 assert.deepEqual(resolveActions(s,forced,owner).actions,[]);
 const ai=await assist(s,owner,localPlan(s,owner),new Map(),{read(){throw Error('unexpected lookup')}},()=>true);
 assert.equal(ai.agreed.size,0);
});

test('stored native-type conflicts are not recalled, even with a legacy fingerprint',async()=>{
 const {mappingIdentity}=lib('decision/site-mappings');
 const {createHash}=require('node:crypto');
 const owner=make('fixture',{given_name:'Robin',email:'robin@example.invalid',phone:'0200000000',postal_code:'1234AB'});
 const bad=[
  field('First name',{inputType:'tel',id:'name'}),
  field('City',{inputType:'tel',id:'town'}),
  field('Contact mail',{inputType:'tel',id:'mail'}),
  field('姓',{inputType:'tel',autocomplete:'family-name',id:'family'}),
  field('Name (first)',{inputType:'email',id:'first'}),
  field('Postal code',{inputType:'email',id:'postal-mail'}),
  field('Contact',{inputType:'tel',autocomplete:'section-test shipping email',id:'bad-tel'}),
  field('Contact',{inputType:'email',autocomplete:'tel-local',id:'bad-email'})
 ];
 const good=[
  field('Telephone',{inputType:'tel',id:'tel'}),
  field('Postal code',{inputType:'tel',autocomplete:'postal-code',id:'postal'}),
  field('Email',{inputType:'email',id:'email'}),
  field('First name',{inputType:'text',id:'valid-name'})
 ];
 const s=snapshot(...bad,...good);
 const hashes=await fingerprintFields(s);
 assert.deepEqual([...hashes.keys()],good.map(f=>f.id));
 const stale=new Map(bad.map(f=>[f.id,createHash('sha256').update(mappingIdentity(f,s.url).signature).digest('hex')]));
 const records=JSON.parse(JSON.stringify(bad.map(f=>({origin:new URL(s.url).origin,profileId:owner.id,
  fingerprint:stale.get(f.id),key:f.inputType==='tel'?'phone':'email'}))));
 const correctlyRemapped=recalledKeys(s,hashes,records,owner);
 assert.equal(correctlyRemapped.size,0);
 // Independently test the guard on a preexisting in-memory fingerprint.
 const defended=recalledKeys(s,stale,records,owner);
 assert.deepEqual([...defended.values()],bad.map(()=>null));
 for(const f of bad)
  assert.throws(()=>createMappings(s,stale,owner,[{fieldId:f.id,key:f.inputType==='tel'?'phone':'email'}],false));
 const forced={fields:bad.map(f=>({fieldId:f.id,profileKey:f.inputType==='tel'?'phone':'email'}))};
 assert.deepEqual(resolveActions(s,forced,owner).actions,[]);
 assert.deepEqual(actions(s,owner),[
  {fieldId:'tel',value:'0200000000'},{fieldId:'postal',value:'1234AB'},
  {fieldId:'email',value:'robin@example.invalid'},{fieldId:'valid-name',value:'Robin'}
 ]);
});

test('a telephone keypad must not resolve conflicting telephone and postal semantics',async()=>{
 const owner=make('fixture',{phone:'0200000000',postal_code:'1234AB'});
 const s=snapshot(
  field('Postal code',{id:'a',inputType:'tel',autocomplete:'tel'}),
  field('Phone number',{id:'b',inputType:'tel',autocomplete:'postal-code'}),
  field('Postal code',{id:'c',inputType:'tel',autocomplete:'postal-code'}),
  field('Phone number',{id:'d',inputType:'tel',autocomplete:'tel'}),
  field('Contact',{id:'e',inputType:'tel',autocomplete:'tel'}),
  field('Contact',{id:'f',inputType:'tel',autocomplete:'postal-code'}));
 const hashes=await fingerprintFields(s);
 assert.deepEqual([...hashes.keys()],['c','d','e','f']);
 assert.deepEqual(actions(s,owner),[
  {fieldId:'c',value:'1234AB'},{fieldId:'d',value:'0200000000'},
  {fieldId:'e',value:'0200000000'},{fieldId:'f',value:'1234AB'}
 ]);
 const forced={fields:[
  {fieldId:'a',profileKey:'phone'},{fieldId:'b',profileKey:'postal_code'},
  {fieldId:'c',profileKey:'phone'},{fieldId:'d',profileKey:'postal_code'},
  {fieldId:'e',profileKey:'postal_code'},{fieldId:'f',profileKey:'phone'}
 ]};
 assert.deepEqual(resolveActions(s,forced,owner).actions,[]);
 for(const {fieldId,profileKey} of forced.fields) {
  assert.throws(()=>createMappings(s,hashes,owner,[{fieldId,key:profileKey}],false));
 }
});

test('explicit postal halves preserve genuine 3+4 formatting without rewriting other splits',()=>{
 const s=snapshot(field('郵便番号（上３桁）',{id:'first',maxLength:3}),
                  field('郵便番号（下４桁）',{id:'last',maxLength:4}));
 for(const postal_code of ['1600000','160-0000','〒１６０－００００','160 0000'])
  assert.deepEqual(actions(s,make('test',{postal_code})),[
   {fieldId:'first',value:'160'},{fieldId:'last',value:'0000'}]);
 for(const postal_code of ['1-600-000','16-00000','1600-000','160--0000','106001','160/0000'])
  assert.deepEqual(actions(s,make('test',{postal_code})),[],postal_code);
});

test('Taiwan floor and building names are distinct and the room stays in sequence',()=>{
 const p=make('tw',{street:'測試路',number:'8',floor:'7',room:'3',building:'測試大樓'});
 const form=labels=>snapshot(...labels.map((s,i)=>field(s,{id:String(i),context:'地址'})));
 for(const label of ['樓','樓層']){
  assert.deepEqual(actions(form(['路名','號',label,'室','大樓名稱']),p).map(a=>a.value),
    ['測試路','8','7','3','測試大樓']);
 }
 assert.deepEqual(actions(form(['樓層','大樓名稱']),p).map(a=>a.value),['7','測試大樓']);
 assert.deepEqual(actions(form(['樓層']),make('other',{building:'Tower'})),[]);
 assert.deepEqual(actions(form(['大樓名稱','樓層','室號']),p).map(a=>a.value),['測試大樓','7','3']);
 const scoped=make('tw',{street:'測試路',building:'測試大樓',floor:'7',subfloor:'1',room:'3'});
 const run=snapshot(...['路名','大樓名稱','樓層','之','室號'].map((s,i)=>field(s,{id:String(i)})));
 assert.deepEqual(actions(run,scoped).map(a=>a.value),['測試路','測試大樓','7','1','3']);
 assert.deepEqual(actions(snapshot(field('室號',{context:'會議室預約'})),scoped),[]);
});

test('mixed name review keeps its fixed choices without leaking unrelated profile categories',async()=>{
 const {v,service}=await setup();
 await service.saveProvider('offline','offline');
 const page=snapshot(conflict,field('Contact mail',{id:'b'}));
 const schema=service.getSchema('one');
 const previous=global.fetch;
 let questions;
 try {
  global.fetch=async(_,init)=>{
   questions=JSON.parse(init.body).questions;
   return new Response(JSON.stringify({result:{answers:{
    f0:{choice:'full',confidence:.98},f1:{choice:'p0',confidence:.95}
   }}}));
  };
  const result=await assist(page,schema,localPlan(page,schema),new Map(),v,()=>true);
  assert.deepEqual(Object.keys(questions.f0.criteria),['skip','full']);
  assert.deepEqual(Object.keys(questions.f1.criteria),['skip','p0']);
  assert.equal(questions.f1.criteria.p0,'email');
  assert.match(result.notes.get('a'),/98%/);
  assert.deepEqual([...result.agreed],['b']);
 } finally { global.fetch=previous; }
});
