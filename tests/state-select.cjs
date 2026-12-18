// Optional integration: NODE_PATH with local jsdom 26.1.0, after npm test.
const {JSDOM}=require('jsdom');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {localPlan}=require('../.test-dist/src/decision/local.js');
const {resolveActions}=require('../.test-dist/src/decision/resolve.js');
const content=readFileSync(require.resolve('../dist-firefox-offline/content.js'),'utf8');
async function run(country,options,expected){
  const dom=new JSDOM('<form><label>State<select name="state" autocomplete="address-level1"><option value="">Select state</option>'+options+
    '</select></label><input name="city" value="Keep"><button>Submit</button></form>',{url:'https://synthetic.invalid/',runScripts:'outside-only'});
  const {window}=dom;
  try {
    window.HTMLElement.prototype.getBoundingClientRect=()=>({width:100,height:30,right:100,bottom:30});
    window.eval('window.browser={runtime:{onMessage:{addListener:f=>window.send=f}}}');
    window.eval(content);
    let submissions=0;
    window.document.querySelector('form').addEventListener('submit',e=>{e.preventDefault();submissions++});
    const el=window.document.querySelector('select');
    const events=[];
    el.addEventListener('input',()=>events.push(el.value));
    const snap=await window.send({type:'capture'});
    const p={fields:[{key:'country',label:'Country',value:country,type:'text'},{key:'state_code',label:'State code',value:'CA',type:'text'}]};
    const {actions}=resolveActions(snap,localPlan(snap,p),p);
    assert.equal((await window.send({type:'apply',actions})).applied,expected?1:0);
    assert.equal(el.value,expected);
    assert.equal((await window.send({type:'undo'})).applied,expected?1:0);
    assert.equal(el.value,'');
    assert.equal(window.document.querySelector('[name=city]').value,'Keep');
    assert.equal(submissions,0);
    assert.deepEqual(events,expected?[expected,'']:[]);
  } finally {window.close();}
}
(async()=>{
  const options='<option value="CA">California</option><option value="NY">New York</option>';
  await run('US',options,'CA');
  await run('US',options+'<option value="US-CA">California duplicate</option>','');
  await run('Taiwan',options,'');
  await run('US','<option value="NY">California</option>','');
  await run('US','<option value="disabled" disabled>California</option>','');
  console.log('5/5 state-code capture, decision, apply and undo scenarios passed');
})().catch(e=>{console.error(e);process.exitCode=1});
