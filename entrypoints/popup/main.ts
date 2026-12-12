import { rpc } from '../../src/app/rpc';
import type { StepStatus, QuickSite, ProfileSummary, Preview, FillReport } from '../../src/common/types';

let quickSite:QuickSite|undefined;
interface Status { steps?:StepStatus; quickSite?:QuickSite; exists:boolean; unlocked:boolean; profiles:ProfileSummary[]; activeProfileId:string|null; providerConfigured:boolean }
const element = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const message = (text: string, error=false) => { element('message').textContent=text; element('message').className=`status ${error?'error':''}`; };
function busy(value:boolean){
  for(const id of ['fill','unlock','quick-fill','start-steps','undo','profiles','overwrite','cloud'])
    element<HTMLButtonElement|HTMLInputElement|HTMLSelectElement>(id).disabled=value;
}

let stepTimer:number|undefined;
let stepVersion=0;
function showSteps(state?:StepStatus|null){
  const version=++stepVersion;
  window.clearTimeout(stepTimer);
  element('quick-actions').hidden=!!state;
  element('step-controls').hidden=!state;
  const site=quickSite;
  if(!site || !state) return;
  const seconds=Math.max(0,Math.ceil((state.expires-Date.now())/1000));
  element('step-progress').textContent='剩餘 '+seconds+' 秒 · 已填 '+state.applied+' 欄 · 略過 '+state.skipped+' 欄';
  stepTimer=window.setTimeout(async()=>{
    try {
      const next=await rpc<StepStatus|null>({type:'stepStatus',site});
      if(version!==stepVersion) return;
      showSteps(next);
      if(!next) message('接續填寫已結束，請核對表單。');
    } catch {
      if(version===stepVersion) message('無法取得進度，請按停止或鎖定 Profile。',true);
    }
  },1000);
}
element('start-steps').addEventListener('click',async()=>{
  if(!quickSite || token) return;
  busy(true);
  try {
    const state=await rpc<StepStatus>({type:'startSteps',site:quickSite});
    showSteps(state);
    message('正在接續填寫。你可以關閉彈窗並自行切換表單步驟。');
  } catch(e){message(e instanceof Error?e.message:'無法啟動接續填寫',true);}
  finally {busy(false);}
});
element('stop-steps').addEventListener('click',async()=>{
  try {
    await rpc({type:'stopSteps'});
    showSteps();
    message('已停止接續填寫。');
  } catch { message('未能停止，請切換分頁或鎖定 Profile。',true); }
});

async function load(): Promise<void> {
  showSteps();
  quickSite=undefined;
  resetReview();
  const state = await rpc<Status>({type:'status'});
  element('uninitialized').hidden = state.exists;
  element('locked').hidden = !state.exists || state.unlocked;
  element('ready').hidden = !state.unlocked;
  if (!state.unlocked) return;
  quickSite=state.quickSite;
  showSteps(state.steps);
  element('quick-site').textContent=quickSite?.origin??'';
  element('quick').hidden=!quickSite;
  const select = element<HTMLSelectElement>('profiles');
  select.replaceChildren(...state.profiles.map(p => {
    const option = document.createElement('option'); option.value=p.id; option.textContent=`${p.name}（${p.fieldCount} 欄位）`; return option;
  }));
  if (state.activeProfileId) select.value=state.activeProfileId;
  element('cloud-label').hidden=!state.providerConfigured;
  element<HTMLInputElement>('cloud').checked=false;
  message(
    state.steps ? '正在接續填寫，請自行切換表單步驟。' : !state.profiles.length ? '請先建立 Profile。' : '可以開始填寫表單。');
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
  element('mappings').replaceChildren();
  element<HTMLDetailsElement>('corrections').open=false;
  element('forget-prompt').hidden=true;
  element('review').hidden=true;
  token='';
  element('quick').hidden=!quickSite;
}
for(const id of ['overwrite','cloud','profiles','lock']) element(id).addEventListener(id==='lock'?'click':'change',resetReview);
element('cancel').addEventListener('click',()=>{ resetReview();message('已取消'); });
element('fill').addEventListener('click',async()=>{
  showSteps();
  resetReview();
  busy(true);
  try {
    message('正在分析欄位…');
    const result=await rpc<Preview>({type:'preview',overwrite:element<HTMLInputElement>('overwrite').checked,
      cloud:element<HTMLInputElement>('cloud').checked});
    renderReview(result);
  } catch(e) { message(e instanceof Error ? e.message:'分析失敗',true); }
  finally {busy(false);}
});
function mappingEdits(){
  const selects=element('mappings').querySelectorAll<HTMLSelectElement>('select');
  return Array.from(selects).filter(node=>node.value).map(node=>({
    fieldId:node.name,key:node.value==='-'?null:node.value
  }));
}

function updateButtons(){
  const dirty=mappingEdits().length>0;
  element<HTMLButtonElement>('save-mappings').disabled=!dirty;
  element<HTMLButtonElement>('apply').disabled=dirty;
  element<HTMLButtonElement>('forget').disabled=dirty;
  if(dirty) element('forget-prompt').hidden=true;
}

