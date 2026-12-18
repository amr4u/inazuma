import type {PartySelection} from '../common/types';
import {conflictingRoles} from '../decision/local';
import {partyActions} from '../decision/party';
import {effectiveProfile} from '../profile/sources';
import { StepController } from './steps';
import {localPlan,nativeTypeConflict} from '../decision/local';
import { createMappings, fingerprintFields, mappingChoices, recalledKeys } from '../decision/site-mappings';
import type { QuickSite, MappingEdit, Preview, FillReport, PageSnapshot, Profile, RpcRequest, RpcResponse } from '../common/types';
import { BrowserProfileRepository } from '../profile/repository';
import { ProfileVault } from '../profile/vault';
import { ProfileService } from '../profile/service';
import {assist,usageOf} from '../decision/assist';
import {reviewedName} from '../decision/context';
import { resolveActions } from '../decision/resolve';

const vault = new ProfileVault(new BrowserProfileRepository());
const profiles = new ProfileService(vault);
const steps = new StepController(()=>vault.read());


interface Scan {
  parties?:PartySelection;
  tab:number;
  profileId:string;
  snapshot:PageSnapshot;
  hashes:Map<string,string>;
  overwrite:boolean;
}
let pending: (Scan & {preview:Preview;expires:number})|undefined;
let version=0;
function invalidate() {pending=undefined; version++;}
async function activeTab() {
  const [tab]=await browser.tabs.query({active:true,currentWindow:true});
  if(tab?.id===undefined) throw new Error('找不到目前分頁');
  return tab.id;
}

async function preview(overwrite:boolean,cloud:boolean,parties?:PartySelection):Promise<Preview> {
  invalidate();
  const start=version;
  const profile=profiles.getActiveProfile();
  const tab=await activeTab();
  const snapshot:PageSnapshot=await browser.tabs.sendMessage(tab,{type:'capture'});
  if (!snapshot?.fields?.length) throw new Error('目前頁面沒有可安全填寫的欄位');
  const url=new URL(snapshot.url);
  if(url.protocol!=='https:' && !['localhost','127.0.0.1','[::1]'].includes(url.hostname))
    throw new Error('僅允許 HTTPS 或本機測試頁面');
  const hashes=await fingerprintFields(snapshot);
  return review({tab,parties,profileId:profile.id,snapshot,hashes,overwrite},start,cloud);
}

async function review(scan:Scan,start:number,cloud:boolean):Promise<Preview> {
  const {snapshot,hashes,overwrite,profileId}=scan;
  const profile=profiles.getActiveProfile();
  if(start!==version || profile.id!==profileId) throw new Error('請重新分析');
  const origin=new URL(snapshot.url).origin;
  const rules=(vault.read().siteMappings??[]).filter(m=>m.origin===origin && m.profileId===profileId);
  // Dropping all hashes must not turn a saved skip into a local or AI guess.
  if(snapshot.truncated && rules.length)
    throw new Error('掃描未完成，無法核對已記住的配對及略過設定，請手動填寫。');
  const ambiguous=new Set<string>();
  const remembered=recalledKeys(snapshot,hashes,rules,profile,ambiguous);
  const schema=profiles.getSchema(profile.id);
  const plan=localPlan(snapshot,schema);
  for(const d of plan.fields) {
    if(remembered.has(d.fieldId)){
      d.profileKey=remembered.get(d.fieldId)??null;
      delete d.segmentWidths;
      delete d.segmentExact;
      delete d.segmentGroup;
    }
  }
  const ai=cloud?await assist(snapshot,schema,plan,remembered,vault,()=>start===version && vault.isUnlocked()):undefined;
  const reasons=new Map<string,string>();
  const {actions}=resolveActions(snapshot,plan,profile,overwrite,reasons);

  const secondary=new Map<string,string>();
  for(const party of ['recipient','family'] as const){
    const id=scan.parties?.[party];
    const other=id && id!==profile.id ? effectiveProfile(vault.read(),id) : undefined;
    const contacts=partyActions(snapshot,party,other,reasons);
    if(!other)continue;
    for(const action of contacts){
      actions.push(action);
      secondary.set(action.fieldId,other.name+' · 請逐欄確認');
    }
  }
  const labels=new Map(snapshot.fields.map(f=>[f.id,
    [f.context,f.label||f.name||f.placeholder||f.inputType].filter(Boolean).join(' · ')]));
  const rows=actions.map(action=>{
    const f=snapshot.fields.find(f=>f.id===action.fieldId)!;
    return {...action,label:labels.get(f.id)!,occupied:f.filled,manuallyCleared:f.manuallyCleared,
      confirmBirthday:plan.fields.some(d=>d.fieldId===f.id && d.profileKey==='birth_date'),
      reviewReason:secondary.get(f.id) || (reviewedName(f) && !remembered.has(f.id)?
        ['姓名與帳號標記衝突，請確認',ai?.notes.get(f.id)].filter(Boolean).join(' · '):
        conflictingRoles(f) && !remembered.has(f.id)?
          ['欄位用途標示不一致，請確認本機建議',ai?.notes.get(f.id)].filter(Boolean).join(' · '):undefined),
      assisted:ai?.agreed.has(f.id)??false,remembered:remembered.has(f.id)};
  });
  const matched=new Set(rows.map(r=>r.fieldId));
  const unfilled=snapshot.fields.filter(f=>!matched.has(f.id)).map(f=>({
    label:labels.get(f.id)!,
    reason:f.manuallyCleared?'已手動清空，保留空白':f.filled?'已有內容':
      f.repeatedContact?'重複的聯絡資料區塊，人物歸屬不明，請手動填寫':
      f.party==='unassigned'?'人物歸屬不明，請手動填寫':
      f.unrelatedPurpose?'用途不是本人聯絡資料，請手動填寫':
      nativeTypeConflict(f)?'輸入類型與欄位用途不符，請手動確認':
      f.captionConflict?'欄位標籤的用途不一致，請手動確認':
      ambiguous.has(f.id)?'多個欄位符合相同網站配對，請手動填寫':
      remembered.get(f.id)===null?'已記住略過或配對無可用資料':
      ai?.abstained.get(f.id)??reasons.get(f.id)??'無法安全配對'
  }));
  const mappings=snapshot.fields.flatMap((f,i)=>hashes.has(f.id) && (overwrite || !f.filled) ?
    [{fieldId:f.id,label:labels.get(f.id)!,remembered:remembered.has(f.id),
      key:plan.fields[i].profileKey,nameOnly:reviewedName(f),emailOnly:f.inputType==='email'}] : []);
  if(start!==version || !vault.isUnlocked()) throw new Error('已取消，請重新分析');
  const preview={truncated:snapshot.truncated,aiMessage:ai?.message,token:crypto.randomUUID(),origin,analyzed:snapshot.fields.length,rows,
    mappings,unfilled,choices:mappingChoices(profile),siteCount:rules.length};
  pending={...scan,preview,expires:Date.now()+120000};
  setTimeout(()=>{if(version===start) invalidate();},120000);
  return preview;
}

