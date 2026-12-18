import type {FormField} from '../common/types';

const subject='(?:school|college|university|course|project|team|club|event|festival|product|file|device|model|pet|dog|cat|animal)';
const name='(?:(?:first|given|family|last|full|middle)?name|surname)';
const nonPersonalName=new RegExp('^(?:your|my|the)?(?:'+subject+'s?'+name+'|'+name+'of(?:the|your|a|my)?'+subject+')(?:required|optional)?$');

// English role terms can also be substrings of ordinary words (capacity,
// estate, microphone). Split identifiers before normalization loses boundaries.
// Retain common unseparated codes such as shippingcity and homephone.
const fragments:Record<string,RegExp>={
  city:/city|town|locality/,
  prefecture:/state|province|prefecture/,
  phone:/phone|mobile/,
  postal_code:/zip/,
};
const contactCode=/^(?:(?:my|your|home|work|personal|business|addr(?:ess)?|ship(?:ping)?|bill(?:ing)?|contact|buyer|user|customer|mailing)){0,2}(?:(?:city|town|township|locality|state|province|prefecture|zip)(?:name|id|code)?|(?:mobile|telephone|cellphone|mobilephone|phone)(?:number|no|num|confirm)?)[0-9]*$/;
export function embeddedOnly(text:string,term:string,key:string):boolean {
  const marker=fragments[key];
  if(!marker?.test(term) || !/^[a-z0-9]+$/.test(term))return false;
  const tokens=text.normalize('NFKC').replace(/([a-z0-9])([A-Z])/g,'$1 $2').toLowerCase().split(/[^a-z0-9]+/);
  return !tokens.some(word=>marker.test(word)&&contactCode.test(word));
}

// A technical address, a question about contact preferences or a piece of
// equipment is not a destination for the user's address, phone or email.
const unrelated=[
  /^(?:your|local|client|server|public|private|static|source|host|device)?(?:ip(?:v[46])?|mac)address/,
  /(?:web(?:site)?|url|network|server|wallet|blockchain|school|employer|university)address/,
  /zip(?:file|archive|folder|format)/,
  /(?:phone|mobile|telephone)(?:app|model|manufacturer|make|brand|device|operatingsystem|platform|carrier|type|plan|provider|preference)/,
  /(?:company|organisation|organization|employer)(?:size|industry|headcount|profile|website|url|description|logo|registration|address)/,
  /(?:email|mail|phone)(?:subject|body|message|comment|preference|frequency|notification|settings|updates)/,
  /^(?:maywe|canwe|shouldwe|doyou|wouldyou|canyou|please)?(?:emailme|emailyou|callyou|textyou)/,
  /^(?:please)?(?:describe|commenton|tellusabout|givemoreinformationabout)/,
  /^(?:your)?(?:email|cellphone|mobilephone|phone|telephone|zipcode|postalcode|city|state)preferences?$/,
];

// A recognizable piece of a name does not identify its subject. A visible
// or accessible caption can veto even a generic name or autocomplete token.
export function unrelatedPurpose(field:FormField,captions:string[]=[]):boolean {
  return [field.label,...captions,field.name,field.elementId??'',field.placeholder].some(text=>{
    const term=text.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu,'');
    return nonPersonalName.test(term) || unrelated.some(pattern=>pattern.test(term));
  });
}
