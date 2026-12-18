import {effectiveProfile} from '../profile/sources';
import type { FillReport, PageSnapshot, QuickSite, StepStatus, VaultDocument } from '../common/types';
import { fingerprintFields, recalledKeys } from '../decision/site-mappings';
import { resolveActions } from '../decision/resolve';

interface Session extends QuickSite, StepStatus {
  id:string;
  attempted:Set<string>;
}

export class StepController {
  private session?:Session;

  constructor(private read:()=>VaultDocument) {}

  status(site?:QuickSite):StepStatus|undefined {
    const s=this.session;
    if(!s || !site || site.tab!==s.tab || site.origin!==s.origin || site.profileId!==s.profileId ||
       Date.now()>=s.expires) return;
    const {expires,applied,skipped,batches}=s;
    return {expires,applied,skipped,batches};
  }

  stop(){
    const s=this.session;
    this.session=undefined;
    if(s) void browser.tabs.sendMessage(s.tab,{type:'endSteps',id:s.id}).catch(()=>{});
  }

  private async active(s:Session){
    const [tab]=await browser.tabs.query({active:true,currentWindow:true});
    return this.session===s && Date.now()<s.expires && tab?.id===s.tab && !!tab.url &&
      new URL(tab.url).origin===s.origin;
  }

  async start(site:QuickSite):Promise<StepStatus> {
    this.stop();
    const doc=this.read();
    if(!site.origin.startsWith('https://') || site.profileId!==doc.activeProfileId ||
       !doc.siteMappings?.some(m=>m.profileId===site.profileId && m.origin===site.origin && m.key))
      throw new Error('請先記住此網站的配對');
    const s:Session={...site,id:crypto.randomUUID(),expires:Date.now()+120000,
      attempted:new Set(),applied:0,skipped:0,batches:0};
    this.session=s;
    try {
      if(!await this.active(s) || !await browser.tabs.sendMessage(s.tab,
        {type:'beginSteps',id:s.id,origin:s.origin,expires:s.expires}) || this.session!==s)
        throw new Error('頁面已切換，請重新開啟擴充套件');
      void this.run(s);
      return this.status(site)!;
    } catch(error) {
      if(this.session===s) this.stop();
      throw error;
    }
  }

  private actions(s:Session,snapshot:PageSnapshot,hashes:Map<string,string>){
    const doc=this.read();
    const profile=effectiveProfile(doc,s.profileId);
    if(!profile || doc.activeProfileId!==s.profileId) throw new Error('Profile 已切換');
    const rules=(doc.siteMappings??[]).filter(m=>m.origin===s.origin && m.profileId===s.profileId);
    const keys=recalledKeys(snapshot,hashes,rules,profile);
    const fields=snapshot.fields.flatMap(f=>{
      const hash=hashes.get(f.id);
      const profileKey=keys.get(f.id);
      if(!hash || !profileKey || s.attempted.has(hash)) return [];
      // Never refill a field the user cleared, even if the site replaces its node.
      if(f.filled) {s.attempted.add(hash);return [];}
      if(f.kind==='select' && !f.options?.some(o=>o.value)) return [];
      return [{fieldId:f.id,profileKey}];
    });
    const {actions}=resolveActions(snapshot,{fields,providerId:'remembered'},profile,false);
    for(const a of actions) s.attempted.add(hashes.get(a.fieldId)!);
    return actions;
  }

  private async run(s:Session){
    try {
      while(s.batches<8 && await this.active(s)){
        const snapshot:PageSnapshot|false|null=await browser.tabs.sendMessage(s.tab,{type:'nextStep',id:s.id});
        if(snapshot===null || this.session!==s) break;
        if(snapshot===false || !snapshot.fields.length) continue;
        if(new URL(snapshot.url).origin!==s.origin) break;
        const hashes=await fingerprintFields(snapshot);
        if(!await this.active(s)) break;
        const actions=this.actions(s,snapshot,hashes);
        if(!actions.length) continue;
        const report:FillReport=await browser.tabs.sendMessage(s.tab,{type:'applyStep',id:s.id,actions});
        s.applied+=report.applied;
        s.skipped+=report.skipped;
        s.batches++;
      }
    } catch {
      // Navigation, lock or a detached content script ends the session without retrying.
    } finally {
      if(this.session===s) this.stop();
    }
  }
}
