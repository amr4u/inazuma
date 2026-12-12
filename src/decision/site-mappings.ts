import type { FormField, MappingEdit, PageSnapshot, Profile, SiteMapping } from '../common/types';
import { eligible, safeProfileField } from './local';

// Capture IDs change on every scan. Use semantic metadata, never the current value,
// query string, page title, option contents, or field position.
export async function fingerprintFields(snapshot:PageSnapshot):Promise<Map<string,string>> {
  const encoder=new TextEncoder();
  const pairs=await Promise.all(snapshot.fields.filter(f=>eligible(f) &&
    [f.label,f.name,f.elementId,f.placeholder,f.autocomplete].some(s=>s?.trim())).map(async f=>{
    const signature=JSON.stringify([1,f.inputType,f.autocomplete,f.context,f.label,
      f.name||f.elementId,f.placeholder,f.maxLength,f.pattern]);
    const hash=await crypto.subtle.digest('SHA-256',encoder.encode(signature));
    const fingerprint=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
    return [f.id,fingerprint] as const;
  }));
  const counts=new Map<string,number>();
  for(const [,hash] of pairs) counts.set(hash,(counts.get(hash)??0)+1);
  return new Map(pairs.filter(([,hash])=>counts.get(hash)===1));
}

export function mappingChoices(profile:Profile) {
  return profile.fields.filter(f=>safeProfileField(f) && f.value.trim()).map(({key,label})=>({key,label}));
}

function allowed(field:FormField,key:string,available:Set<string>):boolean {
  return available.has(key) && (field.inputType!=='email' || key==='email');
}

export function recalledKeys(snapshot:PageSnapshot, hashes:Map<string,string>, rules:SiteMapping[], profile:Profile) {
  const available=new Set(mappingChoices(profile).map(c=>c.key));
  const byHash=new Map(rules.map(m=>[m.fingerprint,m.key]));
  const keys=new Map<string,string|null>();
  for(const field of snapshot.fields) {
    const hash=hashes.get(field.id);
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
    if(!field || !fingerprint || seen.has(fieldId) || (!overwrite && field.filled) ||
      (key!==null && !allowed(field,key,available))) throw new Error('無法儲存此配對，請重新分析');
    seen.add(fieldId);
    return {origin,profileId:profile.id,fingerprint,key};
  });
}
