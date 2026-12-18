const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const root=path.resolve(__dirname,'..');

test('built Firefox background handles encrypted setup, provider call and fill',async()=>{
  const store={}; let listener; let apply;
  const snapshot={url:'https://example.org/signup?secret=unused',title:'Register',fields:[
    {id:'f1',kind:'text',inputType:'email',label:'メールアドレス',name:'email',placeholder:'',autocomplete:'email',context:'連絡先',filled:false,required:true},
    {id:'f2',kind:'text',inputType:'password',label:'パスワード',name:'pass',placeholder:'',autocomplete:'new-password',context:'Login',filled:false,required:true},
  ]};
  const browser={
    runtime:{getURL:()=> 'moz-extension://test/',onMessage:{addListener(f){listener=f}}},
    storage:{local:{get:async(key)=>({[key]:store[key]}),set:async(values)=>{Object.assign(store,values)}}},
    tabs:{query:async()=>[{id:42,url:'https://example.org/signup'}],sendMessage:async(_,message)=>{
      if(message.type==='capture')return snapshot;
      if(message.type==='apply'){apply=message.actions;return {applied:apply.length,skipped:0,details:[]}};
    }},
  };
  const calls=[];
  const fetch=async(_,init)=>{
    const body=JSON.parse(init.body);calls.push(body);
    return new Response(JSON.stringify({success:true,result:{answers:{
      f0:{type:'choice',choice:'p0',confidence:.98},
      f1:{type:'choice',choice:'p1',confidence:.98},
    }}}),{status:200});
  };
  const code=fs.readFileSync(path.join(root,'dist-firefox-offline/background.js'),'utf8');
  vm.runInNewContext(code,{browser,fetch,Response,crypto:globalThis.crypto,TextEncoder,TextDecoder,btoa,atob,
      Uint8Array,structuredClone,Date,URL,console,JSON,AbortSignal,setTimeout:(fn,ms)=>setTimeout(fn,ms).unref()});
  const send=async(request)=>{
    const result=await listener(request,{url:'moz-extension://test/popup/index.html'});
    if(!result.ok)throw Error(result.error);
    return result.data;
  };
  assert.equal((await send({type:'status'})).exists,false);
  await send({type:'createVault',password:'my-password-very-long'});
  await send({type:'saveProfile',profile:{id:'abc',name:'Personal',fields:[
    {key:'email',label:'電子郵件',description:'メールアドレス',type:'text',value:'me@example.net'},
    {key:'pass',label:'密碼',description:'パスワード',type:'secret',value:'not-a-real-password'},
  ]}});
  await send({type:'saveProvider',accountId:'my-account',token:'my-token'});
  const local=await send({type:'preview'});
  assert.equal(calls.length,0);
  assert.equal(apply,undefined);
  assert.equal(local.rows.length,1);
  assert.equal(local.rows[0].fieldId,'f1');
  await send({type:'preview',cloud:true});
  assert.equal(calls.length,0);
  snapshot.fields.push({...snapshot.fields[0],id:'f3',label:'Contact',name:'x',inputType:'text',autocomplete:''});
  const weak=await send({type:'preview',cloud:true});
  assert.equal(calls.length,0);
  assert.equal(weak.rows.length,1);
  assert.match(weak.unfilled.find(f=>f.label.includes('Contact')).reason,/匿名線索不足/);
  snapshot.fields.push({...snapshot.fields[2],id:'f4',label:'Contact mail',name:'y'});
  const preview=await send({type:'preview',cloud:true});
  assert.equal(preview.rows[1].fieldId,'f4');
  assert.equal(preview.rows[1].assisted,true);
  assert.equal(calls[0].state.fields.length,1);
  assert.deepEqual(calls[0].state.fields[0].hints,['contact','mail']);
  assert.equal(preview.rows.length,2);
  assert.equal(calls.length,1);
  await assert.rejects(send({type:'apply',token:local.token,ids:['f1']}),/失效/);
  const result=await send({type:'apply',token:preview.token,ids:['f1','f2']});
  assert.equal(result.applied,1);
  await assert.rejects(send({type:'apply',token:preview.token,ids:['f1']}),/失效/);
  assert.deepEqual(JSON.parse(JSON.stringify(apply)),[
    {fieldId:'f1',value:'me@example.net'},
  ]);
  assert.ok(!JSON.stringify(calls).includes('me@example.net'));
  assert.ok(!JSON.stringify(calls).includes('not-a-real-password'));
  assert.ok(!JSON.stringify(store).includes('my-token'));
  const approval=await send({type:'preview'});
  await send({type:'lock'});
  await assert.rejects(send({type:'apply',token:approval.token,ids:['f1']}),/失效/);
  assert.equal((await send({type:'status'})).unlocked,false);
});

