// Optional content-script DOM test: requires jsdom on NODE_PATH after npm test.
const {JSDOM}=require('jsdom');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {window}=new JSDOM(`<form>
 <label>First name<input type="tel" id="bad-name"></label>
 <label>Contact<input type="tel" autocomplete="email" id="contact-x"></label>
 <label>Postal code<input type="tel" autocomplete="postal-code" id="postal"></label>
 <label>Email<input type="email" id="email"></label>
 <label>City<input id="changed"></label>
 <label>Postal code<input id="postal-mask" type="tel" autocomplete="tel"></label>
 <label>Phone number<input id="phone-mask" type="tel" autocomplete="postal-code"></label>
 <label>Postal code<input id="changed-ac" type="tel" autocomplete="postal-code"></label>
</form>`,{url:'https://synthetic.invalid/',runScripts:'outside-only'});
window.HTMLElement.prototype.getBoundingClientRect=()=>({width:100,height:30,right:100,bottom:30});
window.eval("window.browser={runtime:{onMessage:{addListener:f=>window.send=f}}};");
window.eval(readFileSync(require.resolve('../dist-firefox-offline/content.js'),'utf8'));
window.eval(`(async()=>{
 const fields=(await send({type:'capture'})).fields;
 const form=document.querySelector('form');
 const events=[];
 let submits=0;
 form.oninput=e=>events.push(e.target.id);
 form.onsubmit=e=>{submits++;e.preventDefault();};
 document.getElementById('changed').type='tel';
 document.getElementById('changed-ac').autocomplete='tel';
 const proposed={'bad-name':'0200000000','contact-x':'0200000000',postal:'1234AB',email:'test@example.invalid',changed:'0200000000','postal-mask':'0200000000','phone-mask':'1234AB','changed-ac':'1234AB'};
 const actions=Object.entries(proposed).map(([id,value])=>({fieldId:fields.find(f=>f.elementId===id)?.id,value}));
 const filled=await send({type:'apply',actions});
 const values=[...form.elements].map(el=>el.value);
 const undo=await send({type:'undo'});
 return {resolved:actions.every(a=>a.fieldId),applied:filled.applied,skipped:filled.skipped,values,
   undo:undo.applied,after:[...form.elements].map(el=>el.value),events,submits};
})()`).then(result=>{
 const r=JSON.parse(JSON.stringify(result));
 assert.deepEqual(r,{resolved:true,applied:2,skipped:6,values:['','','1234AB','test@example.invalid','','','',''],
  undo:2,after:['','','','','','','',''],events:['postal','email','email','postal'],submits:0});
 console.log('PASS: six unsafe writes blocked, two legitimate writes and undo, zero submits');
}).catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>window.close());
