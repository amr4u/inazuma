import { taiwanPostalSegment } from './segments';
import {embeddedOnly,unrelatedPurpose} from './purpose';
import {suggestionEvidence} from './ai-signals';
import {accountIdentifier,reviewedName} from './context';
import type {FormField, ProfileSchema, PageSnapshot, DecisionPlan} from '../common/types';
import {birthPart} from './birthday';
import {groupedSegments} from './segments';
import {formatRole} from './vendor/profile-formats';

const standard = new Map(Object.entries({
  'given-name':'given_name', 'family-name':'family_name', name:'full_name',
  'additional-name':'middle_name', email:'email', 'organization':'company',
  'street-address':'address','address-line1':'address','address-line2':'building',
  'address-level1':'prefecture','address-level2':'city','country-name':'country',
  country:'country','postal-code':'postal_code',tel:'phone','tel-national':'phone',
  'tel-area-code':'phone_area','tel-local-prefix':'phone_prefix','tel-local-suffix':'phone_suffix',
}));
const parts = new Map(Object.entries({
  'family-name':'family_name','given-name':'given_name','family-kana':'family_name_kana',
  'given-kana':'given_name_kana','postal-prefix':'postal_prefix','postal-suffix':'postal_suffix',
  'tel-area-code':'phone_area','tel-local-prefix':'phone_prefix','tel-local-suffix':'phone_suffix',
  'before-parcel':'before_parcel','through-chome':'through_chome','after-chome':'after_chome',
  'parcel':'parcel','parcel-rest':'parcel_rest','through-parcel':'through_parcel'
}));
const rules: [string,RegExp][] = [
  // Exact captions survive accent and punctuation normalization without
  // accepting a matching fragment inside an unrelated identifier.
  ['given_name',/^(?:voornaam|imie|fornamn|prenume)$/],
  ['family_name',/^(?:achternaam|nomdefamille|nazwisko|efternamn|numedefamilie)$/],
  ['city',/^(?:woonplaats|stad|miasto|miejscowosc|localitate)$/],
  ['postal_code',/^(?:kodpocztowy|postnummer)$/],
  ['phone',/^(?:telefoon(?:nummer)?|mobilnummer)$/],
  ['email',/^epost$/],
  ['company',/^azienda$/],
  ['full_name',/^adısoyadı$/],
  ['family_name',/^(?:soyad|മറുപേര്)$/],
  ['given_name',/^(?:ad|പേര്)$/],
  ['address',/^adres$/],
  ['city',/^(?:ilce|നഗരം|насел[её]нныйпункт)$/],
  ['country',/^(?:ulce|ulke)$/],
  ['prefecture',/^(?:il|sehir|സംസ്ഥാനം)$/],
  ['postal_code',/postakodu|പിന്‍കോഡ്/],
  ['phone',/contactnumber|മൊബൈല്‍/],
  ['email',/^eposta$|ഇമെയില്‍|^emlogin$/],
  ['email', /電郵|电子邮件|correo|전자우편|электронн.*почт|ईमेल/],
  ['given_name',/^(?:your)?(?:first|given)(?:legal|official|personal)name$/],
  ['family_name',/^(?:your)?(?:last|family)(?:legal|official|personal)name$/],
  ['full_name',/^(?:your)?full(?:legal|official|personal)name$/],
  ['full_name',/fullname|firstname.*lastname|firstandlast|^nameonaccount|^(?:ship|bill)(?:to)?name$|^성명$|^姓名$/],
  ['given_name',/^(?:名字|nome|이름名?|имя|नाम|namadepan)$/],
  ['family_name',/apellido|cognome|sobrenome|^성$|фамилия|उपनाम|namabelakang/],
  ['company',/company|organisation|organization|empresa|societe|会社|公司|firmenname|ragionesociale|회사|названиекомпании|namaperusahaan/],
  ['building',/地址2|addresssecond|complement|adresszusatz|^unit$|informacionadicional|indirizzo2|주소2/],
  ['postal_code',/邮编|postleitzahl|^cap$|^cep$|우편번호|почтовыйиндекс|पिनकोड|kodepos|postal$/],
  ['prefecture',/provincia|provinsi|estado|область|^地區$|^시도$|राज्य/],
  ['city',/stadt|poblacion|^市$|^分區$|citta|시군구|cidade|город|населенныипункт|शहर|kota/],
  ['country',/^land$|^pais$|^pays$/],
  ['phone',/电话|전화|휴대폰|телефон|मोबाइल|telepon/],
  ['address',/straße|indirizzo|^주소|endereco|адрес|улица|alamat/],
  ['family_name_kana', /セイ|せい$|姓.*(?:かな|カナ|フリガナ|ふりがな)|(?:last|family|sei|姓).*kana|kanasei/],
  ['given_name_kana', /メイ|めい$|名.*(?:かな|カナ|フリガナ|ふりがな)|(?:first|given|mei|名).*kana|kanamei/],
  ['name_kana', /ふりがな|フリガナ|^カナ$|^kana$/],
  ['email', /email|メール|電子郵件|電子信箱|邮箱|信箱|^mail(?:address|addr|confirm)?$|courriel|correoelec/],
  ['postal_prefix', /(?:zip|postalcode|郵便番号|郵遞區號)0?1$/],
  ['postal_suffix', /(?:zip|postalcode|郵便番号|郵遞區號)0?2$/],
  ['postal_code', /zip(?!file)|postalcode|postcode|郵便番号|郵遞區號|邮政编码|^〒$|^postal$|^plz$|codepostal|codigopostal/],
  ['phone_area', /areacode|(?:phone|tel|電話番号|携帯電話)part1$|(?:phone|tel|電話番号|携帯電話)0?1$/],
  ['phone_prefix', /(?:phone|tel|電話番号|携帯電話)(?:part|0)?2$|phoneprefix|市内局番/],
  ['phone_suffix', /(?:phone|tel|電話番号|携帯電話)(?:part|0)?3$|phonesuffix|加入者番号/],
  ['phone', /phone|mobile|telephone|^tel(?:no|number)?$|電話|手機|手机|携帯|telefon/],
  ['given_name', /firstname|givenname|forename|^fname$|^first$|^名$|^下の名前$|vorname|prenom|nombre$/],
  ['family_name', /lastname|familyname|surname|^lname$|^last$|^姓(?:氏)?$|^苗字$|nachname|apellido|^nom$/],
  ['middle_name', /middlename|^mname$/],
  ['company', /businessname|企業名|法人名|firma|^business$/],
  ['full_name', /fullname|^yourname(?:required|optional)?$|contactname|^name$|姓名|氏名|お名前|^名前$|フルネーム/],
  ['country', /country|國家|国家|^国$|^pays$/],
  ['prefecture', /state|province|region|prefecture|^pref$|都道府県|縣市|県名|^省$/],
  ['city', /city|town|locality|市区町村|市町村|城市|^ort$|^ville$|ciudad/],
  ['building', /address(?:line)?0?2|addr(?:ess)?0?2|line2$|street2|apartment|suite|^apt|建物|部屋番号|マンション|住所2/],
  ['address', /street|address|addr1|^addr$|住所|地址|町名|番地|strasse|adresse|direccion/],
];
const compact = (s:string) => s.normalize('NFKC').toLowerCase().normalize('NFD').replace(/([a-z])[\u0300-\u036f]+/g,'$1').normalize('NFC').replace(/必須|任意|確認用|[\s\p{P}\p{S}]/gu,'');
const sensitive = /password|passwd|passcode|passphrase|パスワード|暗証|密碼|密码|card|payment|ccfull|^ccfield|ccnum|持卡|卡號|信用卡|有效期|expiration|expiry|^exp(field)?$|(?:tel|hp|wp)ext$|^alternateemail$|cvc|cvv|ccname|securitycode|クレジット|カード|onetime|otp|認証|驗證碼|验证码|captcha|bankaccount|iban|passport|socialsecurity|ssn$|socialsecuritynumber|taxid|routingnumber|^ext$|^other(?:first|last)name|^emailopt|^verifycode|expedicion|expiracion|^verify(?!email)|verification|securityquestion|secret|token|newsletter|subscribe|optin|marketing|メルマガ|メールマガジン|consent|同意|recipient|giftmessage|giftcard|fax|username|personaldocument|documento|passport|birth|身分證|身份证|securityanswer|^answer$|coupon|promo|search|phone(?:number)?[0-9]*ext|extension|^pin$|^pwd$/;

