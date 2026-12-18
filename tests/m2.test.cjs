const test=require('node:test');
const assert=require('node:assert/strict');
const {templates,missingFields}=require('../.test-dist/src/profile/templates.js');
const {localPlan}=require('../.test-dist/src/decision/local.js');
const {resolveActions}=require('../.test-dist/src/decision/resolve.js');
const {fingerprintFields,mappingChoices}=require('../.test-dist/src/decision/site-mappings.js');
const {validBirthday}=require('../.test-dist/src/decision/birthday.js');
const profile=data=>({fields:Object.entries(data).map(([key,value])=>({key,label:key,value,type:key==='birth_date'?'date':'text'}))});
const field=(label,extra={})=>({label,name:'',context:'',placeholder:'',autocomplete:'',inputType:'text',kind:'text',filled:false,...extra});
const fill=(fields,data)=>{
  const snapshot={fields:fields.map((f,i)=>({...f,id:String(i)}))},p=profile(data);
  return resolveActions(snapshot,localPlan(snapshot,p),p).actions.map(a=>a.value);
};
test('eight independent presets plus blank custom preserve legacy profile values and types',()=>{
  assert.equal(templates.length,9);
  const legacy=[{key:'email',type:'secret',value:'private',label:'my label'},{key:'my_custom',value:'keep'}];
  const before=structuredClone(legacy);
  for(const t of templates){
    const fields=missingFields(t.id,legacy);
    assert.ok(fields.every(f=>f.label && f.description && !f.value && f.key!=='email'));
    assert.equal(new Set(fields.map(f=>f.key)).size,fields.length);
    assert.deepEqual(missingFields(t.id,[...legacy,...fields]),[]);
  }
  assert.deepEqual(legacy,before);
  assert.deepEqual(missingFields('custom'),[]);
});
test('birth date stays local and cannot become a remembered shortcut',async()=>{
  const data={birth_date:'1996-02-29'};
  const fields=[field('生日',{inputType:'date'}),field('Birth year',{autocomplete:'bday-year'}),
    field('月',{name:'mm_birth',kind:'select',inputType:'select',options:[{value:'1',label:'2月'}]}),
    field('日',{name:'dd_birth'}),field('Date of birth',{placeholder:'YYYYMMDD'})];
  assert.deepEqual(fill(fields,data),['1996-02-29','1996','1','29','19960229']);
  assert.equal((await fingerprintFields({fields})).size,0);
  assert.deepEqual(mappingChoices(profile(data)),[]);
  for(const d of ['1995-02-29','1995-13-01','1995-01-32','2099-01-01','19950101']){
    assert.equal(validBirthday(d),false);
    assert.deepEqual(fill(fields,{birth_date:d}),[]);
  }
});
test('ambiguous or protected birth fields and unrelated fields reject forced date mappings',()=>{
  const p=profile({birth_date:'2000-03-08'});
  const fields=[field('生日',{context:'家屬'}),field('Birth year',{name:'birth_month'}),field('生日',{name:'otp'}),
    field('Email'),field('Birthday',{context:'Payment'}),field('生年月日',{name:'familyyybirth_1'}),
    field('Birthday',{autocomplete:'username'}),field('出生日期',{context:'民國'})];
  for(const f of fields)assert.deepEqual(resolveActions({fields:[{...f,id:'x'}]},{fields:[{fieldId:'x',profileKey:'birth_date'}]},p).actions,[]);
});
test('address sequences distinguish suffixes, isolated numbers stay untouched',()=>{
  const d={street:'測試路',lane:'12',number:'8',subnumber:'2',floor:'5',subfloor:'1',room:'6'};
  assert.deepEqual(fill(['路名','巷','號','之','樓','之','室'].map(l=>field(l)),d),['測試路','12','8','2','5','1','6']);
  assert.deepEqual(fill([field('地址')],d),['測試路12巷8號之2']);
  assert.deepEqual(fill([field('號',{name:'number'}),field('Room')],d),[]);
  assert.deepEqual(fill([field('町名番地',{name:'addr2'})],{street:'試験町',chome:'2',ban:'3',go:'4',building:'別館'}),['試験町2丁目3番4号']);
});
test('local names, search and recipient isolation',()=>{
  assert.deepEqual(fill([field('姓名'),field('姓名',{context:'收件人'}),field('郵便番号',{context:'郵便番号検索'})],
    {family_name:'林',given_name:'小測',postal_code:'1234567'}),['林小測']);
});
