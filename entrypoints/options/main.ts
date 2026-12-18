import {groups,sources} from '../../src/profile/sources';
import {templates,missingFields} from '../../src/profile/templates';
import { rpc } from '../../src/app/rpc';
import type { Profile, ProfileField, ProfileFieldType, ProfileSummary } from '../../src/common/types';

const el = <T extends HTMLElement>(id:string):T => document.getElementById(id) as T;
const notice = (text:string,error=false):void => {el('message').textContent=text;el('message').className=`status ${error?'error':''}`;};
let draft:Profile;
const picker=el<HTMLSelectElement>('template');
for(const t of templates) picker.add(new Option(t.name,t.id));
const category=el<HTMLSelectElement>('category');
for(const g of groups)category.add(new Option(sources[g].label,g));
category.add(new Option('其他與自訂','other'));
function emptyProfile():Profile {
  return {id:crypto.randomUUID(),name:picker.selectedOptions[0].text,fields:missingFields(picker.value)};
}
draft=emptyProfile();
function readFields():ProfileField[] {
  return Array.from(el('field-list').querySelectorAll<HTMLElement>('.field-row')).map(row=>({
    ...(row.querySelector<HTMLInputElement>('[data-field="disabled"]')!.checked?{disabled:true}:{}),
    key:row.querySelector<HTMLInputElement>('[data-field="key"]')!.value.trim(),
    label:row.querySelector<HTMLInputElement>('[data-field="label"]')!.value.trim(),
    description:row.querySelector<HTMLInputElement>('[data-field="description"]')!.value.trim(),
    type:row.querySelector<HTMLSelectElement>('[data-field="type"]')!.value as ProfileFieldType,
    value:row.querySelector<HTMLInputElement>('[data-field="value"]')!.value,
  })).filter(f => f.key || f.label || f.value);
}
function addField(field:ProfileField):void {
  const row = document.createElement('div'); row.className='field-row';
  const advanced=document.createElement('details');
  const summary=document.createElement('summary');
  summary.textContent='進階欄位設定';
  advanced.append(summary);
  advanced.open=!field.key;
  const grid = document.createElement('div'); grid.className='field-grid';
  const textInput = (key:keyof ProfileField, title:string, text:string, type='text'):void => {
    const label = document.createElement('label'); label.textContent=title;
    const input=document.createElement('input'); input.type=type; input.dataset.field=key;input.value=text;
    label.append(input);grid.append(label);
  };
  textInput('key','資料鍵（英文 ID）',field.key);
  textInput('label','欄位名稱',field.label);
  textInput('description','語意說明',field.description||'');
  const kindLabel=document.createElement('label');kindLabel.textContent='資料型別';
  const kind=document.createElement('select');kind.dataset.field='type';
  for(const t of ['text','secret','boolean','date'] as ProfileFieldType[]){
    const opt=document.createElement('option');opt.value=t;opt.textContent=t;kind.append(opt);
  }
  kind.value=field.type;kindLabel.append(kind);grid.append(kindLabel);
  const pauseLabel=document.createElement('label');
  const pause=document.createElement('input');
  pause.type='checkbox';pause.dataset.field='disabled';pause.checked=!!field.disabled;
  pauseLabel.append(pause,' 暫停此資料鍵，保留已儲存的值');
  advanced.append(grid,pauseLabel);
  row.hidden=pause.checked&&!el<HTMLInputElement>('show-paused').checked;
  pause.addEventListener('change',()=>{
    if(pause.checked)el<HTMLInputElement>('show-paused').checked=true;
    refreshFields();
  });
  const valueLabel=document.createElement('label');valueLabel.textContent=field.label||'實際資料值';
  const valueInput=document.createElement('input');valueInput.dataset.field='value';valueInput.value=field.value;
  valueInput.placeholder=field.description||'選填';
  valueInput.autocomplete='off';
  valueInput.type=field.type==='secret'?'password':'text';
  if(field.key==='birth_date' && field.type==='date'){
    valueInput.type='date';
    if(valueInput.value!==field.value){valueInput.type='text';valueInput.value=field.value;}
  }
  kind.addEventListener('change',()=>{valueInput.type=kind.value==='secret'?'password':'text';});
  valueLabel.append(valueInput);
  const info=document.createElement('div');
  info.className='small field-info';
  row.append(valueLabel,info);
  grid.querySelector('[data-field="key"]')!.addEventListener('change',refreshFields);
  const buttonRow=document.createElement('div');buttonRow.className='button-row';
  const remove=document.createElement('button');remove.type='button';remove.textContent='移除此欄位';
  remove.addEventListener('click',()=>{row.remove();refreshFields();});buttonRow.append(remove);advanced.append(buttonRow);row.append(advanced);
  el('field-list').append(row);
}
function refreshFields(){
  let shown=0,paused=0;
  const show=el<HTMLInputElement>('show-paused').checked;
  for(const row of Array.from(el('field-list').querySelectorAll<HTMLElement>('.field-row'))){
    const key=row.querySelector<HTMLInputElement>('[data-field="key"]')!.value.trim();
    const group=groups.find(g=>sources[g].keys.split(' ').includes(key))??'other';
    const off=!!row.querySelector('[data-field="disabled"]:checked');
    const source=group==='other'?undefined:el<HTMLSelectElement>('source-'+group);
    row.querySelector<HTMLElement>('.field-info')!.textContent=off?'已暫停':source?.value?
      '填寫時取自「'+source.selectedOptions[0].text+'」，上方僅保留本地原值。':'';
    row.hidden=(!show && off)||!!(key && category.value && category.value!==group);
    if(!row.hidden)shown++;
    if(off)paused++;
  }
  el('field-count').textContent='顯示 '+shown+' 欄 · 共暫停 '+paused+' 欄';
}
el('show-paused').addEventListener('change',refreshFields);
category.addEventListener('change',refreshFields);
let profiles:ProfileSummary[]=[];
function draw(profile:Profile):void {
  el('sources').replaceChildren();
  for(const group of groups){
    const label=document.createElement('label');
    label.textContent=sources[group].label;
    const select=document.createElement('select');
    select.id='source-'+group;
    select.add(new Option('使用本地欄位',''));
    for(const p of profiles)if(p.id!==profile.id)select.add(new Option(p.name,p.id));
    select.value=profile.sources?.[group]||'';
    select.addEventListener('change',refreshFields);
    label.append(select);
    el('sources').append(label);
  }
  draft=structuredClone(profile);
  el<HTMLInputElement>('profile-name').value=draft.name;
  el('field-list').replaceChildren();
  category.value='';
  el<HTMLInputElement>('show-paused').checked=false;
  draft.fields.forEach(addField);
  refreshFields();
}
async function chooseProfile(id:string):Promise<void>{
  const profile=await rpc<Profile>({type:'getProfile',id});draw(profile);
}
async function loadProfiles(selected?:string):Promise<void>{
  const result=await rpc<{profiles:ProfileSummary[];activeProfileId:string|null}>({type:'listProfiles'});
  profiles=result.profiles;
  const picker=el<HTMLSelectElement>('profile-picker');
  picker.replaceChildren(...result.profiles.map(p=>{
    const opt=document.createElement('option');opt.value=p.id;opt.textContent=p.name;return opt;
  }));
  const id=selected && result.profiles.some(p=>p.id===selected) ? selected : result.activeProfileId;
  if(id) {picker.value=id;await chooseProfile(id);} else draw(emptyProfile());
}
async function load():Promise<void>{
  const state=await rpc<{exists:boolean;unlocked:boolean}>({type:'status'});
  el('create-vault').hidden=state.exists;
  el('unlock-vault').hidden=!state.exists||state.unlocked;
  el('settings').hidden=!state.unlocked;
  if(!state.unlocked) {
    profiles=[];draw(emptyProfile());
    el('profile-picker').replaceChildren();
    el<HTMLInputElement>('account-id').value='';
    el<HTMLInputElement>('api-token').value='';
    return;
  }
  const provider=await rpc<{accountId:string;hasToken:boolean;usage:{month:string;tokens:number;requests:number;unknown:number;limit:number}}>({type:'getProvider'});
  showUsage(provider.usage);
  el<HTMLInputElement>('account-id').value=provider.accountId;
  el<HTMLInputElement>('api-token').value='';
  el('provider-status').textContent=provider.hasToken?'已設定 Token':'尚未設定 Token';
  await loadProfiles();
}
async function act(task:()=>Promise<void|string>):Promise<void>{
  try{notice('處理中…');const completion=await task();notice(completion??'已完成');}
  catch(error){notice(error instanceof Error?error.message:'發生錯誤',true);}
}

