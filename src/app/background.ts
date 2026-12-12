import {localPlan,eligible} from '../decision/local';
import type { Preview, FillReport, PageSnapshot, Profile, RpcRequest, RpcResponse } from '../common/types';
import { BrowserProfileRepository } from '../profile/repository';
import { ProfileVault } from '../profile/vault';
import { ProfileService } from '../profile/service';
import { CloudflareClefOmniProvider } from '../providers/clef-omni';
import { DecisionEngine } from '../decision/provider';
import { resolveActions } from '../decision/resolve';

const vault = new ProfileVault(new BrowserProfileRepository());
const profiles = new ProfileService(vault);


let pending: {tab:number;profileId:string;preview:Preview;expires:number}|undefined;
let version=0;
function invalidate() {pending=undefined; version++;}
async function activeTab() {
  const [tab]=await browser.tabs.query({active:true,currentWindow:true});
  if(tab?.id===undefined) throw new Error('找不到目前分頁');
  return tab.id;
}

async function preview(overwrite:boolean,cloud:boolean):Promise<Preview> {
  invalidate();
  const start=version;
  const profile=profiles.getActiveProfile();
  const tab=await activeTab();
  const snapshot:PageSnapshot=await browser.tabs.sendMessage(tab,{type:'capture'});
  if (!snapshot?.fields?.length) throw new Error('目前頁面沒有可安全填寫的欄位');
  const url=new URL(snapshot.url);
  if(url.protocol!=='https:' && !['localhost','127.0.0.1','[::1]'].includes(url.hostname))
    throw new Error('僅允許 HTTPS 或本機測試頁面');
  const schema=profiles.getSchema(profile.id);
  const plan=localPlan(snapshot,schema);
  // Cloud fallback is opt-in. Never spend quota on fields we can resolve offline.
  const unknown=snapshot.fields.filter((field,i)=>!plan.fields[i].profileKey && eligible(field) &&
    (overwrite || !field.filled));
  if(cloud && unknown.length) {
    const config=profiles.getProvider();
    const provider=new CloudflareClefOmniProvider(config.accountId,config.token);
    const result=await new DecisionEngine(provider).decide({...snapshot,fields:unknown},schema);
    for(const decision of result.fields) {
      const local=plan.fields.find(d=>d.fieldId===decision.fieldId);
      if(local && !local.profileKey && (decision.score??0)>=0.9) local.profileKey=decision.profileKey;
    }
  }
  const {actions}=resolveActions(snapshot,plan,profile,overwrite);
  const assisted=new Set(unknown.map(f=>f.id));
  const rows=actions.map(action=>{
    const f=snapshot.fields.find(f=>f.id===action.fieldId)!;
    return {...action,label:[f.context,f.label||f.name||f.placeholder||f.inputType].filter(Boolean).join(' · '),occupied:f.filled,assisted:assisted.has(f.id)};
  });
  if(start!==version || !vault.isUnlocked()) throw new Error('已取消，請重新分析');
  const preview={token:crypto.randomUUID(),origin:url.origin,analyzed:snapshot.fields.length,rows};
  pending={tab,profileId:profile.id,preview,expires:Date.now()+120000};
  setTimeout(()=>{if(version===start) invalidate();},120000);
  return preview;
}

async function apply(token:string,ids:string[]):Promise<FillReport> {
  const tab=await activeTab();
  const current=pending;
  if(!current || current.preview.token!==token || current.tab!==tab ||
    Date.now()>=current.expires || profiles.getActiveProfile().id!==current.profileId)
    throw new Error('預覽已失效，請重新分析');
  invalidate();
  const actions=current.preview.rows.filter(row=>ids.includes(row.fieldId)).map(({fieldId,value})=>({fieldId,value}));
  return browser.tabs.sendMessage(tab,{type:'apply',actions});
}

async function respond(request: RpcRequest): Promise<unknown> {
  if (['lock','unlock','createVault','importVault','selectProfile','saveProfile','removeProfile','saveProvider'].includes(request.type)) invalidate();
  switch (request.type) {
    case 'status': {
      const exists = await vault.exists();
      const unlocked = vault.isUnlocked();
      const doc = unlocked ? vault.read() : null;
      return { exists, unlocked, profiles:doc?.profiles.map(p => ({ id:p.id,name:p.name,fieldCount:p.fields.length })) ?? [],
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
    case 'getProvider': return profiles.getProviderSummary();
    case 'saveProvider': await profiles.saveProvider(request.accountId, request.token); return null;
    case 'preview': return preview(Boolean(request.overwrite),Boolean(request.cloud));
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
