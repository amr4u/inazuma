import type { FormField, PageSnapshot } from '../common/types';
import {eligible} from '../decision/local';

export type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
interface Target {
  node:Control;
  form:HTMLFormElement|null;
  url:string;
  root:Document|ShadowRoot;
  parent:ParentNode|null;
  identifier:string;
  unique:boolean;
  signature:string;
  emptySelect?:string;
  before:string;
}
const targets=new Map<string,Target>();
let expiry:number|undefined;
function clean(text?:string|null):string {
  return (text??'').replace(/\s+/g,' ').trim().slice(0,180);
}

function tree(el:Element):Document|ShadowRoot {
  return el.getRootNode() as Document|ShadowRoot;
}

function parentAcrossRoots(el:Element):Element|null {
  if(el.assignedSlot) return el.assignedSlot;
  if(el.parentElement) return el.parentElement;
  const root=tree(el);
  return root instanceof ShadowRoot ? root.host : null;
}

// Visit light DOM once, including slotted controls, and descend into open component trees.
function* controls(root:Document|ShadowRoot,depth=0,onRoot?:(root:ShadowRoot)=>void):Generator<Control> {
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_ELEMENT);
  for(let next=walker.nextNode();next;next=walker.nextNode()){
    const node=next as Element;
    if(node instanceof HTMLInputElement || node instanceof HTMLSelectElement || node instanceof HTMLTextAreaElement)
      yield node;
    if(node.shadowRoot && depth<16) {
      onRoot?.(node.shadowRoot);
      yield* controls(node.shadowRoot,depth+1,onRoot);
    }
  }
}

function label(el:Control):string {
  const aria=el.getAttribute('aria-label') || el.getAttribute('aria-labelledby')?.split(/\s+/)
    .map(id=>tree(el).getElementById(id)?.textContent).join(' ');
  if (aria) return clean(aria);
  const labels=Array.from(el.labels??[]).map(l=>{
    // Avoid collecting text from options and neighbouring controls.
    const copy=l.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('select,textarea,script,style,input').forEach(x=>x.remove());
    return copy.textContent;
  });
  if (clean(labels.join(' '))) return clean(labels.join(' '));
  const direct=el.previousElementSibling;
  if (direct?.matches('label,div,span') && !direct.querySelector('input,select,textarea') &&
      clean(direct.textContent).length>1 && clean(direct.textContent).length<70 &&
      !clean(el.previousSibling?.nodeType===Node.TEXT_NODE?el.previousSibling.textContent:'')) return clean(direct.textContent);
  const term=el.closest('dd')?.previousElementSibling;
  if(term?.matches('dt')) return clean(term.textContent);
  const parentLabel=el.parentElement?.previousElementSibling;
  if((parentLabel?.matches('label:not([for]),.formLabel') || parentLabel?.matches('div') && parentLabel.querySelector('label:only-child')) &&
     el.parentElement?.querySelectorAll('input:not([type=hidden]),textarea,select').length===1) return clean(parentLabel.textContent);
  const sibling=el.parentElement?.previousElementSibling;
  if(sibling?.matches('div,span') && el.parentElement?.parentElement?.matches('.row,.form-group') &&
    !sibling.querySelector('input,select,textarea') && clean(sibling.textContent).length<80) return clean(sibling.textContent);
  const row=el.closest('tr')?.previousElementSibling;
  if(row?.matches('tr') && row.children.length===1 && !row.querySelector('input,select,textarea') &&
     clean(row.textContent).length<80 && !el.closest('td')?.previousElementSibling) return clean(row.textContent);
  let prev=el.previousSibling;
  while(prev && !clean(prev.textContent)) prev=prev.previousSibling;
  if (prev?.nodeType===Node.TEXT_NODE) return clean(prev.textContent);
  const cell=el.closest('td')?.previousElementSibling;
  if (cell && !cell.querySelector('input,select,textarea')) return clean(cell.textContent);
  if (prev instanceof HTMLElement && prev.matches('label,span,b,strong,div') &&
      !prev.querySelector('input,select,textarea')) return clean(prev.textContent);
  // Discard debug metadata from captured forms.
  return clean(/^overall type:/i.test(el.title)?'':el.title || el.getAttribute('attr-name'));
}

