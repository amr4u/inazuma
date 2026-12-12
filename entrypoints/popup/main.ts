import { rpc } from '../../src/app/rpc';
import type { ProfileSummary, Preview, FillReport } from '../../src/common/types';

interface Status { exists:boolean; unlocked:boolean; profiles:ProfileSummary[]; activeProfileId:string|null; providerConfigured:boolean }
const element = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const message = (text: string, error=false) => { element('message').textContent=text; element('message').className=`status ${error?'error':''}`; };
const busy = (value:boolean) => { (element<HTMLButtonElement>('fill')).disabled=value; (element<HTMLButtonElement>('unlock')).disabled=value; };

async function load(): Promise<void> {
  resetReview();
  const state = await rpc<Status>({type:'status'});
  element('uninitialized').hidden = state.exists;
  element('locked').hidden = !state.exists || state.unlocked;
  element('ready').hidden = !state.unlocked;
  if (!state.unlocked) return;
  const select = element<HTMLSelectElement>('profiles');
  select.replaceChildren(...state.profiles.map(p => {
    const option = document.createElement('option'); option.value=p.id; option.textContent=`${p.name}（${p.fieldCount} 欄位）`; return option;
  }));
  if (state.activeProfileId) select.value=state.activeProfileId;
  element('cloud-label').hidden=!state.providerConfigured;
  element<HTMLInputElement>('cloud').checked=false;
  message(
    !state.profiles.length ? '請先建立 Profile。' : '可以開始填寫表單。');
}

async function callAndRefresh(work:()=>Promise<unknown>):Promise<void> {
  try { message('處理中…'); await work(); await load(); }
  catch(e) { message(e instanceof Error ? e.message : '發生錯誤',true); }
}

element('setup').addEventListener('click',()=>void browser.runtime.openOptionsPage());
element('open-options').addEventListener('click',()=>void browser.runtime.openOptionsPage());
element('unlock').addEventListener('click',()=>void callAndRefresh(async()=> {
  await rpc({type:'unlock',password:element<HTMLInputElement>('unlock-password').value});
  element<HTMLInputElement>('unlock-password').value='';
}));
element('lock').addEventListener('click',()=>void callAndRefresh(()=>rpc({type:'lock'})));
element<HTMLSelectElement>('profiles').addEventListener('change',ev=>void callAndRefresh(() =>
  rpc({type:'selectProfile',id:(ev.target as HTMLSelectElement).value})));
let token='';
let expiry:number|undefined;
function resetReview(){
  clearTimeout(expiry);
  element('rows').replaceChildren();
  element('review').hidden=true;
  token='';
}
for(const id of ['overwrite','cloud','profiles','lock']) element(id).addEventListener(id==='lock'?'click':'change',resetReview);
element('cancel').addEventListener('click',()=>{ resetReview();message('已取消'); });
element('fill').addEventListener('click',async()=>{
  resetReview();
  busy(true);
  try {
    message('正在分析欄位…');
    const result=await rpc<Preview>({type:'preview',overwrite:element<HTMLInputElement>('overwrite').checked,
      cloud:element<HTMLInputElement>('cloud').checked});
    token=result.token;
    element('origin').textContent=result.origin;
    for(const row of result.rows) {
      const label=document.createElement('label');
      label.className='inline';
      const check=document.createElement('input');
      check.type='checkbox';
      check.value=row.fieldId;
      check.checked=!row.occupied && !row.assisted;
      const text=document.createElement('span');
      text.textContent=(row.assisted?'AI 建議 · ':'')+(row.occupied?'覆蓋原值 · ':'')+row.label+' → '+row.value;
      label.append(check,text);
      element('rows').append(label);
    }
    element('review').hidden=!result.rows.length;
    message('可配對 '+result.rows.length+' / '+result.analyzed+' 欄。請核對網站和內容。');
    expiry=window.setTimeout(()=>{resetReview();message('預覽已過期，請重新分析');},120000);
  } catch(e) { message(e instanceof Error ? e.message:'分析失敗',true); }
  finally {busy(false);}
});
async function perform(undo:boolean) {
  const ids=Array.from(element('rows').querySelectorAll<HTMLInputElement>('input:checked'),node=>node.value);
  if(!undo && !ids.length) return message('請勾選要填的欄位',true);
  const current=token;
  resetReview();
  busy(true);
  try {
    message('正在核對結果…');
    const report=await rpc<FillReport>(undo?{type:'undo'}:{type:'apply',token:current,ids});
    message((undo?'已復原 ':'已填寫 ')+report.applied+' 欄，略過 '+report.skipped+' 欄。'+report.details.slice(0,2).join('、'));
  } catch(e) { message(e instanceof Error ? e.message:'操作失敗',true); }
  finally {busy(false);}
}
element('apply').addEventListener('click',()=>void perform(false));
element('undo').addEventListener('click',()=>void perform(true));
void load().catch(e=>message(String(e),true));
