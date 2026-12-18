import {suggestionEvidence} from '../decision/ai-signals';
import {unrelatedPurpose} from '../decision/purpose';
import {otherPerson,partyContact,partyFor,type Party} from '../decision/party';
import {conflictingName,neighbour,consistentRegistration,type Neighbour} from '../decision/context';
import type { FormField, PageSnapshot } from '../common/types';
import {conflictingCaptions,eligible,eligibleIgnoringNativeTypeConflict,nativeTypeConflict,role} from '../decision/local';
import {mappingIdentity} from '../decision/site-mappings';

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
  edited?:boolean;
  party?:Party;
  roster?:string;
}
const targets=new Map<string,Target>();
let expiry:number|undefined;

// Equal text is insufficient: the user may type and clear a field, or retype
// the approved text before undo. Keep only node identity for this capture.
let userEdits=new WeakSet<EventTarget>();
function noteEdit(event:Event){
  if(event.isTrusted)userEdits.add(event.composedPath()[0]);
}
function expireCapture(){
  targets.clear();
  memo=undefined;
  userEdits=new WeakSet();
  document.removeEventListener('input',noteEdit,true);
  document.removeEventListener('change',noteEdit,true);
}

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

// The rendered ancestry of a select can cross a slot or a shadow host.
export function selectStillLoading(el:HTMLSelectElement):boolean {
  const marked='[aria-busy="true" i]';
  if(el.closest(marked)) return true;
  for(let n=parentAcrossRoots(el);n;n=parentAcrossRoots(n)) {
    if(n.matches(marked)) return true;
  }
  return false;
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

function explicitCaptions(el:Control):string[] {
  const labels=Array.from(el.labels??[]).map(l=>{
    // Avoid collecting text from options and neighbouring controls.
    const copy=l.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('select,textarea,script,style,input').forEach(x=>x.remove());
    return clean(copy.textContent);
  });
  return [...new Set([labelledBy(el),clean(el.getAttribute('aria-label')),
    clean(labels.join(' ')),...labels].filter(Boolean))];
}

function labelledBy(el:Element):string {
  return clean(el.getAttribute('aria-labelledby')?.split(/\s+/)
    .map(id=>tree(el).getElementById(id)?.textContent).join(' '));
}

function label(el:Control,captions=explicitCaptions(el)):string {
  if(captions.length)return captions.find(text=>!/^(?:required|optional|必填|必須|任意|[*＊])$/i.test(text)) ?? captions[0];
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
// A nearby heading or row header can rule out the owner. It cannot grant
// permission to fill someone else's data. Never borrow a nested card's title.
function personHeading(parent:Element,child:Element):string {
  const person=(el?:Element|null)=>{
    const text=clean(el?.textContent);
    return text && (partyFor(text) || otherPerson(text)) ? text : '';
  };
  if(parent.matches('tr,[role="row"]'))
    return person(parent.querySelector(':scope > :is(th[scope="row"],[role="rowheader"])'));
  if(!parent.matches('form,section,article,div,li,fieldset,[role="group"],[role="region"],[role="listitem"]'))return '';
  const heading='h1,h2,h3,h4,h5,h6,[role="heading"]';
  // A subsection such as "Contact" does not end "Guest 2". Moving
  // backwards, an equal or deeper heading belongs to a previous section.
  let boundary=Infinity;
  for(let n=child.previousElementSibling;n && boundary>1;n=n.previousElementSibling){
    const title=n.matches(heading)?n:n.matches('header')?n.querySelector(heading):null;
    if(!title)continue;
    const level=Number(title.getAttribute('aria-level') || title.localName.slice(1));
    const rank=Number.isInteger(level) && level>0 ? level : 2;
    if(rank>=boundary)continue;
    const text=person(title);
    if(text)return text;
    boundary=rank;
  }
  return '';
}

const sectionSelector='fieldset,section,article,[role="group"],[role="region"],[role="listitem"]';
function captions(section:Element){
  const legend=section.matches('fieldset') ? clean(section.querySelector(':scope > legend')?.textContent) : '';
  return [legend,labelledBy(section),clean(section.getAttribute('aria-label'))];
}

// Identical sibling contact groups don't establish which one is the owner.
// Check again at write time: a second group may appear after review, or even
// in response to a previous field. Keep prefilled siblings in this check.
function repeatedContact(section:Element,text:string):boolean {
  const normalize=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[\s:*]/g,'');
  const title=normalize(text);
  if(!/^(?:contact(?:details|info|information)?|personaldetails|personalinformation|聯絡資料|聯絡方式|聯絡資訊|聯繫方式|联系方式|連絡先|ご連絡先|連絡先情報|coordonnées|kontakt(?:daten)?|contactgegevens|datosdecontacto)$/.test(title))return false;
  for(const other of Array.from(section.parentNode?.children??[])){
    if(other===section || !other.matches(sectionSelector) || other.matches('[hidden],[inert],[aria-hidden="true"]'))continue;
    if(captions(other).some(c=>normalize(c)===title) &&
       other.querySelector('input:not([type="hidden"]),select,textarea'))return true;
  }
  return false;
}

// Repeated rows and cards may have no legend or indexed name. Require two
// separate roles (a name plus phone or email) in each sibling from the same
// form. A single confirmation field is not another person's contact card.
const cardSelector='div,li,tr,[role="row"],'+sectionSelector;
const cardHeading='legend,h1,h2,h3,h4,h5,h6,[role="heading"],th[scope="row"],[role="rowheader"]';

function contactCards(){
  const cache=new WeakMap<ParentNode,Map<HTMLFormElement|null,Set<Element>>>();
  function groups(parent:ParentNode){
    let found=cache.get(parent);
    if(found)return found;
    found=new Map<HTMLFormElement|null,Set<Element>>();
    cache.set(parent,found);
    const candidates=Array.from(parent.children).filter(c=>c.matches(cardSelector));
    if(candidates.length<2)return found;
    for(const card of candidates){
      const inputs=card.querySelectorAll('input');
      if(inputs.length<2 || captions(card).some(Boolean) || card.querySelector(cardHeading))continue;
      const contacts=new Map<HTMLFormElement|null,Set<string>>();
      for(const input of Array.from(inputs)){
        if(contacts.get(input.form)?.size===2 || !['text','email','tel'].includes(input.type) || !visible(input))continue;
        const probe:FormField={id:'',kind:'text',inputType:input.type,name:input.name||input.id,
          autocomplete:input.autocomplete,label:label(input),placeholder:'',context:'',filled:false,required:false};
        // An AI-only hint may veto an ambiguous identity, never authorize it.
        const key=role(probe)??suggestionEvidence(probe)?.key;
        if(!key || !['given_name','family_name','full_name','email','phone'].includes(key))continue;
        const part=contacts.get(input.form)??new Set<string>();
        part.add(key.endsWith('_name')?'name':'contact');
        contacts.set(input.form,part);
        if(part.size===2){
          const cards=found.get(input.form)??new Set<Element>();
          cards.add(card);
          found.set(input.form,cards);
        }
      }
    }
    return found;
  }
  return (el:Control)=>{
    for(let card=parentAcrossRoots(el);card && card!==el.form;card=parentAcrossRoots(card)){
      const parent=card.parentNode;
      if(!parent || parent.children.length<2 || !card.matches(cardSelector))continue;
      if(card.querySelectorAll('input').length<2)continue;
      const matches=groups(parent).get(el.form);
      if(matches && matches.size>1 && matches.has(card))return true;
    }
    return false;
  };
}

// Use only a fieldset's own legend. A nested legend cannot identify siblings.
// Walk across open shadow hosts and slots as well as ordinary DOM parents.
function sections(el:Control) {
  const result=[];
  let child:Element=el;
  for(let parent=parentAcrossRoots(el);parent;child=parent,parent=parentAcrossRoots(parent)){
    const heading=personHeading(parent,child);
    if(!heading && !parent.matches(sectionSelector))continue;
    const titles=captions(parent);
    const legend=titles[0];
    // Only explicit fieldset legends can authorize selecting a second profile.
    // ARIA headings supply context and can veto writes on an identity change.
    for(const text of new Set([...titles,heading])){
      if(!text)continue;
      const role=partyFor(text);
      const repeated=!role && repeatedContact(parent,text);
      const party:Party|undefined=text===legend && role ? role :
        role || repeated || otherPerson(text) ? 'unassigned' : undefined;
      result.push({node:parent,text,role,party,repeated});
    }
  }
  return result;
}

// An approval for a secondary contact is valid only for the original set of
// visible controls. Ignore values and options that change during this batch.
function partyRoster(party:Party):string|undefined {
  const members=[];
  let group:Element|undefined;
  for(const node of controls(document)){
    // A heading may establish that another group exists, even when it
    // cannot authorize writing there. Count it before granting a roster.
    const path=sections(node);
    const matching=path.filter(s=>s.role===party);
    if(!matching.length || !visible(node))continue;
    for(const section of matching){
      if(group && group!==section.node)return;
      group=section.node;
    }
    members.push([nodeGroup(node),path.map(s=>[nodeGroup(s.node),s.text]),
      node.name,node.id,node.type,node.autocomplete,label(node)]);
  }
  if(group)return JSON.stringify(members);
}

function unchangedParty(t:Target):boolean {
  return !t.party || (t.roster!==undefined && t.roster===partyRoster(t.party));
}

function describe(el:Control,id:string,isRepeated=contactCards()):FormField {
  const select=el instanceof HTMLSelectElement;
  const titles=explicitCaptions(el);
  const rawLabel=label(el,titles);
  const privateId=/password|passcode|cc[-_]?num|one[-_]?time|credit[-_]?card|card[-_]?number|cvv|captcha|otp/i.test(el.id);
  const nearCard=/name|名前|姓名|氏名|フルネーム/i.test([el.name,el.id,el.getAttribute('placeholder'),rawLabel].join(' ')) && paymentContext(el);
  const path=sections(el);
  const owners=path.filter(s=>s.party);
  const context=owners[0]??path[0];
  const legend=context?.text??'';
  // Retain the format constraint only. Titles can contain personal examples.
  const cue=[rawLabel,el.title,el.getAttribute('placeholder')].join(' ').normalize('NFKC');
  const digitsOnly=/ハイフン\s*(?:\(\s*[-‐−]\s*\))?\s*(?:は|を)?\s*(?:なし|無し|不要|入れず)|数字のみ|digits only|no hyphens/i.test(cue);
  const options=select?selectOptions(el):undefined;
  const field:FormField={
    id,kind:select?'select':el instanceof HTMLTextAreaElement?'textarea':el.type==='date'?'date':'text',
    inputType:select?'select':el.type,label:rawLabel,name:el.name||el.id,elementId:el.id,
    placeholder:el.getAttribute('placeholder')??'',autocomplete:el.getAttribute('autocomplete')??'',
    context:privateId||nearCard||protectedHost(el)?'payment':legend,group:nodeGroup(el.form??tree(el)),filled:!!el.value,required:el.required,options,
    digitsOnly,maxLength:select?undefined:el.maxLength,pattern:el.getAttribute('pattern')??''
  };
  if(field.context===legend)field.party=context?.party;
  if(context?.repeated)field.repeatedContact=true;
  if(path.length)field.section=nodeGroup(path[0].node);
  if(path.length>1)field.otherContexts=path.filter(s=>!s.party && s!==context).map(s=>s.text);
  if(field.party){
    field.partyGroup=nodeGroup(owners[0].node);
    if(owners.length>1 || path.some(s=>/^(本人|本人資料|ご本人|本人情報|寄件人|sender|mydetails|yourdetails)$/i
      .test(s.text.normalize('NFKC').replace(/\s/g,''))))field.partyConflict=true;
  }
  // Do not let an accessible name hide a different visible person.
  if(conflictingCaptions(titles))field.captionConflict=true;
  field.unrelatedPurpose=unrelatedPurpose(field,titles);
  if([field.label,...titles,field.name,field.elementId??'',field.autocomplete,field.placeholder].some(otherPerson))
    field.party='unassigned';
  if(isRepeated(el)){
    field.party='unassigned';
    field.repeatedContact=true;
  }
  // Recompute for every target check, including before writes and on page redraw.
  if(conflictingName(field) && el.form && el.form.elements.length<=180 &&
     Array.from(el.labels??[]).some(l=>l.getClientRects().length && getComputedStyle(l).visibility==='visible' &&
       getComputedStyle(l).opacity!=='0' && clean(l.textContent)===rawLabel)){
    const sequence:Neighbour[]=[];
    for(const n of Array.from(el.form.elements)){
      if(!(n instanceof HTMLInputElement || n instanceof HTMLSelectElement || n instanceof HTMLTextAreaElement))continue;
      if(n===el){sequence.push('target');continue;}
      if(n.type==='hidden'||!visible(n))continue;
      sequence.push(neighbour(n.type,n.autocomplete,n.name||n.id,label(n)));
    }
    if(consistentRegistration(sequence))field.registration=sequence;
  }
  return field;
}

// Read the field description before a framework's input handler replaces
// the element. Never include the current value or send an edit to storage.
export function editIdentity(node:EventTarget):string|undefined {
  if(!(node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement || node instanceof HTMLSelectElement))return;
  if(!node.isConnected || (node instanceof HTMLInputElement && !['text','tel','email','number','url','search'].includes(node.type)))return;
  const field=describe(node,'');
  if(eligible(field))return mappingIdentity(field,location.href).signature;
}

// Only touched controls and metadata from an active review are retained.
// A collapsed group may disappear for a scan, so keep the record in its
// original form until navigation or the existing idle timeout.
function editMemo(){
  const nodes=new WeakSet<Control>();
  const identifiers=new WeakMap<Node,Set<string>>();
  const url=location.href;
  return {
    url,
    record(target:Target){
      if(target.url!==url || (!target.edited && !userEdits.has(target.node)))return;
      nodes.add(target.node);
      const field=JSON.parse(target.signature) as FormField;
      if(!eligible(field))return;
      const scope=target.form??target.root;
      const keys=identifiers.get(scope)??new Set<string>();
      keys.add(mappingIdentity(field,url).signature);
      identifiers.set(scope,keys);
    },
    has(node:Control,field:FormField){
      if(nodes.has(node))return true;
      const keys=identifiers.get(node.form??tree(node));
      return !!keys && eligible(field) && keys.has(mappingIdentity(field,url).signature);
    }
  };
}
let memo:ReturnType<typeof editMemo>|undefined;

export function capturePage(keep?:Set<string>,edited?:(node:Control,field:FormField)=>boolean,onRoot?:(root:ShadowRoot)=>void):PageSnapshot {
  if(memo?.url!==location.href)memo=editMemo();
  for(const [id,target] of targets){
    memo.record(target);
    if(!keep?.has(id))targets.delete(id);
  }
  window.clearTimeout(expiry);
  if(!keep?.size)userEdits=new WeakSet();
  document.addEventListener('input',noteEdit,true);
  document.addEventListener('change',noteEdit,true);
  expiry=window.setTimeout(expireCapture,300000);
  const fields:FormField[]=[];
  const token=crypto.randomUUID();
  let truncated=false;
  const seen=new Map<ParentNode,Map<string,Target>>();
  const positions=new Map<Node,number>();
  // Share structural reads only within this synchronous scan. Each write
  // checks a fresh view, including changes made by earlier input handlers.
  const isRepeated=contactCards();
  for(const node of controls(document,0,onRoot)) {
    const container=node.parentNode??tree(node);
    const position=positions.get(container)??0;
    positions.set(container,position+1);
    if(fields.length>=180){truncated=true;break;}
    if (!visible(node)) continue;
    const id=token+'-'+fields.length;
    const field=describe(node,id,isRepeated);
    // Keep a safe caption for the omission list, but leave the conflict
    // flag on the snapshot so memory and both decision paths cannot use it.
    const diagnostic=field.captionConflict || field.unrelatedPurpose
      ? {...field,captionConflict:undefined,unrelatedPurpose:false}:field;
    if (!eligibleIgnoringNativeTypeConflict(diagnostic) && !partyContact(diagnostic)) continue;
    // Mark only the review copy as occupied. Keep the actual empty DOM
    // signature for an explicit, individually approved refill and undo.
    const wasEdited=memo.has(node,field) || !!edited?.(node,field);
    const manuallyCleared=wasEdited && !field.filled;
    fields.push({...field,filled:field.filled||manuallyCleared,manuallyCleared,
      container:nodeGroup(container),position});
    const waiting=node instanceof HTMLSelectElement && !node.value &&
      !Array.from(node.options).some(o=>o.value && !o.matches(':disabled') && !o.hidden);
    const parent=node.parentNode;
    const identifier=node.name||node.id;
    const t:Target={node,form:node.form,root:tree(node),url:location.href,signature:JSON.stringify(field),
      parent,identifier,unique:!!identifier && !!parent,
      emptySelect:waiting?JSON.stringify({...field,options:undefined}):undefined,before:node.value};
    if(wasEdited)t.edited=true;
    if(field.party)t.party=field.party;
    if(parent && identifier){
      const group=seen.get(parent)??new Map<string,Target>();
      const other=group.get(identifier);
      if(other) other.unique=t.unique=false;
      group.set(identifier,t);
      seen.set(parent,group);
    }
    targets.set(id,t);
  }
  // Only actionable secondary groups need a membership check. With an
  // incomplete scan there is no evidence that a person occurs only once.
  if(!truncated){
    const rosters=new Map<Party,string|undefined>();
    for(const field of fields){
      if(!field.party || field.party==='unassigned')continue;
      if(!rosters.has(field.party))rosters.set(field.party,partyRoster(field.party));
      const roster=rosters.get(field.party);
      if(roster===undefined)field.partyRepeated=true;
      else targets.get(field.id)!.roster=roster;
    }
  }
  return {url:location.href,title:document.title.slice(0,120),fields,truncated};
}

// A fresh scan invalidates all previous IDs, even if the new page has the same controls.
export function currentTarget(id:string, expected?:string):Control|undefined {
  const t=targets.get(id);
  if (!t || userEdits.has(t.node) || location.href!==t.url || tree(t.node)!==t.root || t.node.form!==t.form || !visible(t.node) ||
      t.node.value!==(expected??t.before)) return;
  if(expected===undefined && !unchangedParty(t))return;
  const descriptor=describe(t.node,id);
  descriptor.filled=!!t.before;
  if (!nativeTypeConflict(descriptor) && JSON.stringify(descriptor)===t.signature) return t.node;
}

// Use only the caption already shown at preview time. A changed page or
// user edit must not put the new value into a status message.
export function failureDetail(id:string,reason:string):string {
  const t=targets.get(id);
  if(!t)return reason;
  const field=JSON.parse(t.signature) as FormField;
  const caption=field.label || field.name || field.placeholder || field.inputType;
  if(reason==='欄位已變更' && location.href===t.url && t.node.isConnected && visible(t.node)
    && describe(t.node,id).repeatedContact)reason='重複的聯絡資料區塊，人物歸屬不明';
  return [field.context,caption,userEdits.has(t.node)?'已手動編輯，保留修改':reason].filter(Boolean).join(' · ');
}

// A dependent list may load after a previous selection. Only refresh its options,
// pinning the same initially empty node, URL, form, field metadata and empty value.
export function selectOptions(el:HTMLSelectElement):NonNullable<FormField['options']> {
  return Array.from(el.options).slice(0,300).map(o=>({
    label:clean(o.label),value:o.value,
    ...(o.matches(':disabled') || o.hidden || o.closest('optgroup[hidden],optgroup[disabled]')
      ? {unavailable:true as const}:{}),
  }));
}

export function waitingForOptions(id:string):boolean {
  return !!targets.get(id)?.emptySelect;
}

export function pendingSelect(id:string):HTMLSelectElement|undefined {
  const t=targets.get(id);
  if(!t?.emptySelect || userEdits.has(t.node) || !(t.node instanceof HTMLSelectElement) || t.node.value ||
    t.node.parentNode!==t.parent || location.href!==t.url || tree(t.node)!==t.root ||
    t.node.form!==t.form || !visible(t.node)) return;
  if(!unchangedParty(t))return;
  const field=describe(t.node,id);
  if(JSON.stringify({...field,options:undefined})===t.emptySelect) return t.node;
}

export function acceptOptions(id:string):boolean {
  const node=pendingSelect(id);
  const t=targets.get(id);
  if(!t || !node) return false;
  t.signature=JSON.stringify(describe(node,id));
  t.emptySelect=undefined;
  return true;
}

// A framework can replace an input when another field dispatches a change event.
// Never search the entire page or move an approval to a different form or wrapper.
export function recoverReplacement(id:string,expected=''):Control|undefined {
  const t=targets.get(id);
  if(!t || t.party || userEdits.has(t.node) || !t.unique || t.before || t.node.isConnected || !t.parent?.isConnected ||
    t.url!==location.href || t.node.value!==expected) return;
  const matches=Array.from(t.parent.children).filter((n):n is Control=>
    (n instanceof HTMLInputElement || n instanceof HTMLSelectElement || n instanceof HTMLTextAreaElement) &&
    (n.name||n.id)===t.identifier);
  if(matches.length!==1) return;
  const node=matches[0];
  if(userEdits.has(node) || node.form!==t.form || tree(node)!==t.root || node.value!==expected || !visible(node)) return;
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
  if(!t || userEdits.has(t.node) || expected!=='' || t.before!=='' || t.url!==location.href) return false;
  if(!t.node.isConnected) return !!recoverReplacement(id,expected);
  if(!(t.node instanceof HTMLSelectElement) || t.node.value!=='' || !visible(t.node) ||
    tree(t.node)!==t.root || t.node.form!==t.form) return false;
  const now=describe(t.node,id);
  const original=JSON.parse(t.signature) as FormField;
  return eligible(now) && JSON.stringify({...now,options:undefined})===JSON.stringify({...original,options:undefined});
}
