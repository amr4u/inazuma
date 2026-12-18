import {callingCodeOption,countryOption} from '../decision/regions';
import type { FillAction, FillReport } from '../common/types';
import {failureDetail,currentTarget,restoredTarget,recoverReplacement,pendingSelect,acceptOptions,waitingForOptions,selectStillLoading,selectOptions,type Control} from './capture';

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
type Choice={kind:'empty'|'missing'|'ambiguous'|'conflict'}|{kind:'unique';value:string};
function option(el:HTMLSelectElement,value:string,selectCountry?:string,selectCallingCode?:string):Choice {
  if(selectCountry||selectCallingCode){
    // Capture limits apply to review UI; don't select from an incomplete live list.
    if(el.options.length>300)return {kind:'ambiguous'};
    const options=selectOptions(el);
    return selectCallingCode ? callingCodeOption(options,selectCallingCode) : countryOption(options,selectCountry!);
  }
  const text=normalize(value);
  const options=Array.from(el.options).filter(o=>o.value && !o.matches(':disabled') && !o.hidden);
  const labels=options.map(o=>normalize(o.label));
  const regionList=['ca','ny','tx'].every(code=>labels.includes(code));
  const regionCode=usRegions.get(text);
  const composite=regionCode && ['ca','ny','tx'].every(code=>options.some(o=>o.value.toLowerCase()===code+'-us'));
  const matches=options.filter((o,i)=>normalize(o.value)===text || labels[i]===text ||
    (composite && o.value.toLowerCase()===regionCode+'-us' && labels[i]===regionCode+text) ||
    (text==='unitedstates' && ['usa','unitedstatesofamerica'].includes(labels[i])) ||
    (regionList && labels[i]===usRegions.get(text)) ||
    (normalize(o.value)===usRegions.get(text) && labels[i]===normalize(o.value)+text));
  if(!matches.length) return {kind:options.length?'missing':'empty'};
  // The native setter takes a value, not an index. Duplicate values are unsafe
  // even if only one of the duplicate options is enabled.
  const target=matches[0];
  if(matches.length!==1 || Array.from(el.options).some(o=>o!==target && o.value===target.value))
    return {kind:'ambiguous'};
  return {kind:'unique',value:target.value};
}

function setValue(el:Control,value:string):void {
  const proto=el instanceof HTMLSelectElement ? HTMLSelectElement.prototype :
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(el,value);
  for(const type of ['input','change']) el.dispatchEvent(new Event(type,{bubbles:true,composed:type==='input'}));
}