async function localPopup(){
  let state={},listener,gate;
  const delay=()=>{
    let reached,resume;
    const started=new Promise(resolve=>{reached=resolve});
    const wait=new Promise(resolve=>{resume=resolve});
    gate=async()=>{reached();await wait;};
    return {started,resume};
  };
  const actions=[];
  const browser={
    runtime:{getURL:()=> 'moz-extension://test/',onMessage:{addListener(f){listener=f}}},
    storage:{local:{get:async()=>structuredClone(state),set:async values=>{
      const pause=gate;gate=undefined;
      if(pause)await pause();
      state=structuredClone(values);
    }}},
    tabs:{query:async()=>[{id:1,url:'https://example.invalid/contact'}],sendMessage:async(_,message)=>{
      if(message.type==='capture')return {url:'https://example.invalid/contact',title:'Test',fields:[
        {id:'mail',kind:'text',inputType:'text',name:'email',label:'Email',autocomplete:'email',
         context:'',placeholder:'',filled:false,required:false}
      ]};
      if(message.type==='checkTargets')return true;
      if(message.type==='apply'){actions.push(...message.actions);return {applied:actions.length,skipped:0,details:[]};}
    }},
  };
  vm.runInNewContext(fs.readFileSync(path.join(root,'dist-firefox-offline/background.js'),'utf8'),{
    browser,crypto:globalThis.crypto,TextEncoder,TextDecoder,btoa,atob,Uint8Array,structuredClone,Date,URL,
    setTimeout:(fn,ms)=>setTimeout(fn,ms).unref()
  });
  const send=async(type,options={})=>{
    const result=await listener(structuredClone({type,...options}),{url:'moz-extension://test/popup/index.html'});
    if(!result.ok)throw Error(result.error);
    return structuredClone(result.data);
  };
  const password='only-a-synthetic-passphrase';
  const profile={id:'one',name:'Fixture',fields:[
    {key:'email',label:'Email',type:'text',value:'first@example.invalid'},
    {key:'work_email',label:'Work',type:'text',value:'second@example.invalid'}
  ]};
  await send('createVault',{password});
  await send('saveProfile',{profile});
  return {send,delay,profile,password,actions};
}

test('a paused site correction stays dormant through save, import and reopen, then resumes',async()=>{
 const {send,profile,password}=await localPopup();
 const {token}=await send('preview');
 const edited=await send('saveMappings',{token,edits:[{fieldId:'mail',key:'work_email'}]});
 assert.equal(edited.rows[0].value,profile.fields[1].value);
 profile.fields[1].disabled=true;
 await send('saveProfile',{profile});
 const envelope=await send('exportVault');
 await send('importVault',{password,envelope});
 await send('lock');await send('unlock',{password});
 const paused=await send('preview');
 assert.deepEqual(paused.rows,[]);
 assert.equal(paused.siteCount,1);
 assert.match(paused.unfilled[0].reason,/無可用資料|暫停/);
 profile.fields[1].disabled=false;
 await send('saveProfile',{profile});
 await send('lock');await send('unlock',{password});
 const active=await send('preview');
 assert.equal(active.rows[0].remembered,true);
 assert.equal(active.rows[0].value,profile.fields[1].value);
});

for(const type of ['saveProfile','importVault'])test('previews cannot outlive same-ID '+type,async()=>{
 const {send,profile,password,delay,actions}=await localPopup();
 const envelope=await send('exportVault');
 profile.fields[0].value='latest@example.invalid';
 if(type==='importVault')await send('saveProfile',{profile});
 const before=await send('preview');
 const gate=delay();
 const writing=send(type,type==='saveProfile'?{profile}:{password,envelope});
 await gate.started;
 let during;
 try {during=await send('preview');}
 catch(e){assert.match(e.message,/儲存|變更|稍後/);}
 finally {gate.resume();await writing;}
 for(const p of [before,during].filter(Boolean))
   await assert.rejects(send('apply',{token:p.token,ids:['mail']}),/失效/);
 assert.equal(actions.length,0);
 const current=await send('preview');
 assert.equal(current.rows[0].value,type==='saveProfile'?'latest@example.invalid':'first@example.invalid');
 await send('apply',{token:current.token,ids:['mail']});
 assert.equal(actions[0].value,current.rows[0].value);
});

test('correcting a rule blocks other previews until a fresh corrected token is available',async()=>{
 const {send,profile,delay,actions}=await localPopup();
 const {token}=await send('preview');
 const gate=delay();
 const saving=send('saveMappings',{token,edits:[{fieldId:'mail',key:'work_email'}]});
 await gate.started;
 try {
  await assert.rejects(send('preview'),/儲存/);
  await assert.rejects(send('apply',{token,ids:['mail']}),/儲存|失效/);
 } finally {gate.resume();}
 const corrected=await saving;
 assert.equal(corrected.rows[0].value,profile.fields[1].value);
 assert.equal(actions.length,0);
 await send('apply',{token:corrected.token,ids:['mail']});
 assert.equal(actions[0].value,profile.fields[1].value);
});
