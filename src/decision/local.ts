import type {FormField, ProfileSchema, PageSnapshot, DecisionPlan} from '../common/types';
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
  ['given_name', /firstname|givenname|forename|fname|^first$|^名$|^下の名前$|vorname|prenom|nombre$/],
  ['family_name', /lastname|familyname|surname|lname|^last$|^姓(?:氏)?$|^苗字$|nachname|apellido|^nom$/],
  ['middle_name', /middlename|^mname$/],
  ['company', /businessname|企業名|法人名|firma|^business$/],
  ['full_name', /fullname|yourname|contactname|^name$|姓名|氏名|お名前|^名前$|フルネーム/],
  ['country', /country|國家|国家|^国$|^pays$/],
  ['prefecture', /state|province|region|prefecture|^pref$|都道府県|縣市|県名|^省$/],
  ['city', /city|town|locality|市区町村|市町村|城市|^ort$|^ville$|ciudad/],
  ['building', /address(?:line)?0?2|addr(?:ess)?0?2|line2$|street2|apartment|suite|^apt|建物|部屋番号|マンション|住所2/],
  ['address', /street|address|addr1|^addr$|住所|地址|町名|番地|strasse|adresse|direccion/],
];
const compact = (s:string) => s.normalize('NFKC').toLowerCase().normalize('NFD').replace(/([a-z])[\u0300-\u036f]+/g,'$1').normalize('NFC').replace(/必須|任意|確認用|[\s\p{P}\p{S}]/gu,'');
const sensitive = /password|passwd|passcode|passphrase|パスワード|暗証|密碼|密码|card|payment|ccfull|^ccfield|ccnum|持卡|卡號|信用卡|有效期|expiration|expiry|^exp(field)?$|(?:tel|hp|wp)ext$|^alternateemail$|cvc|cvv|ccname|securitycode|クレジット|カード|onetime|otp|認証|驗證碼|验证码|captcha|bankaccount|iban|passport|socialsecurity|^ssn|socialsecuritynumber|taxid|routingnumber|^ext$|^other(?:first|last)name|^emailopt|^verifycode|expedicion|expiracion|^verify(?!email)|verification|securityquestion|secret|token|newsletter|subscribe|optin|marketing|メルマガ|メールマガジン|consent|同意|recipient|giftmessage|giftcard|fax|username|personaldocument|documento|passport|birth|身分證|身份证|securityanswer|^answer$|coupon|promo|search|phone(?:number)?[0-9]*ext|extension|^pin$|^pwd$/;

export function safeProfileField(f:ProfileSchema['fields'][number]):boolean {
  return f.type!=='secret' && !sensitive.test(compact(f.key)) && !sensitive.test(compact(f.label));
}
export function eligible(f:FormField):boolean {
  if (!['text','email','tel','textarea','select','number','url','date'].includes(f.inputType)) return false;
  if (/(?:^|\s)(?:cc-|one-time-code|current-password|new-password|username)/i.test(f.autocomplete)) return false;
  // A family name on the primary profile is distinct from a repeated relative's details.
  if([f.name,f.elementId??'',f.context,f.label].some(s=>{
    const id=compact(s);
    return /family(?:name|kana|sex|birth)\d+|family(?:tel|phone|mobile|email|address)|family\d+(?:name|kana|tel|phone|email|address)|(?:dependent|relative|child)(?:\d+)?(?:name|kana|tel|phone|email|address)/.test(id);
  })) return false;
  if([f.label,f.context,f.name,f.elementId??''].some(s=>
    /家族情報|ご家族|家屬|扶養家族|お子様|familymember|dependent(?:name|first|last)|マイ店舗|希望店舗|店舗検索|(?:store|shop|branch)(?:pref|region|state|city|location|address|zip|postal)/.test(compact(s)))) return false;
  const emailHint=/e-?mail/i.test(f.label) || f.inputType==='email';
  // Billing contact and shipping address inputs may share a payment wrapper.
  // Keep direct card/credential signals blocked on the target itself.
  const identifier=f.elementId??'';
  const address=/^(?:address|city|building|country|prefecture|postal_code|email|phone)$/.test(
    rules.find(([,re])=>re.test(compact(f.name)))?.[0]??'');
  const scoped=address ? identifier.replace(/payment[-_]/ig,'') : identifier;
  return ![f.label,f.name,scoped,f.placeholder,f.context].some(s=>{
    const term=compact(s);
    return sensitive.test(emailHint?term.replace(/username/g,''):term);
  });
}

export function role(f:FormField):string|undefined {
  if (!eligible(f)) return;
  const ac=f.autocomplete.toLowerCase().split(/\s+/).map(x=>standard.get(x)).find(Boolean);
  if (f.kind==='select' && /state|prefecture|province/i.test(f.name)) return 'prefecture';
  if (f.kind==='select' && /countr(?:y|ies)/i.test(f.name)) return 'country';
  const caption=compact(f.label);
  if(caption==='middleinitial') return 'middle_name';
  if(f.kind==='select' && /^(?:county|countyname)$/.test(caption)){
    // A county selector may actually contain a list of states. Require evidence from the options.
    const labels=new Set(f.options?.flatMap(o=>[compact(o.label),compact(o.value)]));
    return ['california','texas','newyork'].every(k=>labels.has(k)) ? 'prefecture' : undefined;
  }
  if(/^(?:セイ|せい)$/.test(caption)) return 'family_name_kana';
  if(/^(?:メイ|めい)$/.test(caption)) return 'given_name_kana';
  // A numbered Japanese address can start with a municipality and reserve line 3 for the building.
  if(/^住所[12]?(?:それ以降|町名番地|町名以降|丁目番地)/.test(caption)) return 'address';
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
    return rules.find(([,pattern])=>pattern.test(normalized))?.[0];
  }
  const label=guess(f.label), name=guess(f.name)||guess(f.elementId??'');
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
  if (name==='full_name' || name==='city') return name;
  if (split) return split;
  if (f.inputType==='email') return 'email';
  if (name==='prefecture' && label==='city') return name;
  if (label==='address' && name) return name;
  if (!label && !name && /^(?:county|countyname)$/.test(compact(f.label))) return 'prefecture';
  return label || name || guess(f.placeholder) || (f.inputType==='tel'?'phone':undefined);
}

export const publicKeys = new Set([...standard.values(),...parts.values(),...rules.map(([key])=>key)]);
export function localPlan(snapshot:PageSnapshot, schema:ProfileSchema):DecisionPlan {
  const custom=schema.fields.filter(s=>safeProfileField(s) && !publicKeys.has(s.key));
  const roles=snapshot.fields.map(role);
  const segments=groupedSegments(snapshot.fields,roles);
  return {providerId:'local',fields:snapshot.fields.map((f,index)=>{
    const segment=segments.get(index);
    if(segment && eligible(f)) return {fieldId:f.id,profileKey:segment.key,segmentWidths:segment.widths};
    let key=roles[index];
    const previous=snapshot.fields[index-1],next=snapshot.fields[index+1];
    if (key==='full_name' && compact(f.label)==='name' && next && f.group===next.group &&
        roles[index+1]==='family_name') key='given_name';
    if (key==='address' && previous && previous.group===f.group && roles[index-1]==='address' &&
        /^(?:地址|улица)$/.test(compact(f.label))) key='building';
    if (key==='address' && /(?:address|addr)[345]$/.test(compact(f.name))) key=undefined;
    if (key==='phone' && f.maxLength===7 && previous && f.group===previous.group &&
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
