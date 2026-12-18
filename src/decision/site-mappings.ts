import {reviewedName} from './context';
import type { FormField, MappingEdit, PageSnapshot, Profile, SiteMapping } from '../common/types';
import {birthPart} from './birthday';
import { eligible, nativeTypeAllowsKey, safeProfileField } from './local';

// Keep compatibility with encrypted v0.2 site rules for unchanged controls.
// The extra hash lives only for this scan, never as a new identifier in storage.
interface ScanInfo {
  previous:Map<string,string>;
  duplicates:Map<string,string[]>;
}
const scanInfo=new WeakMap<Map<string,string>,ScanInfo>();

// Content scripts use the same equality during a single step session so
// a regenerated ID cannot bring back an edit that the user just cleared.
export function mappingIdentity(f:FormField, url:string){
  // For explicit HTML semantics a generated identifier is not part of
  // identity. Require a stable visible label, group and standard token.
  const semantic=!!f.label.trim() && /^(?:email|given-name|family-name|address-line[12]|postal-code|tel)$/.test(f.autocomplete) && !reviewedName(f);
  const signature=JSON.stringify([semantic?2:1,f.inputType,f.autocomplete,f.context,f.label,
      semantic?null:f.name||f.elementId,f.placeholder,f.maxLength,f.pattern,
      ...(reviewedName(f)?[f.registration,f.elementId,new URL(url).pathname]:[])]);
  return {signature,semantic};
}

// Capture IDs change on every scan. Use semantic metadata, never the current value,
// query string, page title, option contents, or field position.
export async function fingerprintFields(snapshot:PageSnapshot):Promise<Map<string,string>> {
  // A duplicate outside the captured prefix could make a saved rule ambiguous.
  if(snapshot.truncated)return new Map<string,string>();
  const encoder=new TextEncoder();
  const previous=new Map<string,string>();
  const digest=async(text:string)=>{
    const hash=await crypto.subtle.digest('SHA-256',encoder.encode(text));
    return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
  };
  const pairs=await Promise.all(snapshot.fields.filter(f=>eligible(f) && !birthPart(f) &&
    [f.label,f.name,f.elementId,f.placeholder,f.autocomplete].some(s=>s?.trim())).map(async f=>{
    const {signature,semantic}=mappingIdentity(f,snapshot.url);
    if(semantic)previous.set(f.id,await digest(JSON.stringify([1,f.inputType,f.autocomplete,f.context,f.label,
      f.name||f.elementId,f.placeholder,f.maxLength,f.pattern])));
    const fingerprint=await digest(signature);
    return [f.id,fingerprint] as const;
  }));
  const groups=new Map<string,string[]>();
  for(const [id,hash] of pairs){
    const ids=groups.get(hash)??[];
    ids.push(id);
    groups.set(hash,ids);
  }
  const result=new Map<string,string>();
  const duplicates=new Map<string,string[]>();
  for(const [hash,ids] of groups){
    if(ids.length===1)result.set(ids[0],hash);
    else duplicates.set(hash,ids);
  }
  scanInfo.set(result,{previous,duplicates});
  return result;
}

export function mappingChoices(profile:Profile) {
  return profile.fields.filter(f=>!f.disabled && safeProfileField(f) && f.value.trim()).map(({key,label})=>({key,label}));
}

function allowed(field:FormField,key:string,available:Set<string>):boolean {
  if(!eligible(field) || !nativeTypeAllowsKey(field,key))return false;
  if(reviewedName(field))return !field.filled && key==='full_name' &&
    (available.has(key)||(available.has('family_name')&&available.has('given_name')));
  return available.has(key);
}

export function recalledKeys(snapshot:PageSnapshot, hashes:Map<string,string>, rules:SiteMapping[], profile:Profile, ambiguous?:Set<string>) {
  const available=new Set(mappingChoices(profile).map(c=>c.key));
  const byHash=new Map(rules.map(m=>[m.fingerprint,m.key]));
  const keys=new Map<string,string|null>();
  const info=scanInfo.get(hashes);
  // Duplicates cannot be edited or applied. If any of them matches a
  // previous rule, including an explicit skip, do not fall back to a guess.
  if(info)for(const [hash,ids] of info.duplicates){
    if(!byHash.has(hash) && !ids.some(id=>byHash.has(info.previous.get(id)??'')))continue;
    for(const id of ids){
      keys.set(id,null);
      ambiguous?.add(id);
    }
  }
  for(const field of snapshot.fields) {
    const current=hashes.get(field.id);
    if(!current)continue;
    const hash=byHash.has(current)?current:info?.previous.get(field.id);
    if(!hash || !byHash.has(hash)) continue;
    const key=byHash.get(hash);
    // Missing/empty profile values must not fall back to an unrelated guess.
    keys.set(field.id,key && allowed(field,key,available) ? key : null);
  }
  return keys;
}

export function createMappings(snapshot:PageSnapshot, hashes:Map<string,string>, profile:Profile,
  edits:MappingEdit[], overwrite:boolean):SiteMapping[] {
  if(!edits.length || edits.length>hashes.size) throw new Error('請選擇要校正的欄位');
  const available=new Set(mappingChoices(profile).map(c=>c.key));
  const seen=new Set<string>();
  const origin=new URL(snapshot.url).origin;
  return edits.map(({fieldId,key})=>{
    const field=snapshot.fields.find(f=>f.id===fieldId);
    const fingerprint=hashes.get(fieldId);
    if(!field || !eligible(field) || !fingerprint || seen.has(fieldId) || (!overwrite && field.filled) ||
      (key!==null && !allowed(field,key,available))) throw new Error('無法儲存此配對，請重新分析');
    seen.add(fieldId);
    return {origin,profileId:profile.id,fingerprint,key};
  });
}