function checkPreview(token:string,tab:number) {
  const current=pending;
  if(!current || current.preview.token!==token || current.tab!==tab ||
    Date.now()>=current.expires || profiles.getActiveProfile().id!==current.profileId)
    throw new Error('預覽已失效，請重新分析');
  return current;
}

async function updateMappings(token:string,edits?:MappingEdit[]):Promise<Preview> {
  const tab=await activeTab();
  const current=checkPreview(token,tab);
  const {snapshot,hashes,overwrite,profileId,preview:{origin}}=current;
  const changes=edits ? createMappings(snapshot,hashes,profiles.getActiveProfile(),edits,overwrite) : [];
  const ids=edits ? edits.map(e=>e.fieldId) : [snapshot.fields[0].id];
  if(await browser.tabs.sendMessage(tab,{type:'checkTargets',ids})!==true)
    throw new Error('頁面已變更，請重新分析');
  checkPreview(token,await activeTab());
  invalidate();
  const start=version;
  await vault.update(doc=>{
    const replaced=new Set(changes.map(m=>m.fingerprint));
    const keep=(doc.siteMappings??[]).filter(m=>m.profileId!==profileId || m.origin!==origin ||
      (edits && !replaced.has(m.fingerprint)));
    doc.siteMappings=keep.concat(changes);
  });
  // Reuse capture IDs to keep the user's unchecked rows unchecked. Never call AI on edits.
  return review({tab,snapshot,hashes,overwrite,profileId,parties:current.parties},start,false);
}

async function apply(token:string,ids:string[]):Promise<FillReport> {
  const tab=await activeTab();
  const current=checkPreview(token,tab);
  invalidate();
  const actions=current.preview.rows.filter(row=>ids.includes(row.fieldId)).map(({fieldId,value,segmentGroup,selectCountry,selectCallingCode})=>({fieldId,value,segmentGroup,selectCountry,selectCallingCode}));
  return browser.tabs.sendMessage(tab,{type:'apply',actions});
}

async function fillRemembered(site:QuickSite):Promise<FillReport> {
  const result=await preview(false,false);
  const current=checkPreview(result.token,await activeTab());
  if(site.origin!==result.origin || site.tab!==current.tab || site.profileId!==current.profileId) {
    invalidate();
    throw new Error('網站或 Profile 已切換，請重新預覽');
  }
  const ids=result.rows.filter(r=>r.remembered && !r.assisted && !r.occupied).map(r=>r.fieldId);
  if(!ids.length) {
    invalidate();
    throw new Error('沒有符合記憶的空白欄位，請預覽目前頁面');
  }
  return apply(result.token,ids);
}

