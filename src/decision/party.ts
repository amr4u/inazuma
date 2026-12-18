import type {FormField, PageSnapshot, Profile} from '../common/types';
import {conflictingRoles, eligible, localPlan} from './local';
import {resolveActions} from './resolve';

export type Party = NonNullable<FormField['party']>;

// A role is only a reason to withhold the active profile. None of these
// translations authorizes selecting a second profile. Bound Latin words,
// while allowing punctuation, accents and indexed or camel-case identifiers.
const thirdParty=[
  /(?:^|[^a-z])(?:guardians?|parents?|caregivers?|referees?|referrers?|supervisors?|next[\W_]*of[\W_]*kin)(?:$|[^a-z])/i,
  /(?:^|[^a-z])(?:notfall[\W_]*(?:kontakt(?:person)?|person)|erziehungsberechtigte[rn]?|nood[\W_]*contact(?:persoon)?|voogd)(?:$|[^a-z])/i,
  /(?:^|[^a-z])(?:(?:responsable|representant)[\W_]+legal|tuteur|tutrice|contact[\W_]+d[\W_]*urgence|personne[\W_]+a[\W_]+prevenir)(?:$|[^a-z])/i,
  /(?:^|[^a-z])(?:contacto|contato|contatto)[\W_]+(?:(?:en|em)[\W_]+caso[\W_]+)?d[ei][\W_]+emergen(?:cia|za)(?:$|[^a-z])/i,
  /(?:^|[^a-z])(?:opiekun[\W_]+prawny|zakonny[\W_]+zastupce|tutore|osoba[\W_]+do[\W_]+kontaktu[\W_]+w[\W_]+naglych)(?:$|[^a-z])/i,
  /監護人|监护人|保護者|緊急連絡先|緊急聯絡人|紧急联系人|推薦人|推荐人|紹介者|보호자|비상\s*연락|ولي\s*الامر/,
];

// Text and indexed field names may refer to another person even without a
// surrounding fieldset. These cues can only rule a field out, never grant it.
export function otherPerson(text:string):boolean {
  const words=text.normalize('NFKD').replace(/\p{M}/gu,'').normalize('NFC').replace(/([a-z])([A-Z])/g,'$1 $2');
  return thirdParty.some(pattern=>pattern.test(words))
    || /(?:^|[^a-z])(?:begeleiders?|begleitperson(?:en)?|teilnehmer(?:in(?:nen)?)?|accompagnant(?:e)?s?|accompagnateur(?:s)?|accompagnatrice(?:s)?|acompanantes?|acompanhantes?|invitad[oa]s?|companions?|participantes?|participants?|passengers?|attendees?|guests?|travell?ers?)(?:$|[^a-z])/i.test(words)
    || /(?:^|[^a-z])(?:osoba[\W_]+towarzyszaca|medfoljande|pendamping|accompagnator[ei]|accompagnatric[ei]|insotitor|insotitoare)(?:$|[^a-z])/i.test(words)
    || /(?:^|[^a-z])(?:people|persons?|children|members?|contacts?)[\W_]*\d/i.test(words)
    || /同行人|同伴者|陪同者|旅客|乘客|參加者|参加者|宿泊者|동반자/.test(text.normalize('NFKC'));
}

export function partyFor(legend:string):Party|undefined {
  // A number distinguishes people, never permission to pick one of them.
  const s=legend.normalize('NFKC').replace(/\s/g,'').replace(/[:*]$/,'').replace(/(?:#?\d+|\(\d+\))$/,'');
  if(/^(?:your|my)?(?:pet|dog|cat|animal)(?:details|profile|information|info)?$/i.test(s))return 'unassigned';
  if(/^(收件人|收件人資料|受取人|お届け先|配送先|recipient|shippingaddress)$/i.test(s))return 'recipient';
  if(/^(家屬|家人|家族情報|ご家族|同行者|緊急聯絡人|familymember|emergencycontact)$/i.test(s))return 'family';
  // Neither an index nor a generic participant role identifies the profile owner.
  if(/^(?:passenger|travell?er|attendee|participant|guest|person|child|guardian|dependent|旅客|乘客|參加者|参加者|宿泊者|配偶|子女)(?:details|information|資料|情報)?$/i.test(s))
    return 'unassigned';
}

// Remove only the explicit group prefix for classification. Retain filled
// contacts when checking uniqueness. A manual value is still a second person.
export function partyContact(field:FormField):FormField|undefined {
  // Keep the heading and all protection signals for diagnostics. This form
  // never participates in the secondary-profile resolver.
  if(field.party==='unassigned'){
    // An ARIA-only contact group is diagnostic, never assignable. Remove
    // just the recognized group caption when checking unrelated exclusions.
    const context=partyFor(field.context)?'':field.context;
    return eligible({...field,party:undefined,context}) ? field : undefined;
  }
  if(!field.party || partyFor(field.context)!==field.party || field.registration)return;
  const strip=(text:string)=>{
    if(field.party==='recipient')return text.replace(/^(recipient|收件人|受取人)[_.-]?/i,'');
    // "Family name" is a surname, even inside a family member's fieldset.
    if(field.party!=='family' || /^family[\s_.-]*name(?:$|[\s_.:()*＊-])/i.test(text))return text;
    return text.replace(/^(family|relative|家屬)[_.-]?/i,'');
  };
  const contact={...field,party:undefined,context:'',label:strip(field.label),
    name:strip(field.name),elementId:strip(field.elementId||'')};
  if(!eligible(contact)||!/^(text|tel|email|select|number|textarea)$/.test(contact.inputType))return;
  return contact;
}

const contactKeys=new Set('family_name given_name full_name family_name_kana given_name_kana name_kana phone email postal_code country city prefecture address building'.split(' '));

export function partyActions(snapshot:PageSnapshot, party:Exclude<Party,'unassigned'>, profile?:Profile, reasons=new Map<string,string>()){
  const targets=snapshot.fields.filter(f=>f.party===party);
  if(!targets.length)return [];
  const repeated=targets.some(f=>f.partyRepeated) || new Set(targets.map(f=>f.partyGroup)).size!==1;
  const conflict=targets.some(f=>f.partyConflict || f.partyGroup===undefined);
  if(snapshot.truncated || repeated || conflict || !profile){
    for(const f of targets) reasons.set(f.id, f.filled?'已有內容':
      snapshot.truncated?'掃描未完成，無法確認人物區塊是否唯一':
      repeated?'多個同類人物區塊，請手動填寫':conflict?'人物歸屬不明':
      party==='family'?'未指定家屬或同行者':'未指定收件人');
    return [];
  }
  const fields=targets.flatMap(f=>partyContact(f)??[]);
  const scoped={...snapshot,fields};
  const plan=localPlan(scoped,{id:profile.id,name:profile.name,fields:[]});
  const unique=plan.fields.filter((d,i)=>{
    if(fields[i].filled) reasons.set(d.fieldId,'已有內容');
    else if(!d.profileKey || !contactKeys.has(d.profileKey) || conflictingRoles(fields[i]))
      reasons.set(d.fieldId,'無法判定聯絡欄位');
    else if(plan.fields.some(other=>other!==d && other.profileKey===d.profileKey))
      reasons.set(d.fieldId,'多個相同用途的欄位');
    else return true;
    return false;
  });
  return resolveActions(scoped,{...plan,fields:unique},profile,false,reasons).actions;
}