export function safeProfileField(f:ProfileSchema['fields'][number]):boolean {
  return f.type!=='secret' && !sensitive.test(compact(f.key)) && !sensitive.test(compact(f.label));
}
function phoneExtension(f:FormField){
  return /^(text|tel|number)$/.test(f.inputType) &&
    (/(?:^|\s)tel-extension$/i.test(f.autocomplete)||/^(分機|内線|內線|電話分機|phoneextension)$/.test(compact(f.label)));
}

export function eligibleIgnoringNativeTypeConflict(f:FormField):boolean {
  if([f.label,f.name,f.elementId??'',f.context,f.placeholder].some(s=>
    /karten(?:inhaber|typ|nummer|marke)|aufderkarte|prufnummer|gultigbis|^(cc|kk)(brand|nr|name|month|year)$|accountholder|numerodecarte|cryptogramme|^titulaire$/.test(compact(s))))return false;
  if(f.party || f.captionConflict || (f.unrelatedPurpose??unrelatedPurpose(f)))return false;
  // Inner contact headings must not mask outer payment or login sections.
  if(f.otherContexts?.some(context=>!eligibleIgnoringNativeTypeConflict({...f,otherContexts:undefined,context})))return false;
  // Address widgets sometimes use search inputs. Only accept an explicit
  // address token, never a standalone search box.
  if(f.inputType==='search' && !/(?:^|\s)(street-address|address-line1)$/i.test(f.autocomplete))return false;
  if([f.name,f.elementId??'',f.autocomplete,f.label].some(s=>/(?:address|addr)line[3-9]$/.test(compact(s))))return false;
  if(/additional-name/i.test(f.autocomplete) && [f.label,f.name].some(s=>/^(floor|stair|door|room|unit)$/.test(compact(s))))return false;
  if (!['search','text','email','tel','textarea','select','number','url','date'].includes(f.inputType)) return false;
  if (/(?:^|\s)(?:cc-|one-time-code|current-password|new-password|username)/i.test(f.autocomplete)) return false;
  // A family name on the primary profile is distinct from a repeated relative's details.
  if([f.name,f.elementId??'',f.context,f.label].some(s=>{
    const id=compact(s);
    return /family(?:name|kana|sex|birth)\d+|family(?:tel|phone|mobile|email|address)|family\d+(?:name|kana|tel|phone|email|address)|(?:dependent|relative|child)(?:\d+)?(?:name|kana|tel|phone|email|address)/.test(id);
  })) return false;
  if([f.label,f.context,f.name,f.elementId??''].some(s=>
    /家族情報|ご家族|家屬|扶養家族|お子様|familymember|dependent(?:name|first|last)|マイ店舗|希望店舗|店舗検索|(?:store|shop|branch)(?:pref|region|state|city|location|address|zip|postal)/.test(compact(s)))) return false;
  if([f.label,f.name,f.context].some(s=>/secondary(phone|tel|email)|alternatephone|備用電話|緊急聯絡|emergencycontact|同行者|受取人|收件人|收貨人|送禮|第三者|代理人|代理申請|お届け先|收款人|beneficiary|dependents?|guarantor|spouse|名義人/.test(compact(s))))return false;
  if([f.context,f.label,f.name].some(s=>/收件人|受取人|配送先|検索|查詢包裹|伝票番号|追蹤號碼|追踪号码|trackingnumber|訂閱|登入帳號|^subscription$|^login(toyouraccount)?$|^newsletter$/.test(compact(s))))return false;
  const conflict=reviewedName(f);
  if(/(?:^|[.\[_-])(?:userid|login|username|account)(?:$|[.\]_-])/i.test(f.name) && !conflict && f.inputType!=='email')return false;
  if(accountIdentifier(f) && !conflict && f.inputType!=='email')return false;
  if([f.name,f.label,f.elementId??''].some(s=>/preferredname|nickname|通称|ニックネーム|暱稱|稱呼|addressnickname|addressalias/.test(compact(s))))return false;
  if(f.kind!=='select' && [f.name,f.label].some(s=>/^(?:address)?county(?:name)?(?:optional)?$/.test(compact(s))))return false;
  const birthday=birthPart(f);
  if(!birthday && [f.label,f.name,f.autocomplete,f.context].some(s=>/生年月日|出生日期|出生年月日|生日|bday|^dob$/i.test(s)))return false;
  const emailHint=/e-?mail/i.test(f.label) || f.inputType==='email';
  // Billing contact and shipping address inputs may share a payment wrapper.
  // Keep direct card/credential signals blocked on the target itself.
  const identifier=f.elementId??'';
  const address=/^(?:address|city|building|country|prefecture|postal_code|email|phone)$/.test(
    rules.find(([,re])=>re.test(compact(f.name)))?.[0]??'');
  const scoped=address ? identifier.replace(/payment[-_]/ig,'') : identifier;
  return ![f.label,f.name,scoped,f.placeholder,f.context].some(s=>{
    const term=birthday?compact(s).replace(/birth/g,''):compact(s);
    if(conflict && (s===f.name || s===identifier) && term==='username')return false;
    if(phoneExtension(f) && /^(?:phone|tel)?(?:ext|extension)$/.test(term))return false;
    return sensitive.test(emailHint?term.replace(/username/g,''):term);
  });
}