el('export-vault').addEventListener('click',()=>void act(async()=>{
  const envelope=await rpc<unknown>({type:'exportVault'});
  const blob=new Blob([JSON.stringify(envelope,null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob);
  const link=document.createElement('a');link.href=url;link.download='decision-formfill-encrypted-backup.json';
  document.body.append(link);link.click();link.remove();
  // Revoke on the next task so the download can begin.
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}));
el('import-vault').addEventListener('click',()=>void act(async()=>{
  const file=el<HTMLInputElement>('import-file').files?.[0];
  const password=el<HTMLInputElement>('import-password').value;
  if(!file||!password)throw new Error('請選擇備份檔案並輸入備份密碼');
  const status=await rpc<{exists:boolean}>({type:'status'});
  if(status.exists&&!confirm('此操作將覆蓋現有的全部 Profile 和 API 設定，確定繼續？')){
    return '已取消匯入，原資料未變更';
  }
  const envelope:unknown=JSON.parse(await file.text());
  await rpc({type:'importVault',envelope,password});
  el<HTMLInputElement>('import-password').value='';
  await load();
}));
el('create').addEventListener('click',()=>void act(async()=>{
  const pw=el<HTMLInputElement>('new-password').value;
  if(pw!==el<HTMLInputElement>('confirm-password').value)throw new Error('兩次密碼不同');
  await rpc({type:'createVault',password:pw});
  el<HTMLInputElement>('new-password').value='';el<HTMLInputElement>('confirm-password').value='';
  await load();
}));
el('unlock').addEventListener('click',()=>void act(async()=>{
  await rpc({type:'unlock',password:el<HTMLInputElement>('password').value});
  el<HTMLInputElement>('password').value='';await load();
}));
el('lock').addEventListener('click',()=>void act(async()=>{await rpc({type:'lock'});await load();}));
function showUsage(u:{month:string;tokens:number;requests:number;unknown:number;limit:number}){
  el<HTMLInputElement>('limit').value=String(u.limit);
  el('ai-usage').textContent=u.month+' 累計 '+u.requests+' 次嘗試，已回報 '+u.tokens+' tokens，未確認 '+u.unknown+' 次';
}
el('save-limit').addEventListener('click',()=>void act(async()=>{
  await rpc({type:'saveLimit',limit:el<HTMLInputElement>('limit').valueAsNumber});
  showUsage((await rpc<{usage:Parameters<typeof showUsage>[0]}>({type:'getProvider'})).usage);
}));
el('save-provider').addEventListener('click',()=>void act(async()=>{
  await rpc({type:'saveProvider',accountId:el<HTMLInputElement>('account-id').value,
    token:el<HTMLInputElement>('api-token').value||undefined});
  el<HTMLInputElement>('api-token').value='';
  el('provider-status').textContent='已設定 Token';
}));
el<HTMLSelectElement>('profile-picker').addEventListener('change',e=>void act(async()=>{
  const id=(e.target as HTMLSelectElement).value;if(id)await chooseProfile(id);
}));
el('new-profile').addEventListener('click',()=>{el<HTMLSelectElement>('profile-picker').selectedIndex=-1;draw(emptyProfile());notice('新增 Profile，編輯後請按儲存。');});
el('extend-profile').addEventListener('click',()=>{
  const additions=missingFields(picker.value,readFields());
  category.value='';
  additions.forEach(addField);
  refreshFields();
  notice(additions.length?'已補上 '+additions.length+' 個欄位，請儲存。':'沒有需要補上的欄位。');
});
el('add-field').addEventListener('click',()=>{
  category.value='';
  addField({key:'',label:'',description:'',type:'text',value:''});
  refreshFields();
  el('field-list').querySelector<HTMLInputElement>('.field-row:last-child [data-field="key"]')?.focus();
});
el('save-profile').addEventListener('click',()=>void act(async()=>{
  draft.name=el<HTMLInputElement>('profile-name').value.trim();draft.fields=readFields();
  const links:NonNullable<Profile['sources']>={};
  for(const group of groups){
    const id=el<HTMLSelectElement>('source-'+group).value;
    if(id)links[group]=id;
  }
  if(profiles.some(p=>p.id===draft.id) && groups.some(g=>draft.sources?.[g]!==links[g]) &&
     !confirm('變更來源會清除相關網站配對。確定儲存？'))return '已取消儲存，原資料未變更';
  await rpc({type:'saveProfile',profile:{...draft,sources:links}});await loadProfiles(draft.id);
}));
el('delete-profile').addEventListener('click',()=>void act(async()=>{
  const current=await rpc<{profiles:ProfileSummary[]}>({type:'listProfiles'});
  if(!current.profiles.some(p=>p.id===draft.id))throw new Error('此 Profile 尚未儲存');
  if(!confirm(`確定刪除 ${draft.name}？`))return '已取消刪除，原資料未變更';
  await rpc({type:'removeProfile',id:draft.id});await loadProfiles();
}));
void load().catch(e=>notice(String(e),true));