// A preview contains resolved values. An unchanged Profile ID is not enough
// to authorize it across a restore, source change or saved correction.
let changing = false;
async function respond(request: RpcRequest): Promise<unknown> {
  if (changing && !['lock','status','stopSteps','stepStatus'].includes(request.type))
    throw new Error('正在儲存其他變更，請稍後再試');
  const edits = ['saveMappings','forgetSite'].includes(request.type);
  const replaces = ['unlock','createVault','importVault','selectProfile','saveProfile',
    'removeProfile','saveProvider','saveLimit'].includes(request.type);
  if (!edits && !replaces) return dispatch(request);
  changing = true;
  if (replaces) invalidate();
  try {
    return await dispatch(request);
  } finally {
    // Mapping edits instead invalidate their input and issue a fresh preview.
    if (replaces) invalidate();
    changing = false;
  }
}

async function dispatch(request: RpcRequest): Promise<unknown> {
  if(!['status','stepStatus','listProfiles','getProfile','getProvider','exportVault'].includes(request.type))
    steps.stop();
  if (request.type==='lock') invalidate();
  switch (request.type) {
    case 'status': {
      const exists = await vault.exists();
      const [active] = vault.isUnlocked() ? await browser.tabs.query({active:true,currentWindow:true}) : [];
      const unlocked = vault.isUnlocked();
      const doc = unlocked ? vault.read() : null;
      let quickSite:QuickSite|undefined;
      if(active?.id!==undefined && active.url?.startsWith('https://') && doc?.activeProfileId) {
        const origin=new URL(active.url).origin;
        if(doc.siteMappings?.some(m=>m.profileId===doc.activeProfileId && m.origin===origin && m.key))
          quickSite={origin,profileId:doc.activeProfileId,tab:active.id};
      }
      return { exists, unlocked, quickSite, steps:steps.status(quickSite), profiles:doc?.profiles.map(p => ({ id:p.id,name:p.name,fieldCount:p.fields.length })) ?? [],
        activeProfileId: doc?.activeProfileId ?? null, providerConfigured:Boolean(doc?.providers.some(p => p.accountId && p.token)) };
    }
    case 'createVault': await vault.create(request.password); return null;
    case 'exportVault': return vault.exportEncrypted();
    case 'importVault': await vault.importEncrypted(request.envelope as any, request.password); return null;
    case 'unlock': await vault.unlock(request.password); return null;
    case 'lock': vault.lock(); return null;
    case 'listProfiles': return { profiles:profiles.list(), activeProfileId:profiles.getActiveId() };
    case 'getProfile': return profiles.get(request.id);
    case 'saveProfile': await profiles.save(request.profile as Profile); return null;
    case 'removeProfile': await profiles.remove(request.id); return null;
    case 'selectProfile': await profiles.select(request.id); return null;
    case 'getProvider': return {...profiles.getProviderSummary(),usage:usageOf(vault.read())};
    case 'saveLimit':
      if(!Number.isSafeInteger(request.limit)||request.limit<0) throw new Error('請輸入非負整數');
      await vault.update(doc=>{doc.aiUsage={...usageOf(doc),limit:request.limit};});
      return null;
    case 'saveProvider': await profiles.saveProvider(request.accountId, request.token); return null;
    case 'preview': return preview(Boolean(request.overwrite),Boolean(request.cloud),request.parties);
    case 'startSteps': invalidate(); return steps.start(request.site);
    case 'stopSteps': return null;
    case 'stepStatus': return steps.status(request.site)??null;
    case 'fillRemembered': return fillRemembered(request.site);
    case 'saveMappings': return updateMappings(request.token,request.edits??[]);
    case 'forgetSite': return updateMappings(request.token);
    case 'apply': return apply(request.token,request.ids);
    case 'undo': {
      const tab=await activeTab();
      if (!vault.isUnlocked()) throw new Error('請先解鎖');
      invalidate();
      return browser.tabs.sendMessage(tab,{type:'undo'});
    }
    default: throw new Error('未知指令');
  }
}

export function bootBackground(): void {
  browser.runtime.onMessage.addListener(async (request: RpcRequest, sender: {url?:string}): Promise<RpcResponse> => {
    // Only extension pages may access vault RPC. Content scripts use the separate tab message channel.
    const selfOrigin = browser.runtime.getURL('');
    if (!sender.url?.startsWith(selfOrigin)) return { ok:false, error:'此來源無權呼叫 Profile API' };
    try { return { ok:true, data:await respond(request) }; }
    catch (error) { return { ok:false, error:error instanceof Error ? error.message : '操作失敗' }; }
  });
}
