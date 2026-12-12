const test=require('node:test');
const assert=require('node:assert/strict');
const {localPlan}=require('../.test-dist/src/decision/local.js');
const {resolveActions}=require('../.test-dist/src/decision/resolve.js');
const {CloudflareClefOmniProvider}=require('../.test-dist/src/providers/clef-omni.js');
const field=(label,i)=>({label,id:'id'+i,name:'',placeholder:'',autocomplete:'',context:'',filled:false,inputType:'text',kind:'text'});
const profile={fields:Object.entries({family_name:'山田',given_name:'花子',family_name_kana:'やまだ',
  given_name_kana:'ハナコ',postal_code:'150-0002',phone:'03-1234-5678',address:'若葉町2-3-4 架空棟101',
  email:'test@example.test',password:'private',employee_id:'employee-1'}).map(([key,value])=>({
    key,value,label:key,type:key==='password'?'secret':'text'
  }))};
function fill(labels) {
  const snapshot={fields:labels.map(field)};
  return resolveActions(snapshot,localPlan(snapshot,profile),profile).actions.map(a=>a.value);
}
test('Japanese family and given names, kana, postal and phone segments, parcel',()=>{
  assert.deepEqual(fill(['氏名','セイ','めい','郵便番号（前3桁）','郵便番号（後4桁）','市外局番','市内局番','加入者番号','番地のみ']),
    ['山田 花子','ヤマダ','はなこ','150','0002','03','1234','5678','2-3-4']);
});
test('do not guess an ambiguous split or truncate data',()=>{
  const f={...field('メールアドレス',1),maxLength:3};
  assert.equal(resolveActions({fields:[f]},localPlan({fields:[f]},profile),profile).actions.length,0);
  assert.deepEqual(fill(['employee_id']),['employee-1']);
});
test('even explicit decisions cannot fill protected fields, consent or secrets',()=>{
  const fields=['Name on card','持卡人姓名','クレジットカード','OTP','Email newsletter','验证码','確認密碼','password','CVV'].map(field);
  fields.push({...field('Email',10),inputType:'checkbox'},{...field('Email',11),autocomplete:'one-time-code'});
  const mapping=fields.map(f=>({fieldId:f.id,profileKey:'email'}));
  fields.push(field('Email',12));mapping.push({fieldId:'id12',profileKey:'password'});
  assert.deepEqual(resolveActions({fields},{fields:mapping},profile,true).actions,[]);
});
test('cloud request contains only fixed terms, even when metadata contains personal data',async()=>{
  const marker='SENSITIVE_4927';
  const f={...field('email '+marker,marker),context:marker,name:marker,placeholder:marker,options:[{label:marker,value:marker}]};
  const schema={fields:[{key:'email',type:'text',label:marker,description:marker},{key:marker,type:'text',label:marker}]};
  const provider=new CloudflareClefOmniProvider('acct','TESTTOKEN',async(_,opts)=>{
    assert.ok(!opts.body.includes(marker));
    assert.ok(!opts.body.includes('TESTTOKEN'));
    assert.deepEqual(Object.keys(JSON.parse(opts.body).questions.f0.criteria),['skip','p0']);
    return new Response('{"result":{"answers":{}}}');
  });
  await provider.decide({url:'https://example.test/'+marker,title:marker,fields:[f]},schema);
});
test('bundled Firefox license matches the reviewed copy',()=>{
  const fs=require('node:fs');
  assert.deepEqual(fs.readFileSync('dist-firefox-offline/jev-form-fill-LICENSE.txt'),
    fs.readFileSync('public/jev-form-fill-LICENSE.txt'));
});

test('explicit kana, address and digit-only hints take priority over generic field names',()=>{
  const fields=[
    {...field('セイ',1),name:'kana'}, {...field('メイ',2),name:'kana2'},
    {...field('電話番号',3),digitsOnly:true}, {...field('郵便番号',4),digitsOnly:true},
    {...field('住所(市区町村郡)',5),name:'addr'}, {...field('住所2(それ以降)',6),name:'addr2'},
    {...field('住所3(マンション名等)',7),name:'addr3'},
  ];
  const user={fields:[...profile.fields.filter(f=>f.key!=='address'),
    {key:'city',label:'city',type:'text',value:'試験市'},{key:'address',label:'address',type:'text',value:'架空町1-2-3'},{key:'building',label:'building',type:'text',value:'架空館501'}]};
  const plan=localPlan({fields},user);
  assert.deepEqual(resolveActions({fields},plan,user).actions.map(a=>a.value),
    ['ヤマダ','ハナコ','0312345678','1500002','試験市','架空町1-2-3','架空館501']);
});

test('do not use a primary profile for other people or preferred store selectors',()=>{
  const fields=[
    {...field('姓',1),name:'familyname_1'}, {...field('名',2),name:'familyname2_10'},
    {...field('セイ',3),name:'familykana_3'}, {...field('名',4),context:'ご家族情報'},
    {...field('都道府県',5),name:'mystorepref',kind:'select',inputType:'select'},
    {...field('姓',6),name:'family_name',autocomplete:'family-name'}
  ];
  const plan={fields:fields.map(f=>({fieldId:f.id,profileKey:'family_name'}))};
  assert.deepEqual(resolveActions({fields},plan,profile).actions,[{fieldId:'id6',value:'山田'}]);
});

test('numbered relative fields cannot receive the active profile, even with explicit decisions',()=>{
  const fields=['family_tel_1','family[email][2]','family[3].phone','relative-phone','child[1].name',
    'family_name_1','dependent_address_2','familyKana2_10'].map((name,i)=>({...field('Phone',i),name}));
  assert.deepEqual(resolveActions({fields},{fields:fields.map(f=>({fieldId:f.id,profileKey:'phone'}))},profile).actions,[]);
  assert.deepEqual(fill(['Family name']),['山田']);
});

test('middle initial is a single letter and county selectors require evidence for a US state',()=>{
  const schema={fields:[{key:'middle_name',value:'Lee',type:'text',label:'Middle name'},
    {key:'prefecture',value:'Georgia',type:'text',label:'State'}]};
  const county={...field('County',3),kind:'select',inputType:'select',name:'shippingAddressCounty'};
  const fields=[field('Middle Initial',1),field('Middle Name',2),county,{...county,id:'id4',
    options:['California','Texas','New York','Georgia'].map(label=>({label,value:label}))}];
  assert.deepEqual(resolveActions({fields},localPlan({fields},schema),schema).actions.map(a=>a.value),['L','Lee','Georgia']);
});