function visible(el:Control):boolean {
  if (!el.isConnected || el.matches(':disabled,[readonly]') ||
      el.closest('[inert],[hidden],[aria-hidden="true"]')) return false;
  if (el instanceof HTMLSelectElement && el.multiple) return false;
  const rect=el.getBoundingClientRect();
  if(rect.width<=1 || rect.height<=1 || rect.right+scrollX<=0 || rect.bottom+scrollY<=0) return false;
  for(let n:Element|null=el;n;n=parentAcrossRoots(n)) {
    if(n.matches('[inert],[hidden],[aria-hidden="true"]')) return false;

    const style=getComputedStyle(n);
    if (style.visibility!=='visible'||style.display==='none'||style.opacity==='0'||style.contentVisibility==='hidden') return false;
  }
  return true;
}

// A generic name beside card fields often refers to the cardholder.
function paymentContext(el:Control):boolean {
  const group=el.form ?? tree(el);
  const nodes=Array.from(group.querySelectorAll<Control>('input,textarea,select'));
  const i=nodes.indexOf(el);
  if(el.id && nodes.some(n=>n!==el && n.id===el.id)) return true;
  return nodes.slice(Math.max(i-3,0),i+4).some(n=>
    /cc-|ccnum|ccfield|cvv|credit.?card|card.?number|カード番号|卡號|卡号/i.test(
      [n.autocomplete,n.name,n.id,n.getAttribute('placeholder'),label(n)].join(' ')));
}
const groups=new WeakMap<Node,number>();
let nextGroup=0;
function nodeGroup(group:Node):number {
  if(!groups.has(group)) groups.set(group,nextGroup++);
  return groups.get(group)!;
}

function protectedHost(el:Control):boolean {
  for(let root=tree(el);root instanceof ShadowRoot;root=tree(root.host)){
    const host=root.host;
    if(/password|passcode|payment|card[-_]?number|credit[-_]?card|one[-_]?time|captcha|cvv|otp|stripe|cc[-_]?num/i
      .test([host.localName,host.id,host.getAttribute('name'),host.getAttribute('aria-label')].join(' '))) return true;
  }
  return false;
}
function describe(el:Control,id:string):FormField {
  const select=el instanceof HTMLSelectElement;
  const rawLabel=label(el);
  const privateId=/password|passcode|cc[-_]?num|one[-_]?time|credit[-_]?card|card[-_]?number|cvv|captcha|otp/i.test(el.id);
  const nearCard=/name|名前|姓名|氏名|フルネーム/i.test([el.name,el.id,el.getAttribute('placeholder'),rawLabel].join(' ')) && paymentContext(el);
  const legend=clean(el.closest('fieldset')?.querySelector('legend')?.textContent);
  // Retain the format constraint only. Titles can contain personal examples.
  const cue=[rawLabel,el.title,el.getAttribute('placeholder')].join(' ').normalize('NFKC');
  const digitsOnly=/ハイフン\s*(?:\(\s*[-‐−]\s*\))?\s*(?:は|を)?\s*(?:なし|無し|不要|入れず)|数字のみ|digits only|no hyphens/i.test(cue);
  const options=select?Array.from(el.options).slice(0,300).map(o=>({label:clean(o.textContent),value:o.value})):undefined;
  return {
    id,kind:select?'select':el instanceof HTMLTextAreaElement?'textarea':el.type==='date'?'date':'text',
    inputType:select?'select':el.type,label:rawLabel,name:el.name||el.id,elementId:el.id,
    placeholder:el.getAttribute('placeholder')??'',autocomplete:el.getAttribute('autocomplete')??'',
    context:privateId||nearCard||protectedHost(el)?'payment':legend,group:nodeGroup(el.form??tree(el)),filled:!!el.value,required:el.required,options,
    digitsOnly,maxLength:select?undefined:el.maxLength,pattern:el.getAttribute('pattern')??''
  };
}

