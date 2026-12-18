import type {Profile,VaultDocument} from '../common/types';

export const sources={
  person:{label:'人物',keys:'family_name given_name middle_name gender nickname full_name family_name_kana given_name_kana name_kana latin_given latin_family birth_date nationality'},
  contact:{label:'聯絡方式',keys:'email phone phone_country phone_area phone_prefix phone_suffix extension'},
  address:{label:'地址',keys:'country postal_code postal_prefix postal_suffix prefecture state_code city address building street section lane alley number subnumber floor subfloor room chome ban go'},
  company:{label:'公司',keys:'company department job_title'}
};
export type SourceKey=keyof typeof sources;
export const groups=Object.keys(sources) as SourceKey[];

// Follow links per group only. A linked group replaces the entire local group,
// including empty values. Never blend identities or copy a secret into a view.
export function effectiveProfile(doc:VaultDocument,id:string):Profile{
  const byId=new Map(doc.profiles.map(p=>[p.id,p]));
  const root=byId.get(id);
  if(!root)throw new Error('找不到 Profile');
  const blocked=new Set(root.fields.filter(f=>f.disabled).map(f=>f.key));
  let fields=root.fields;
  for(const group of groups){
    if(!root.sources?.[group])continue;
    const seen=new Set<string>();
    const disabled=new Set<string>();
    let p=root;
    while(p.sources?.[group]){
      if(seen.has(p.id))throw new Error('共用欄位不能循環引用');
      seen.add(p.id);
      for(const f of p.fields)if(f.disabled)disabled.add(f.key);
      const source=byId.get(p.sources[group]!);
      if(!source)throw new Error('共用來源不存在');
      p=source;
    }
    const keys=new Set(sources[group].keys.split(' '));
    for(const key of keys)if(disabled.has(key)||p.fields.some(f=>f.key===key&&f.disabled))blocked.add(key);
    fields=fields.filter(f=>!keys.has(f.key)).concat(p.fields.filter(f=>keys.has(f.key)&&!disabled.has(f.key)&&f.type!=='secret'));
  }
  return {...root,fields:fields.filter(f=>!f.disabled),...(blocked.size?{blockedKeys:[...blocked]}:{})};
}
