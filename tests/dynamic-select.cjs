// Optional DOM integration: npm run build:offline; run with jsdom 26.1.0 on NODE_PATH.
const {JSDOM}=require('jsdom');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const dom=new JSDOM(`
      <form><label>State<select name="state"><option value="">Choose</option></select></label>
      <input name="city" value="Keep"><button>Submit</button></form>`,{url:'https://synthetic.invalid/',runScripts:'outside-only'});
const {window}=dom;
// jsdom has no layout engine. Supply only visible element geometry.
window.HTMLElement.prototype.getBoundingClientRect=()=>({width:100,height:30,right:100,bottom:30});
window.eval(`(() => {
      window.browser={runtime:{onMessage:{addListener:f=>window.send=f}}};
      window.submits=0;
      document.onsubmit=e=>{e.preventDefault();submits++};
    })()`);
window.eval(readFileSync(require.resolve('../dist-firefox-offline/content.js'),'utf8'));
window.eval(`(async () => {
      const initial=document.querySelector('form').innerHTML;
      const cases=['delayed','empty','ambiguous','duplicate','manual','replaced','renamed','missing','editedAfter'];
      const results={};
      for(const name of cases) {
        const form=document.querySelector('form');
        form.innerHTML=initial;
        const el=form.querySelector('select');
        const events=[];
        form.oninput=e=>events.push(e.target.value);
        const snapshot=await send({type:'capture'});
        const fieldId=snapshot.fields.find(f=>f.name==='state').id;
        setTimeout(()=>{
          if(name==='empty')return;
          el.add(new Option('Other','other'));
          if(name==='manual')el.value='other';
          if(name==='replaced')el.replaceWith(el.cloneNode(true));
          if(name==='renamed')el.name='unapproved';
          if(name==='missing')return;
          setTimeout(()=>{
            el.add(new Option('California','ca'));
            if(name==='ambiguous'||name==='duplicate')el.add(new Option('California',name==='duplicate'?'ca':'ca2'));
          },140);
        },50);
        const report=await send({type:'apply',actions:[{fieldId,value:'California'}]});
        const value=form.querySelector('select').value;
        if(name==='editedAfter')el.value='other';
        const undo=await send({type:'undo'});
        results[name]=[report,value,undo.applied,form.querySelector('select').value,events,submits,form.elements.city.value];
      }
      return results;
    })()`).then(results=>{
  const json=JSON.parse(JSON.stringify(results));
  console.log(json);
  for(const [name,[report,value,undo,final,events,submits,city]] of Object.entries(json)){
    const ok=['delayed','editedAfter'].includes(name);
    assert.equal(report.applied,+ok,name);
    assert.equal(report.skipped,+!ok,name);
    assert.equal(value,ok?'ca':name==='manual'?'other':'',name);
    assert.equal(final,['manual','editedAfter'].includes(name)?'other':'',name);
    assert.equal(undo,+(name==='delayed'),name);
    assert.deepEqual(events,name==='delayed'?['ca','']:ok?['ca']:[],name);
    assert.equal(submits,0,name);
    assert.equal(city,'Keep',name);
    if(name==='empty')assert.match(report.details.join(),/逾時/);
    if(name==='missing')assert.match(report.details.join(),/不符/);
    if(['ambiguous','duplicate'].includes(name))assert.match(report.details.join(),/多個/);
  }
}).finally(()=>window.close());