// Compare independent evidence, never a guess derived from the native type.
function explicitNativeSignals(f:FormField):string[] {
  const probe:FormField={id:'',kind:'text',inputType:'text',name:'',label:f.label,
    context:'',placeholder:'',autocomplete:'',filled:false,required:false};
  const caption=role(probe)??suggestionEvidence(probe)?.key;
  const token=f.autocomplete.toLowerCase().trim().split(/\s+/).at(-1)??'';
  const declared=standard.get(token) ?? (/^tel-(?:extension|country-code|local)$/.test(token)?'phone':undefined);
  return [caption,declared].filter((key):key is string=>!!key);
}

// Websites also use tel for a numeric keypad on postal codes. Treat
// these two families as distinct even though both can use the same keyboard.
function telFamily(key:string):'phone'|'postal'|undefined {
  if(/^(?:phone(?:_(?:area|prefix|suffix|country))?|extension)$/.test(key))return 'phone';
  if(/^postal_(?:code|prefix|suffix)$/.test(key))return 'postal';
}

export function nativeTypeConflict(f:FormField):boolean {
  if(f.inputType!=='email' && f.inputType!=='tel')return false;
  const signals=explicitNativeSignals(f);
  if(f.inputType==='email')return signals.some(key=>key!=='email');
  const families=signals.map(telFamily);
  return families.some(x=>!x || (families.length>1 && x!==families[0]));
}

