import type {FormField} from '../common/types';

const regions=[
  ['TW','TWN','Taiwan','臺灣','台灣','台湾'],
  ['JP','JPN','Japan','日本','日本国'],
  ['US','USA','United States','United States of America','美國','美国','アメリカ'],
  ['GB','GBR','United Kingdom','英国','英國'],
  ['CA','CAN','Canada','加拿大','カナダ'],
  ['HK','HKG','Hong Kong','香港'],
  ['KR','KOR','South Korea','韓國','韓国'],
];
const slim=(s:string)=>s.normalize('NFKC').replace(/[.\s]/g,'').toLowerCase();
const countryNames=(value:string)=>regions.find(row=>row.some(n=>slim(n)===slim(value)));
type CountryChoice={kind:'empty'|'missing'|'conflict'|'ambiguous'}|{kind:'unique';value:string};
export const recognizedCountry=(original:string)=>countryNames(original)?.[0];
export function countryOption(options:NonNullable<FormField['options']>, original:string):CountryChoice {
  const names=countryNames(original);
  const match=names ? options.filter(o=>o.value && (countryNames(o.value)===names || countryNames(o.label)===names)) : [];
  if(!match.length)return {kind:options.some(o=>o.value&&!o.unavailable)?'missing':'empty'};
  if(match.length!==1)return {kind:'ambiguous'};
  if(match[0].unavailable)return {kind:'empty'};
  const {value,label}=match[0];
  if(options.filter(o=>o.value===value).length!==1)return {kind:'ambiguous'};
  const codeCountry=countryNames(value),labelCountry=countryNames(label);
  if((codeCountry && codeCountry!==names) || (labelCountry && labelCountry!==names))return {kind:'conflict'};
  return {kind:'unique',value};
}
export function countryValue(f:FormField,original:string){
  const names=countryNames(original);
  if(!names)return original;
  if(f.kind==='select'){
    const options=f.options??[];
    const choice=countryOption(options,original);
    if(choice.kind==='unique')return choice.value;
    // An initially empty asynchronous select can use the live, semantic check later.
    if(choice.kind==='empty' && !options.some(o=>o.value))return original;
    return;
  }
  if(f.maxLength===2 || f.autocomplete.split(' ').pop()==='country')return names[0];
  if(f.maxLength===3)return names[1];
  if(/english|英文/i.test(f.label+f.placeholder))return names[2];
  return original;
}

export function callingCode(value:string,plus:boolean){
  if(!/^\+?[1-9]\d{0,2}$/.test(value))return;
  return (plus?'+':'')+value.replace(/^\+/,'');
}

// Used only to reject a contradiction in a known option label, never to infer a Profile value.
const knownDialCodes:Readonly<Record<string,string>>={TW:'886',JP:'81',US:'1',GB:'44',CA:'1',HK:'852',KR:'82'};
export function callingCodeOption(options:NonNullable<FormField['options']>,code:string):CountryChoice {
  const choices=options.filter(o=>o.value===code || o.value==='+'+code);
  if(!choices.length)return {kind:options.some(o=>o.value&&!o.unavailable)?'missing':'empty'};
  if(choices.length!==1)return {kind:'ambiguous'};
  if(choices[0].unavailable)return {kind:'missing'};
  const label=choices[0].label.normalize('NFKC').trim();
  const trailer=label.match(/\s*\(\s*(\+?[1-9]\d{0,2})\s*\)$|\s+(\+[1-9]\d{0,2})$/u);
  const beforeTrailingCode=trailer ? label.slice(0,trailer.index).trim() : label;
  const leader=beforeTrailingCode.match(/^\(\s*(\+?[1-9]\d{0,2})\s*\)\s*(?=\S)|^(\+[1-9]\d{0,2})\s+(?=\S)/u);
  // More than one explicit code can appear on either end of the same label.
  // Treat either end as evidence of a contradiction, never an inferred value.
  // A standalone, visibly plus-prefixed code can also precede a service
  // qualifier, e.g. “Taiwan (+81) – Mobile”. Do not split a full number.
  const inlineCodes=Array.from(label.matchAll(/(?:^|[\s(\[\/:;,·・])\+([1-9]\d{0,2})(?=$|[\s)\]\/:;,·・])/gu), match=>match[1]);
  const codes=[trailer?.[1],trailer?.[2],leader?.[1],leader?.[2],beforeTrailingCode,...inlineCodes];
  if(codes.some(raw=>{
    const shown=callingCode(raw??'',false);
    return shown!==undefined && shown!==code;
  }))return {kind:'conflict'};
  const namedCountry=countryNames(leader ? beforeTrailingCode.slice(leader[0].length):beforeTrailingCode)?.[0];
  if(namedCountry && knownDialCodes[namedCountry] && knownDialCodes[namedCountry]!==code)return {kind:'conflict'};
  return {kind:'unique',value:choices[0].value};
}