function validInput(el:HTMLInputElement,value:string):boolean {
  const copy=el.cloneNode(false) as HTMLInputElement;
  copy.removeAttribute('form');
  copy.value=value;
  return copy.value===value && copy.validity.valid;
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
    const attempts:Array<Change & Pick<FillAction,'selectCountry'|'selectCallingCode'>>=undo ? history.slice().reverse() : actions.map(a=>({id:a.fieldId,before:'',after:a.value,selectCountry:a.selectCountry,selectCallingCode:a.selectCallingCode}));
    // Only preflight siblings actually approved in this popup. An unchecked
    // or already-filled part is not an instruction to write or validate it.
    const groupByField=new Map<string,string>();
    const groups=new Map<string,FillAction[]>();
    const blockedGroups=new Set<string>();
    if(!undo)for(const action of actions){
      if(!action.segmentGroup)continue;
      groupByField.set(action.fieldId,action.segmentGroup);
      const siblings=groups.get(action.segmentGroup)??[];
      siblings.push(action);
      groups.set(action.segmentGroup,siblings);
    }
    const prior=canContinue ? history : [];
    history=[];
    // Only controls valid when this batch started can be recovered after a re-render.
    const approved=new Set(attempts.filter(item=>currentTarget(item.id,undo?item.after:undefined))
      .map(item=>item.id));
    // Share one time budget across all dependent selects on this page.
    let optionsBudget=1800;
    for(const item of attempts) {
      const skip=(reason:string)=>details.push(failureDetail(item.id,reason));
      if(!undo && waitingForOptions(item.id)) {
        const start=performance.now();
        let reason='欄位已變更';
        while(!canContinue || canContinue()) {
          const node=pendingSelect(item.id);
          if(!node || (canContinue && !canContinue(node))) break;
          const choice=option(node,item.after,item.selectCountry,item.selectCallingCode);
          if(choice.kind==='conflict') {reason='選項標示不一致，請重新預覽';break;}
          if(choice.kind==='ambiguous') {reason='多個相符選項';break;}
          if(choice.kind==='unique') {
            if(acceptOptions(item.id)) reason='';
            break;
          }
          const remaining=optionsBudget-(performance.now()-start);
          if(remaining<=0) {
            reason=choice.kind==='empty'?'等待選項逾時（沒有可用選項）':'等待選項逾時（選項不符）';
            break;
          }
          await new Promise(resolve=>setTimeout(resolve,Math.min(60,remaining)));
        }
        optionsBudget=Math.max(0,optionsBudget-(performance.now()-start));
        if(canContinue && !canContinue()) {details.push('已停止接續填寫');break;}
        if(reason) {skip(reason);continue;}
      }
      if(canContinue && !canContinue()) {details.push('已停止接續填寫');break;}
      const group=groupByField.get(item.id);
      if(group!==undefined){
        // A previous input handler can modify later segments synchronously.
        // Re-check the not-yet-attempted siblings without undoing writes that
        // have already fired page events.
        const remaining=groups.get(group)!;
        if(!blockedGroups.has(group) && !remaining.every(action=>{
          const node=currentTarget(action.fieldId);
          return node instanceof HTMLInputElement && validInput(node,action.value);
        })) blockedGroups.add(group);
        remaining.shift();
        if(blockedGroups.has(group)){
          skip('分段欄位已變更或格式不符，請重新預覽');
          continue;
        }
      }
      const el=currentTarget(item.id,undo?item.after:undefined) ??
        (changes.length && approved.has(item.id) ?
          recoverReplacement(item.id,undo?item.after:undefined) : undefined);
      if (!el) {skip('欄位已變更');continue;}
      if(canContinue && !canContinue(el)) {skip('略過已編輯的欄位');continue;}
      // A parent selection can leave a matching, but stale, option in a
      // dependent list. Honour explicit DOM loading state before dispatching
      // any input/change; report it so a new preview can use the final list.
      if(!undo && el instanceof HTMLSelectElement && selectStillLoading(el)) {
        skip('選項仍在載入，完成後重新預覽');
        continue;
      }
      const before=el.value;
      let after=undo?item.before:item.after;
      if(!undo && el instanceof HTMLSelectElement) {
        const choice=option(el,after,item.selectCountry,item.selectCallingCode);
        if(choice.kind!=='unique') {
          skip(choice.kind==='conflict'?'選項標示不一致，請重新預覽':choice.kind==='ambiguous'?'多個相符選項':'選項不符');
          continue;
        }
        after=choice.value;
      }
      if(!undo && el instanceof HTMLInputElement && !validInput(el,after)) {
        skip('格式不符');
        continue;
      }
      try {
        setValue(el,after);
        changes.push({id:item.id,before,after});
      } catch {
        if(group!==undefined)blockedGroups.add(group);
        skip('網頁拒絕輸入');
      }
    }
    if(changes.length) await new Promise(resolve=>setTimeout(resolve,650));
    const verified=changes.filter(c=>{
      const retained=undo ? restoredTarget(c.id,c.after) :
        currentTarget(c.id,c.after) || (approved.has(c.id) && recoverReplacement(c.id,c.after));
      if(!retained)details.push(failureDetail(c.id,'頁面已重設或修改欄位'));
      return retained;
    });
    if(!undo) {
      history=prior.concat(verified);
      window.clearTimeout(expiry);
      expiry=window.setTimeout(discardHistory,120000);
    }
    return {applied:verified.length,skipped:attempts.length-verified.length,details};
  } finally {busy=false;}
}
export function discardHistory():void {history=[];}