export function nativeTypeAllowsKey(f:FormField,key:string):boolean {
  if(f.inputType==='email')return key==='email' && !nativeTypeConflict(f);
  if(f.inputType!=='tel')return true;
  const family=telFamily(key);
  return Boolean(family && explicitNativeSignals(f).every(signal=>telFamily(signal)===family));
}

export function eligible(f:FormField):boolean {
  return eligibleIgnoringNativeTypeConflict(f) && !nativeTypeConflict(f);
}

// Compare labels in isolation: an input type, autocomplete token or name
// must not turn two opposing labels into the same classification.
export function conflictingCaptions(captions:string[]):boolean {
  if(captions.length<2)return false;
  const purposes=new Set<string>();
  for(const label of captions){
    const probe:FormField={id:'',kind:'text',inputType:'text',name:'',label,
      context:'',placeholder:'',autocomplete:'',filled:false,required:false};
    if(!eligible(probe))return true;
    const key=role(probe)??suggestionEvidence(probe)?.key;
    if(key)purposes.add(key);
  }
  return purposes.size>1;
}

// Compare the visible caption, identifier and autocomplete independently. Restrict
// comparisons to distinct semantic families, not format variants of one value.
export function conflictingRoles(f:FormField){
  if(!eligible(f) || reviewedName(f) || birthPart(f) || !['text','email','tel'].includes(f.inputType))return;
  const base={...f,inputType:'text',autocomplete:'',placeholder:'',elementId:''};
  const label=f.label && (taiwanPostalSegment(f.label)?'postal_code':(role({...base,name:''})??suggestionEvidence(f)?.key));
  const name=f.name && role({...base,label:''});
  const token=f.autocomplete.toLowerCase().split(/\s+/).map(x=>standard.get(x)).find(Boolean);
  const comparable=/^(given_name|family_name|company|email|phone|city|prefecture|country|postal_code)$/;
  const signals=[label,name,token].filter((s):s is string=>!!s && comparable.test(s));
  const other=signals.find(s=>s!==signals[0]);
  if(other)return {label:signals[0],name:other};
}