export function callingCodeSelectValue(f:FormField,code:string):string|undefined {
  const options=f.options??[];
  const choice=callingCodeOption(options,code);
  if(choice.kind==='unique')return choice.value;
  if(choice.kind==='empty' && !options.some(o=>o.value))return '+'+code;
}

export function asciiName(value:string,field:FormField){
  const hint=field.label+' '+field.placeholder;
  if(!/^[\p{Script=Latin} .'-]+$/u.test(value.normalize('NFKC')))return value;
  if(/半角|ascii/i.test(hint))value=value.normalize('NFKC');
  if(/大寫|大文字|upper\s*case/i.test(hint))return value.toUpperCase();
  if(/小寫|小文字|lower\s*case/i.test(hint))return value.toLowerCase();
  return value;
}

const usStates=new Map(Object.entries({
  AL:'Alabama',AK:'Alaska',AZ:'Arizona',AR:'Arkansas',CA:'California',CO:'Colorado',CT:'Connecticut',
  DE:'Delaware',DC:'District of Columbia',FL:'Florida',GA:'Georgia',HI:'Hawaii',ID:'Idaho',IL:'Illinois',
  IN:'Indiana',IA:'Iowa',KS:'Kansas',KY:'Kentucky',LA:'Louisiana',ME:'Maine',MD:'Maryland',
  MA:'Massachusetts',MI:'Michigan',MN:'Minnesota',MS:'Mississippi',MO:'Missouri',MT:'Montana',
  NE:'Nebraska',NV:'Nevada',NH:'New Hampshire',NJ:'New Jersey',NM:'New Mexico',NY:'New York',
  NC:'North Carolina',ND:'North Dakota',OH:'Ohio',OK:'Oklahoma',OR:'Oregon',PA:'Pennsylvania',
  RI:'Rhode Island',SC:'South Carolina',SD:'South Dakota',TN:'Tennessee',TX:'Texas',UT:'Utah',
  VT:'Vermont',VA:'Virginia',WA:'Washington',WV:'West Virginia',WI:'Wisconsin',WY:'Wyoming',
}));

export function usStateSelectValue(field:FormField,country:string,code:string):string|undefined{
  if(field.kind!=='select'||!regions.find(row=>row[0]==='US')?.some(n=>slim(n)===slim(country)))return;
  const state=code.trim().toUpperCase();
  const name=usStates.get(state);
  if(!name)return;
  const options=field.options??[];
  const valueCode=(value:string)=>value.trim().toUpperCase().replace(/^US-/,'');
  const labelMatches=(label:string)=>slim(label)===slim(name)||slim(label)===slim(state);
  // Both a full name and an exact abbreviation label identify a state, but
  // any competing claim by a known value makes the list ambiguous.
  const matches=options.filter(o=>o.value && (labelMatches(o.label)||valueCode(o.value)===state));
  if(matches.length!==1 || matches[0].unavailable || !labelMatches(matches[0].label))return;
  const value=matches[0].value;
  // The native select setter needs a unique value, including disabled duplicates.
  if(options.filter(o=>o.value===value).length!==1)return;
  const optionCode=valueCode(value);
  if(usStates.has(optionCode)&&optionCode!==state)return;
  return value;
}
