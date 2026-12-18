import type {FormField} from '../common/types';

const token=(text:string)=>text.normalize('NFKC').toLowerCase().replace(/必須|required|[\s*:・()_-]/g,'');
const account=/^(username|account|accountname|loginid|userid)$/;
const personal=/^(氏名|お名前|姓名|name|真實姓名|真实姓名|fullname|legalname)$/;
const login=/ログイン|サインイン|登入|登录|アカウント|帳號|账号|ユーザー|昵称|暱稱|ニックネーム|login|signin|nickname|userid|screenname|handle|password|card|payment|otp|認証|驗證|家族|家屬|recipient|收件|緊急/;
export function accountIdentifier(f:FormField){
  return [f.name,f.elementId||''].some(x=>account.test(token(x)));
}
export function conflictingName(f:FormField){
  return accountIdentifier(f) && !/username|account|login/i.test(f.placeholder) && f.inputType==='text' && personal.test(token(f.label)) &&
    /^(on|off|name)?$/.test(f.autocomplete.trim().toLowerCase()) &&
    ![f.placeholder,f.context,f.name,f.elementId||''].some(x=>login.test(token(x)));
}

// Only category names leave this module. No field values or raw form text.
export type Neighbour='email'|'password'|'address'|'phone'|'birthday'|'name'|'target'|'login'|'message'|'other';
export function neighbour(type:string,ac:string,name:string,label:string):Neighbour{
  const t=token(label),id=token(name);
  if(/\b(username|current-password|one-time-code|cc-\S+)\b/i.test(ac))return 'login';
  if(type==='textarea' && /^(message|yourmessage|お問い合わせ内容|留言|訊息)$/.test(t))return 'message';
  if(type==='password')return 'password';
  if(/login|signin|ログイン|登入/.test(t))return 'login';
  if(type==='email'||/email|メール|電子郵件/.test(t))return 'email';
  if(account.test(id)||personal.test(t)||/^(姓|名|firstname|lastname|givenname|familyname)$/.test(t)||
    /^(name|fullname|firstname|lastname|familyname|givenname)$/.test(id)||/\b(name|given-name|family-name)\b/.test(ac))return 'name';
  if(/住所|地址|address|street/.test(t))return 'address';
  if(type==='tel'||/電話|手機|phone|mobile/.test(t))return 'phone';
  if(/生年月日|生日|出生日期|birthday|dateofbirth/.test(t))return 'birthday';
  return 'other';
}
export function consistentRegistration(sequence:Neighbour[]){
  const types=new Set(sequence);
  const count=sequence.filter(t=>t==='password').length;
  return !types.has('login') && !types.has('name') && types.has('email') &&
    sequence.filter(t=>t==='target').length===1 && (count===0 || count===2) &&
    ((count===0 && types.has('message')) ||
      ['address','phone','birthday'].filter(t=>types.has(t as Neighbour)).length>=2);
}
export function reviewedName(f:FormField){
  return !!f.registration && conflictingName(f) && consistentRegistration(f.registration) &&
    (token(f.label)!=='name'||(f.registration.includes('message')&&!f.registration.includes('password')));
}