export function role(f:FormField):string|undefined {
  if (!eligible(f) || f.inputType==='url') return;
  if(reviewedName(f))return 'full_name';
  if(phoneExtension(f))return 'extension';
  if(birthPart(f))return 'birth_date';
  if(/(?:^|\s)tel-country-code(?:$|\s)/i.test(f.autocomplete))return 'phone_country';
  const ac=f.autocomplete.toLowerCase().split(/\s+/).map(x=>standard.get(x)).find(Boolean);
  if (f.kind==='select' && /state|prefecture|province/i.test(f.name) &&
      !embeddedOnly(f.name,compact(f.name),'prefecture')) return 'prefecture';
  if (f.kind==='select' && /countr(?:y|ies)/i.test(f.name)) return 'country';
  const caption=compact(f.label);
  const twPostal=taiwanPostalSegment(f.label);
  if(twPostal)return twPostal;
  if(/^(國碼|電話國碼|国番号|callingcode|phonecountrycode)$/.test(caption))return 'phone_country';
  if(/^(英文姓|姓ローマ字|ローマ字姓|lastnamelatin)$/.test(caption))return 'latin_family';
  if(/^(英文名|名ローマ字|ローマ字名|firstnamelatin)$/.test(caption))return 'latin_given';
  if(/^(customername|buyername|applicantname|legalname|顧客姓名|顧客名)$/.test(caption))return 'full_name';
  if(/^(縣市|省份)$/.test(caption))return 'prefecture';
  if(/^(鄉鎮市區|鄉鎮區)$/.test(caption))return 'city';
  if(/^(路街名或鄉里名稱|路街名|路名|街道名稱)$/.test(caption))return 'street';
  if(caption==='樓層')return 'floor';
  if(caption==='室號' && /^(?:通訊|聯絡|居住|戶籍|寄送|收件|配送|郵寄)?地址$/.test(compact(f.context)))return 'room';
  if(caption==='大樓名稱')return 'building';
  if(/^(county|countyname)$/.test(caption)&&f.kind!=='select')return;
  if(caption==='middleinitial') return 'middle_name';
  if(f.kind==='select' && /^(?:county|countyname)$/.test(caption)){
    // A county selector may actually contain a list of states. Require evidence from the options.
    const labels=new Set(f.options?.flatMap(o=>[compact(o.label),compact(o.value)]));
    return ['california','texas','newyork'].every(k=>labels.has(k)) ? 'prefecture' : undefined;
  }
  if(/^(?:セイ|せい)$/.test(caption)) return 'family_name_kana';
  if(/^(?:メイ|めい)$/.test(caption)) return 'given_name_kana';
  // A numbered Japanese address can start with a municipality and reserve line 3 for the building.
  if(caption==='町名番地' || /^住所[12]?(?:それ以降|町名番地|町名以降|丁目番地)/.test(caption)) return 'address';
  if(!ac){
    const path=compact(f.name||f.elementId||'');
    if(/(?:address|addr)line1$/.test(path))return 'address';
    if(/(?:address|addr)line2$/.test(path))return 'building';
    if(/addresslevel1$/.test(path))return 'prefecture';
    if(/addresslevel2$/.test(path))return 'city';
  }
  const candidates=[f.label,f.name,f.placeholder];
  const id=compact(f.name);
  if (/(?:^|[.$_])name$/i.test(f.name) && /first.*last|last.*first/.test(compact(f.label))) return 'full_name';
  if (/(?:home|work|phone|tel)(?:number)?(?:area|prefix|suffix)$/.test(id))
    return id.endsWith('area')?'phone_area':id.endsWith('prefix')?'phone_prefix':'phone_suffix';
  const segment=id.match(/(?:phone|tel)(?:number)?([123])(?:[a-z]|1)?$/);
  if(segment && f.maxLength && f.maxLength>0 && f.maxLength<=5)
    return ['','phone_area','phone_prefix','phone_suffix'][Number(segment[1])];
  if (/(?:phone|tel)(?:number)?[123]$/.test(id) && (f.maxLength??-1)>5) return 'phone';
  if (/(?:zip|postalcode)1$/.test(id) && (f.maxLength??-1)>4) return 'postal_code';
  for(const s of candidates) {
    const key=parts.get(formatRole(s));
    if(key) return key;
  }
  function guess(text:string) {
    const normalized=compact(text);
    const key=rules.find(([,pattern])=>pattern.test(normalized))?.[0];
    return key && !embeddedOnly(text,normalized,key)?key:undefined;
  }
  // fname/lname are complete codes. Joining arbitrary words first would
  // make 'school name' a surname and 'shelf name' a given name.
  function identifier(text:string){
    const code=text.match(/(?:^|[.$_\[\]-])([fl])name\]?$/i)??text.match(/[a-z0-9]([FL])Name$/);
    if(code)return code[1].toLowerCase()==='f'?'given_name':'family_name';
    return guess(text);
  }
  const label=guess(f.label), name=identifier(f.name)||identifier(f.elementId??'');
  if (!compact(f.label) && /(?:name.*|.*[.$_])(first|last)$/i.test(f.name)) return id.endsWith('first')?'given_name':'family_name';
  if (/^namapenerima/.test(compact(f.label))) return 'full_name';
  if(name==='company') return name;
  if (/(?:phone|tel)[123]$/.test(id) && (f.maxLength??-1)<0 && label==='phone') return 'phone';
  const split = [name,label].find(k=>k && /^(postal_(prefix|suffix)|phone_(area|prefix|suffix)|.*_kana|building)$/.test(k));
  if (/phone|tel|電話/.test(compact(f.label)) && /area$/.test(compact(f.name))) return 'phone_area';
  if (split?.startsWith('phone_') && (f.maxLength??-1)>5) return 'phone';
  if (ac && !(split && (ac==='address'||ac==='phone'||ac==='postal_code'||split.endsWith('kana')))) return ac;
  if (split?.endsWith('_kana')) return split;
  if (/(first|given|last|family)name$/.test(id) && (label==='given_name'||label==='family_name'))
    return /(?:last|family)name$/.test(id)?'family_name':'given_name';
  if (label==='given_name' || label==='family_name') return label;
  if (label==='full_name') return label;
  if (label==='email' || (label==='company' && !/street/i.test(f.name))) return label;
  if (name==='address' && label==='company') return name;
  if (!label && name==='full_name' && suggestionEvidence(f))return;
  if (name==='full_name' || name==='city') return name;
  if (split) return split;
  if (f.inputType==='email') return 'email';
  if (name==='prefecture' && label==='city') return name;
  if (label==='address' && name) return name;
  if (!label && !name && /^(?:county|countyname)$/.test(compact(f.label))) return 'prefecture';
  return label || name || guess(f.placeholder) || (f.inputType==='tel'?'phone':undefined);
}

