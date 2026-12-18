import type {ProfileField} from '../common/types';

const definitions={
  family_name:['姓','林'],given_name:['名','小測'],middle_name:['中間名','Taylor'],
  family_name_kana:['姓（フリガナ）','ヤマダ'],given_name_kana:['名（フリガナ）','ハナコ'],
  latin_family:['英文姓','Lin'],latin_given:['英文名','Alex'],
  phone_country:['電話國碼','+81'],gender:['性別（選填）','不指定'],nickname:['暱稱','小測'],
  email:['電子郵件','alex@example.invalid'],phone:['電話','03-0000-0000'],
  birth_date:['出生日期','1995-03-08'],nationality:['國籍','日本'],relationship:['關係','家人'],
  postal_code:['郵遞區號','000-0000'],country:['國家','日本'],
  prefecture:['縣市／都道府縣／州','東京都'],city:['鄉鎮市區／市區町村','試験市'],
  address:['街道地址','架空町1-2-3'],building:['建物名稱與房號','架空館 501'],
  street:['路街或町名','測試路'],section:['段','1'],lane:['巷','12'],alley:['弄','3'],
  number:['門牌號碼','8'],subnumber:['號之','2'],floor:['樓','5'],subfloor:['樓之','1'],room:['室','6'],
  chome:['丁目','3'],ban:['番地','12'],go:['号','5'],state_code:['州代碼','CA'],
  company:['公司名稱','示例公司'],department:['部門','設計部'],job_title:['職稱','設計師'],
  extension:['分機','123'],forwarder_id:['轉運會員代碼','TEST001'],
};
type Key=keyof typeof definitions;
const contact:Key[]=['family_name','given_name','email','phone','phone_country'];
const home:Key[]=['country','postal_code','prefecture','city','address','building'];
const kana:Key[]=['family_name_kana','given_name_kana'];
const latin:Key[]=['latin_family','latin_given'];
interface Template { id:string; name:string; keys:Key[] }
export const templates:Template[]=[
  {id:'personal',name:'個人基本資料',keys:[...contact,...kana,'nickname','gender','birth_date',...home,'company']},
  {id:'jp',name:'日本生活',keys:[...contact,...kana,...latin,'birth_date',...home,'street','chome','ban','go','room']},
  {id:'tw',name:'台灣生活',keys:[...contact,'birth_date',...home,'street','section','lane','alley','number','subnumber','floor','subfloor','room']},
  {id:'global',name:'國際通用',keys:[...contact,'middle_name','birth_date',...home,'state_code','street','number']},
  {id:'delivery',name:'收件人',keys:[...contact,...home,'company','forwarder_id']},
  {id:'work',name:'公司商務',keys:['company','department','job_title',...contact,'extension',...home]},
  {id:'travel',name:'旅遊住宿',keys:[...contact,...latin,'middle_name','birth_date','nationality',...home]},
  {id:'family',name:'家人及其他人',keys:['relationship',...contact,...kana,'birth_date',...home]},
  {id:'custom',name:'完全自訂',keys:[]},
];

// Append only. Never change the value, label, type or ordering of an existing field.
export function missingFields(id:string,existing:ProfileField[]=[]):ProfileField[]{
  const preset=templates.find(t=>t.id===id);
  if(!preset) throw new Error('找不到範本');
  const used=new Set(existing.map(f=>f.key));
  return preset.keys.filter(key=>!used.has(key)).map(key=>{
    const [label,example]=definitions[key];
    return {key,label,description:'例如 '+example,type:key==='birth_date'?'date':'text',value:''};
  });
}