function renderReview(result:Preview,unchecked=new Set<string>(),notice=''){
  resetReview();
  token=result.token;
  element('quick').hidden=true;
  element('origin').textContent=result.origin;
  for(const row of result.rows) {
    const label=document.createElement('label');
    label.className='inline';
    const check=document.createElement('input');
    check.type='checkbox';
    check.value=row.fieldId;
    check.checked=!row.occupied && !row.assisted && !unchecked.has(row.fieldId);
    const text=document.createElement('span');
    const source=row.remembered?'已記住 · ':row.assisted?'AI 建議 · ':'';
    text.textContent=source+(row.occupied?'覆蓋原值 · ':'')+row.label+' → '+row.value;
    label.append(check,text);
    element('rows').append(label);
  }
  const matched=new Set(result.rows.map(row=>row.fieldId));
  const names=new Map(result.choices.map(c=>[c.key,c.label]));
  const sorted=result.mappings.slice().sort((a,b)=>Number(matched.has(a.fieldId))-Number(matched.has(b.fieldId)));
  const local=new Set(result.rows.filter(r=>!r.remembered && !r.assisted && !r.occupied).map(r=>r.fieldId));
  let available=0;
  for(const field of sorted){
    const label=document.createElement('label');
    label.textContent=(matched.has(field.fieldId)?'':'未填 · ')+field.label;
    const select=document.createElement('select');
    select.name=field.fieldId;
    if(local.has(field.fieldId) && field.key && names.has(field.key)){
      select.dataset.local=field.key;
      available++;
    }
    const current=field.key ? names.get(field.key)||field.key : field.remembered?'略過':'尚未配對';
    select.add(new Option((field.remembered?'已記住 · ':'目前 · ')+current,''));
    select.add(new Option('在此網站略過這一欄','-'));
    for(const choice of result.choices) {
      if(!field.emailOnly || choice.key==='email') select.add(new Option(choice.label+' ('+choice.key+')',choice.key));
    }
    label.append(select);
    element('mappings').append(label);
  }
  element('copy-matches').hidden=!available;
  const canEdit=!!(result.mappings.length || result.siteCount);
  element('corrections').hidden=!canEdit;
  element('mapping-summary').textContent='校正欄位 · 此網站已記住 '+result.siteCount+' 項';
  element<HTMLDetailsElement>('corrections').open=!result.rows.length && canEdit;
  element('forget').hidden=!result.siteCount;
  element('save-mappings').hidden=!result.mappings.length;
  element('apply').hidden=!result.rows.length;
  element('review').hidden=!result.rows.length && !canEdit;
  updateButtons();
  message(notice+'可配對 '+result.rows.length+' / '+result.analyzed+' 欄。請核對網站和內容。');
  expiry=window.setTimeout(()=>{resetReview();message('預覽已過期，請重新分析');},120000);
}

async function changeMappings(forget:boolean){
  const current=token;
  const edits=mappingEdits();
  const unchecked=new Set(Array.from(element('rows').querySelectorAll<HTMLInputElement>('input:not(:checked)'),node=>node.value));
  busy(true);
  element('review').hidden=true;
  try {
    const result=await rpc<Preview>(forget?{type:'forgetSite',token:current}:{type:'saveMappings',token:current,edits});
    if(token!==current) return;
    quickSite=undefined; // Refresh the site shortcut on the next popup open.
    const unmatched=edits.filter(e=>e.key && !result.rows.some(row=>row.fieldId===e.fieldId)).length;
    const notice=forget?'已清除。':'已儲存 '+edits.length+' 項。'+(unmatched?'有 '+unmatched+' 欄無法產生符合格式的值。':'');
    renderReview(result,unchecked,notice);
  } catch(e) {
    if(token===current){ resetReview(); message(e instanceof Error ? e.message:'儲存失敗',true); }
  } finally {busy(false);}
}
element('copy-matches').addEventListener('click',()=>{
  const ids=new Set(Array.from(element('rows').querySelectorAll<HTMLInputElement>('input:checked'),n=>n.value));
  let count=0;
  element('mappings').querySelectorAll<HTMLSelectElement>('select[data-local]').forEach(node=>{
    if(!node.value && ids.has(node.name)){
      node.value=node.dataset.local!;
      count++;
    }
  });
  updateButtons();
  message(count?'帶入 '+count+' 項。確認後請按「記住配對並更新預覽」。':'沒有可帶入的新配對。');
});
element('mappings').addEventListener('change',updateButtons);
element('save-mappings').addEventListener('click',()=>void changeMappings(false));
element('forget').addEventListener('click',()=>{element('forget-prompt').hidden=false;});
element('keep').addEventListener('click',()=>{element('forget-prompt').hidden=true;});
element('confirm-forget').addEventListener('click',()=>void changeMappings(true));

async function perform(undo:boolean,site?:QuickSite) {
  const ids=Array.from(element('rows').querySelectorAll<HTMLInputElement>('input:checked'),node=>node.value);
  if(!undo && !site && !ids.length) return message('請勾選要填的欄位',true);
  const current=token;
  showSteps();
  resetReview();
  busy(true);
  try {
    message('正在核對結果…');
    const report=await rpc<FillReport>(site?{type:'fillRemembered',site}:undo?{type:'undo'}:{type:'apply',token:current,ids});
    message((undo?'已復原 ':'已填寫 ')+report.applied+' 欄，略過 '+report.skipped+' 欄。'+report.details.slice(0,2).join('、'));
  } catch(e) { message(e instanceof Error ? e.message:'操作失敗',true); }
  finally {busy(false);}
}
element('quick-fill').addEventListener('click',()=>{
  if(quickSite && !token) void perform(false,quickSite);
});
element('apply').addEventListener('click',()=>void perform(false));
element('undo').addEventListener('click',()=>void perform(true));
void load().catch(e=>message(String(e),true));