export function capturePage(keep?:Set<string>,edited?:WeakSet<EventTarget>,onRoot?:(root:ShadowRoot)=>void):PageSnapshot {
  for(const id of targets.keys()) if(!keep?.has(id)) targets.delete(id);
  window.clearTimeout(expiry);
  expiry=window.setTimeout(()=>targets.clear(),300000);
  const fields:FormField[]=[];
  const token=crypto.randomUUID();
  const seen=new Map<ParentNode,Map<string,Target>>();
  const positions=new Map<Node,number>();
  for(const node of controls(document,0,onRoot)) {
    const container=node.parentNode??tree(node);
    const position=positions.get(container)??0;
    positions.set(container,position+1);
    if (fields.length>=180) break;
    if (!visible(node)) continue;
    const id=token+'-'+fields.length;
    const field=describe(node,id);
    if (!eligible(field)) continue;
    // A user-cleared field must stay empty during a multi-step session.
    if(edited?.has(node)) field.filled=true;
    // Count even protected or hidden siblings to avoid inferring across them.
    fields.push({...field,container:nodeGroup(container),position});
    const waiting=node instanceof HTMLSelectElement && !node.value &&
      !Array.from(node.options).some(o=>o.value && !o.matches(':disabled') && !o.hidden);
    const parent=node.parentNode;
    const identifier=node.name||node.id;
    const t:Target={node,form:node.form,root:tree(node),url:location.href,signature:JSON.stringify(field),
      parent,identifier,unique:!!identifier && !!parent,
      emptySelect:waiting?JSON.stringify({...field,options:undefined}):undefined,before:node.value};
    if(parent && identifier){
      const group=seen.get(parent)??new Map<string,Target>();
      const other=group.get(identifier);
      if(other) other.unique=t.unique=false;
      group.set(identifier,t);
      seen.set(parent,group);
    }
    targets.set(id,t);
  }
  return {url:location.href,title:document.title.slice(0,120),fields};
}

// A fresh scan invalidates all previous IDs, even if the new page has the same controls.
export function currentTarget(id:string, expected?:string):Control|undefined {
  const t=targets.get(id);
  if (!t || location.href!==t.url || tree(t.node)!==t.root || t.node.form!==t.form || !visible(t.node) ||
      t.node.value!==(expected??t.before)) return;
  const descriptor=describe(t.node,id);
  descriptor.filled=!!t.before;
  if (JSON.stringify(descriptor)===t.signature) return t.node;
}

// A dependent list may load after a previous selection. Only refresh its options,
// pinning the same initially empty node, URL, form, field metadata and empty value.
export function waitingForOptions(id:string):boolean {
  return !!targets.get(id)?.emptySelect;
}

export function refreshOptions(id:string):boolean {
  const t=targets.get(id);
  if(!t?.emptySelect || !(t.node instanceof HTMLSelectElement) || t.node.value ||
    location.href!==t.url || tree(t.node)!==t.root || t.node.form!==t.form || !visible(t.node)) return false;
  const field=describe(t.node,id);
  if(JSON.stringify({...field,options:undefined})!==t.emptySelect ||
     !Array.from(t.node.options).some(o=>o.value && !o.matches(':disabled') && !o.hidden)) return false;
  t.signature=JSON.stringify(field);
  t.emptySelect=undefined;
  return true;
}

// A framework can replace an input when another field dispatches a change event.
// Never search the entire page or move an approval to a different form or wrapper.
export function recoverReplacement(id:string,expected=''):Control|undefined {
  const t=targets.get(id);
  if(!t || !t.unique || t.before || t.node.isConnected || !t.parent?.isConnected ||
    t.url!==location.href || t.node.value!==expected) return;
  const matches=Array.from(t.parent.children).filter((n):n is Control=>
    (n instanceof HTMLInputElement || n instanceof HTMLSelectElement || n instanceof HTMLTextAreaElement) &&
    (n.name||n.id)===t.identifier);
  if(matches.length!==1) return;
  const node=matches[0];
  if(node.form!==t.form || tree(node)!==t.root || node.value!==expected || !visible(node)) return;
  const field=describe(node,id);
  field.filled=false;
  if(!eligible(field) || JSON.stringify(field)!==t.signature) return;
  t.node=node;
  return node;
}

// Read-only verification after undo. A parent selection can reset the option
// list after we restored a dependent select. Never loosen the pre-write check.
export function restoredTarget(id:string,expected:string):boolean {
  if(currentTarget(id,expected)) return true;
  const t=targets.get(id);
  if(!t || expected!=='' || t.before!=='' || t.url!==location.href) return false;
  if(!t.node.isConnected) return !!recoverReplacement(id,expected);
  if(!(t.node instanceof HTMLSelectElement) || t.node.value!=='' || !visible(t.node) ||
    tree(t.node)!==t.root || t.node.form!==t.form) return false;
  const now=describe(t.node,id);
  const original=JSON.parse(t.signature) as FormField;
  return eligible(now) && JSON.stringify({...now,options:undefined})===JSON.stringify({...original,options:undefined});
}
