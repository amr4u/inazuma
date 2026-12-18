import {countryValue,callingCode,callingCodeSelectValue,recognizedCountry,asciiName,usStateSelectValue} from './regions';
import {reviewedName} from './context';
import type { DecisionPlan, FillAction, FormField, PageSnapshot, Profile } from '../common/types';
import { derivedParts, formatContactValue, formatPhone, joinedName } from './vendor/profile-formats';
import { segmentValue, taiwanPostalSegment } from './segments';
import {birthPart,birthdayValue} from './birthday';
import { eligible, nativeTypeAllowsKey } from './local';

function resolveValue(f:FormField,key:string,values:Map<string,string>):string|undefined {
  const get=(k:string)=>values.get(k) || '';
  const role=key.replaceAll('_','-');
  const target={...f,hint:f.context};
  if(key==='extension')return /^\d{1,8}$/.test(get(key))?get(key):undefined;
  if(key==='country')return countryValue(f,get(key));
  if(key==='phone_country'){
    const code=callingCode(get(key),false);
    if(!code)return;
    if(f.kind==='select')return callingCodeSelectValue(f,code);
    return callingCode(code,!f.digitsOnly && f.inputType!=='number' && f.maxLength!==code.length);
  }
  if(/^(family_name|given_name|latin_family|latin_given)$/.test(key))return asciiName(get(key),f);
  if (key==='full_name' || key==='name_kana') {
    const suffix=key==='name_kana'?'_kana':'';
    const family=get('family_name'+suffix),given=get('given_name'+suffix);
    if(reviewedName(f) && !get(key) && /^[ぁ-ヿ一-龯]+$/.test(family) && /^[ぁ-ヿ一-龯]+$/.test(given)
       && !/空白|スペース/.test(f.placeholder+f.context))return family+given;
    if(key==='full_name' && !get(key) && /^\s*姓名\s*[*＊]?\s*$/.test(f.label) &&
       /^[\p{Script=Han}ぁ-ヿ]+$/u.test(family) && /^[\p{Script=Han}ぁ-ヿ]+$/u.test(given) &&
       !/空白|スペース/.test(f.placeholder+f.context))return family+given;
    const full=family && given ? joinedName(family,given,target,get(key)) : get(key);
    return asciiName(formatContactValue(full,role,target),f);
  }
  if (f.digitsOnly && (key==='phone' || key==='postal_code')) {
    const digits=get(key).normalize('NFKC').replace(/[\s‐‑−-]/g,'');
    return /^\d+$/.test(digits) ? digits : undefined;
  }
  if (key==='middle_name' && /^\s*[*]?\s*middle\s+initial\s*[:*]?\s*$/i.test(f.label)) {
    return get(key).trim().normalize('NFC').match(/^\p{L}\p{M}*/u)?.[0];
  }
  if (key==='phone') return formatPhone(get(key),target);
  if(key==='prefecture' && !get(key) && f.kind==='select')
    return usStateSelectValue(f,get('country'),get('state_code'));
  if (key==='prefecture' && f.maxLength===2 && get('country').match(/^(?:US|USA|United States)$/i))
    return get('state_code') || get(key);
  if (key==='postal_code') return formatContactValue(get(key),'postal-code',target);
  if(key==='address' && !get(key) && get('street')){
    const piece=(k:string,suffix:string)=>get(k)?get(k)+suffix:'';
    if(get('ban') && get('go') && !get('number'))
      return get('street')+piece('chome','丁目')+piece('ban','番')+piece('go','号');
    if(get('number') && !get('ban') && /地址|路街/.test(f.label))
      return get('street')+piece('section','段')+piece('lane','巷')+piece('alley','弄')+
        piece('number','號')+(get('subnumber')?'之'+get('subnumber'):'');
  }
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
  snapshot: PageSnapshot, plan: DecisionPlan, profile: Profile, overwrite = false, reasons = new Map<string,string>(),
): { actions: FillAction[]; skipped: number } {
  const fields = new Map(snapshot.fields.map(f => [f.id, f]));
  const values = new Map(profile.fields.filter(f=>!f.disabled&&f.type!=='secret').map(f => [f.key, f.value]));
  const actions: FillAction[] = [];
  for (const decision of plan.fields) {
    const field = fields.get(decision.fieldId);
    if (!field || !eligible(field))continue;
    if(field.filled && !overwrite){reasons.set(field.id,'已有內容');continue;}
    if(!decision.profileKey){reasons.set(field.id,'無法判定用途');continue;}
    const key=decision.profileKey;
    if(profile.blockedKeys?.includes(key)||profile.fields.some(f=>f.key===key&&f.disabled)){
      reasons.set(field.id,'Profile 已暫停此欄位');
      continue;
    }
    if(reviewedName(field) && (key!=='full_name'||field.filled))continue;
    if(Boolean(birthPart(field))!==(key==='birth_date'))continue;
    // Explicit Taiwan 3+3 captions also apply to rows in different containers.
    // Never substitute a guessed mapping or duplicate an incomplete district code.
    const twPostal=taiwanPostalSegment(field.label);
    if(twPostal && key!==twPostal)continue;
    const explicit=twPostal && values.get(twPostal)?.normalize('NFKC').trim();
    const widths=values.get(key) ? undefined : decision.segmentWidths;
    const direct=values.get(key);
    const source=twPostal ? (explicit || values.get('postal_code')) : direct || (
      widths || /^(?:postal_(?:prefix|suffix)|phone_(?:area|prefix|suffix))$/.test(key) ?
      values.get(key.startsWith('phone_')?'phone':'postal_code') : undefined);
    const value=twPostal ?
      (explicit ? (/^\d{3}$/.test(explicit)?explicit:undefined) :
        segmentValue(twPostal,source??'',[3,3])) :
      key==='birth_date' ?
      birthdayValue(field,profile.fields.find(f=>f.key===key && f.type==='date')?.value??'') :
      widths ?
      segmentValue(key,source??'',widths,decision.segmentExact) :
      resolveValue(field,key,values);
    if(!value?.trim()){
      reasons.set(field.id,source?.trim()?'資料格式不符':'Profile 無可用資料');
      continue;
    }
    if(field.maxLength != null && field.maxLength>=0 && value.length>field.maxLength){
      reasons.set(field.id,'超過欄位長度限制');
      continue;
    }
    if (!nativeTypeAllowsKey(field,key)) continue;
    const selectCountry=key==='country' && field.kind==='select' && recognizedCountry(direct??'');
    const selectCallingCode=key==='phone_country' && field.kind==='select' && callingCode(direct??'',false);
    actions.push({ fieldId:field.id, value,
      ...(selectCallingCode ? {selectCallingCode} : {}),
      ...(selectCountry ? {selectCountry} : {}),
      ...(widths && decision.segmentGroup ? {segmentGroup:decision.segmentGroup} : {}) });
    fields.delete(field.id);
  }
  return { actions, skipped:snapshot.fields.length-actions.length };
}