export const publicKeys = new Set([...standard.values(),...parts.values(),...rules.map(([key])=>key)]);
// Short labels like 號 and 之 are meaningful only within an address sequence.
function addressSegments(fields:FormField[]){
  const result=new Map<number,string>();
  const names=new Map(Object.entries({'段':'section','巷':'lane','弄':'alley','號':'number','樓':'floor','樓層':'floor','大樓名稱':'building','室':'room','室號':'room','丁目':'chome','番地':'ban','号':'go'}));
  fields.forEach((field,i)=>{
    if(!eligible(field) || !/^(路街名或鄉里名稱|路街名|路名|街道名稱|町名)$/.test(compact(field.label)))return;
    result.set(i,'street');
    for(let j=i+1;j<fields.length && j<=i+9;j++){
      const next=fields[j];
      if(next.group!==field.group || next.section!==field.section || next.context!==field.context || !eligible(next))break;
      const label=compact(next.label);
      const prev=result.get(j-1);
      const key=label==='之'?(prev==='floor'?'subfloor':prev==='number'?'subnumber':undefined):names.get(label);
      if(!key)break;
      result.set(j,key);
    }
  });
  return result;
}

export function localPlan(snapshot:PageSnapshot, schema:ProfileSchema):DecisionPlan {
  // Individual address fragments must not match generic names like "number" outside address groups.
  const scoped=/^(gender|nickname|street|section|lane|alley|number|subnumber|floor|subfloor|room|chome|ban|go|forwarder_id|relationship|nationality)$/;
  const custom=schema.fields.filter(s=>safeProfileField(s) && !publicKeys.has(s.key) && !scoped.test(s.key));
  const roles=snapshot.fields.map(role);
  const addressParts=addressSegments(snapshot.fields);
  const segments=groupedSegments(snapshot.fields,roles);
  return {providerId:'local',fields:snapshot.fields.map((f,index)=>{
    const part=addressParts.get(index);
    if(part && eligible(f))return {fieldId:f.id,profileKey:part};
    const segment=segments.get(index);
    if(segment && eligible(f)) return {fieldId:f.id,profileKey:segment.key,segmentWidths:segment.widths,segmentExact:segment.exact,segmentGroup:segment.anchorId};
    let key=roles[index];
    const previous=snapshot.fields[index-1],next=snapshot.fields[index+1];
    if (key==='full_name' && compact(f.label)==='name' && next && f.group===next.group && f.section===next.section &&
        roles[index+1]==='family_name') key='given_name';
    if (key==='address' && previous && previous.group===f.group && previous.section===f.section && roles[index-1]==='address' &&
        /^(?:地址|улица)$/.test(compact(f.label))) key='building';
    if (key==='address' && /(?:address|addr)[345]$/.test(compact(f.name))) key=undefined;
    if (key==='phone' && f.maxLength===7 && previous && f.group===previous.group && f.section===previous.section &&
        roles[index-1]==='phone_area') key=undefined;
    if (key==='phone' && (f.maxLength??0)>0 && (f.maxLength??0)<5) key=undefined;
    if (!key && eligible(f)) {
      const matches=custom.filter(s=>[s.label,s.key].some(x=>compact(x).length>1 &&
        [f.name,f.label].some(y=>compact(y)===compact(x))));
      if(matches.length===1) key=matches[0].key;
    }
    return {fieldId:f.id,profileKey:key??null};
  })};
}
