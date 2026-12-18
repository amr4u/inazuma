import { capturePage, editIdentity } from './capture';
import {mappingIdentity} from '../decision/site-mappings';
import { applyActions, discardHistory, historyIds, isFilling } from './filler';
import type { FillAction } from '../common/types';

interface Watch {
  id:string;
  expires:number;
  observer:MutationObserver;
  edited:WeakSet<EventTarget>;
  editedFields:Set<string>;
  dirty:boolean;
  wake?:()=>void;
  timer:number;
}

let watch:Watch|undefined;

function changed(){
  if(!watch) return;
  watch.dirty=true;
  watch.wake?.();
}

function edited(event:Event){
  if(!event.isTrusted || !watch) return;
  const node=event.composedPath()[0];
  if(!watch.edited.has(node)){
    watch.edited.add(node);
    const identity=editIdentity(node);
    if(identity)watch.editedFields.add(identity);
  }
  changed();
}

function visibleSession(id:string):boolean {
  return watch?.id===id && watch.expires>Date.now() && document.visibilityState==='visible';
}

export function stopWatching(){
  const old=watch;
  watch=undefined;
  if(!old) return;
  window.clearTimeout(old.timer);
  old.observer.disconnect();
  old.wake?.();
  window.removeEventListener('pagehide',stopWatching);
  document.removeEventListener('visibilitychange',stopWatching);
  document.removeEventListener('input',edited,true);
  document.removeEventListener('change',edited,true);
}

function observe(observer:MutationObserver,root:Document|ShadowRoot){
  // A step can become identifiable by a changed label alone. Some UI
  // libraries update a text node in place without inserting a new element.
  observer.observe(root,{subtree:true,childList:true,attributes:true,characterData:true,
    attributeFilter:['disabled','readonly','hidden','aria-hidden','inert','class','style','name','autocomplete',
      'id','for','aria-label','aria-labelledby','aria-level','role','scope','placeholder','title','type','form','required','maxlength','pattern']});
}

export function beginWatching(id:string,origin:string,expires:number){
  stopWatching();
  if(isFilling() || location.origin!==origin || location.protocol!=='https:' ||
    document.visibilityState!=='visible' || expires<=Date.now()) return false;
  discardHistory();
  const observer=new MutationObserver(changed);
  watch={id,expires,observer,edited:new WeakSet(),editedFields:new Set(),dirty:true,
    timer:window.setTimeout(stopWatching,Math.min(120000,expires-Date.now()))};
  observe(observer,document);
  window.addEventListener('pagehide',stopWatching);
  document.addEventListener('visibilitychange',stopWatching);
  document.addEventListener('input',edited,true);
  document.addEventListener('change',edited,true);
  return true;
}

// The background asks for a snapshot. The page cannot initiate a vault request.
export async function nextStep(id:string) {
  const state=watch;
  if(!state || !visibleSession(id)) return null;
  if(!state.dirty) {
    await new Promise<void>(resolve=>{
      const timer=window.setTimeout(resolve,5000);
      state.wake=()=>{window.clearTimeout(timer);resolve();};
    });
    state.wake=undefined;
  }
  if(!visibleSession(id)) return null;
  if(!state.dirty) return false;
  // Coalesce a render burst and avoid chasing each individual attribute change.
  await new Promise(resolve=>setTimeout(resolve,400));
  if(!visibleSession(id) || isFilling()) return null;
  state.dirty=false;
  return capturePage(historyIds(),(node,field)=>state.edited.has(node) ||
    state.editedFields.has(mappingIdentity(field,location.href).signature),root=>observe(state.observer,root));
}

export function applyStep(id:string,actions:FillAction[]){
  if(!visibleSession(id)) throw new Error('已停止接續填寫');
  return applyActions(actions,false,el=>{
    if(!visibleSession(id))return false;
    if(!el)return true;
    if(watch!.edited.has(el))return false;
    if(!watch!.editedFields.size)return true;
    const key=editIdentity(el);
    return !key || !watch!.editedFields.has(key);
  });
}

export function endWatching(id:string){
  if(watch?.id===id) stopWatching();
}
