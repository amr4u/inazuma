import type { FillAction, FillReport } from '../common/types';
import {currentTarget,restoredTarget,recoverReplacement,refreshOptions,waitingForOptions,type Control} from './capture';

function normalize(s:string):string {
  return s.normalize('NFKC').toLowerCase().replace(/[\s－-]/g,'');
}
// Some state selectors expose only postal abbreviations.
const usRegions = new Map(
  ('AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|DC District of Columbia|'+
   'FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|'+
   'MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|'+
   'NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|'+
   'OR Oregon|PA Pennsylvania|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|'+
   'VT Vermont|VA Virginia|WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming')
    .split('|').map(row=>[normalize(row.slice(3)),normalize(row.slice(0,2))])
);
function option(el:HTMLSelectElement,value:string):string|undefined {
  const text=normalize(value);
  const options=Array.from(el.options).filter(o=>o.value && !o.matches(':disabled') && !o.hidden);
  const labels=options.map(o=>normalize(o.label));
  const regionList=['ca','ny','tx'].every(code=>labels.includes(code));
  const matches=options.filter((o,i)=>normalize(o.value)===text || labels[i]===text ||
    (text==='unitedstates' && ['usa','unitedstatesofamerica'].includes(labels[i])) ||
    (regionList && labels[i]===usRegions.get(text)) ||
    (normalize(o.value)===usRegions.get(text) && labels[i]===normalize(o.value)+text));
  const values=new Set(matches.map(o=>o.value));
  if(values.size===1 && !Array.from(el.options).some(o=>values.has(o.value) && !matches.includes(o))) return matches[0].value;
}

function setValue(el:Control,value:string):void {
  const proto=el instanceof HTMLSelectElement ? HTMLSelectElement.prototype :
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(el,value);
  for(const type of ['input','change']) el.dispatchEvent(new Event(type,{bubbles:true,composed:type==='input'}));
}

interface Change {id:string;before:string;after:string}
let history:Change[]=[];
let busy=false;
let expiry:number|undefined;
export function historyIds():Set<string> { return new Set(history.map(c=>c.id)); }
export function isFilling():boolean { return busy; }

export async function applyActions(actions:FillAction[],undo=false,canContinue?:(node?:Control)=>boolean):Promise<FillReport> {
  if(busy) throw new Error('填寫中，請稍候');
  busy=true;
  try {
    const changes:Change[]=[],details:string[]=[];
    const attempts=undo ? history.slice().reverse() : actions.map(a=>({id:a.fieldId,before:'',after:a.value}));
    const prior=canContinue ? history : [];
    history=[];
    // Only controls valid when this batch started can be recovered after a re-render.
    const approved=new Set(undo?[]:attempts.filter(item=>currentTarget(item.id)).map(item=>item.id));
    // Share one time budget across all dependent selects on this page.
    let optionsBudget=1800;
    for(const item of attempts) {
      if(!undo && waitingForOptions(item.id)) {
        const start=performance.now();
        while((!canContinue || canContinue()) && !refreshOptions(item.id) && performance.now()-start<optionsBudget)
          await new Promise(resolve=>setTimeout(resolve,60));
        optionsBudget=Math.max(0,optionsBudget-(performance.now()-start));
      }
      if(canContinue && !canContinue()) {details.push('已停止接續填寫');break;}
      const el=currentTarget(item.id,undo?item.after:undefined) ??
        (!undo && changes.length && approved.has(item.id) ? recoverReplacement(item.id) : undefined);
      if (!el) {details.push('欄位已變更');continue;}
      if(canContinue && !canContinue(el)) {details.push('略過已編輯的欄位');continue;}
      const before=el.value;
      const after=undo?item.before:el instanceof HTMLSelectElement?option(el,item.after):item.after;
      if(after===undefined) {details.push('選項不符');continue;}
      if(!undo && el instanceof HTMLInputElement) {
        const copy=el.cloneNode(false) as HTMLInputElement;
        copy.removeAttribute('form');
        copy.value=after;
        if(copy.value!==after || !copy.validity.valid) {details.push('格式不符');continue;}
      }
      try {
        setValue(el,after);
        changes.push({id:item.id,before,after});
      } catch {details.push('網頁拒絕輸入');}
    }
    if(changes.length) await new Promise(resolve=>setTimeout(resolve,650));
    const verified=changes.filter(c=>undo ? restoredTarget(c.id,c.after) :
      currentTarget(c.id,c.after) || (approved.has(c.id) && recoverReplacement(c.id,c.after)));
    if(!undo) {
      history=prior.concat(verified);
      window.clearTimeout(expiry);
      expiry=window.setTimeout(discardHistory,120000);
    }
    if(verified.length!==changes.length) details.push('頁面已重設或修改欄位');
    return {applied:verified.length,skipped:attempts.length-verified.length,details};
  } finally {busy=false;}
}
export function discardHistory():void {history=[];}
