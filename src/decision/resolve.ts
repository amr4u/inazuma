import type { DecisionPlan, FillAction, FormField, PageSnapshot, Profile } from '../common/types';
import { derivedParts, formatContactValue, formatPhone, joinedName } from './vendor/profile-formats';
import { segmentValue } from './segments';
import { eligible } from './local';

function resolveValue(f:FormField,key:string,values:Map<string,string>):string|undefined {
  const get=(k:string)=>values.get(k) || '';
  const role=key.replaceAll('_','-');
  const target={...f,hint:f.context};
  if (key==='full_name' || key==='name_kana') {
    const suffix=key==='name_kana'?'_kana':'';
    const family=get('family_name'+suffix),given=get('given_name'+suffix);
    const full=family && given ? joinedName(family,given,target,get(key)) : get(key);
    return formatContactValue(full,role,target);
  }
  if (f.digitsOnly && (key==='phone' || key==='postal_code')) {
    const digits=get(key).normalize('NFKC').replace(/[\s‐‑−-]/g,'');
    return /^\d+$/.test(digits) ? digits : undefined;
  }
  if (key==='middle_name' && /^\s*[*]?\s*middle\s+initial\s*[:*]?\s*$/i.test(f.label)) {
    return get(key).trim().normalize('NFC').match(/^\p{L}\p{M}*/u)?.[0];
  }
  if (key==='phone') return formatPhone(get(key),target);
  if (key==='prefecture' && f.maxLength===2 && get('country').match(/^(?:US|USA|United States)$/i))
    return get('state_code') || get(key);
  if (key==='postal_code') return formatContactValue(get(key),'postal-code',target);
  if (get(key)) return formatContactValue(get(key),role,target);
  const part = new Map(Object.entries({
    postal_prefix:'postal-prefix',postal_suffix:'postal-suffix',
    phone_area:'tel-area-code', phone_prefix:'tel-local-prefix',phone_suffix:'tel-local-suffix'
  })).get(key);
  if (part) {
    const postal=key.startsWith('postal');
    return derivedParts({role:postal?'postal-code':'tel',value:get(postal?'postal_code':'phone')})?.[part];
  }
  if (role.includes('parcel') || role.endsWith('chome'))
    return derivedParts({role:'street-address',value:get('address')})?.[role];
}

export function resolveActions(
  snapshot: PageSnapshot, plan: DecisionPlan, profile: Profile, overwrite = false,
): { actions: FillAction[]; skipped: number } {
  const fields = new Map(snapshot.fields.map(f => [f.id, f]));
  const values = new Map(profile.fields.filter(f=>f.type!=='secret').map(f => [f.key, f.value]));
  const actions: FillAction[] = [];
  for (const decision of plan.fields) {
    const field = fields.get(decision.fieldId);
    if (!field || !decision.profileKey || !eligible(field) || (field.filled && !overwrite)) continue;
    const key=decision.profileKey;
    const value=decision.segmentWidths && !values.get(key) ?
      segmentValue(key,values.get(key.startsWith('phone_')?'phone':'postal_code')??'',decision.segmentWidths) :
      resolveValue(field,key,values);
    if (!value || (field.maxLength != null && field.maxLength>=0 && value.length>field.maxLength)) continue;
    if (field.inputType==='email' && decision.profileKey!=='email') continue;
    actions.push({ fieldId:field.id, value });
    fields.delete(field.id);
  }
  return { actions, skipped:snapshot.fields.length-actions.length };
}
