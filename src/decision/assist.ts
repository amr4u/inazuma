import {suggestionEvidence} from './ai-signals';
import type {PageSnapshot,ProfileSchema,DecisionPlan,FormField, VaultDocument} from '../common/types';
import {reviewedName} from './context';
import {eligible,publicKeys,conflictingRoles} from './local';
import {birthPart} from './birthday';
import {DecisionEngine} from './provider';
import {CloudflareClefOmniProvider} from '../providers/clef-omni';
import type {ProfileVault} from '../profile/vault';

export function usageOf(doc:VaultDocument){
  const month=new Date().toISOString().slice(0,7);
  const prev=doc.aiUsage;
  return prev?.month===month?prev:{month,requests:0,tokens:0,unknown:0,limit:prev?.limit??0};
}

// Limit spending before transmission. A response can cross the threshold, so this
// is a stop condition for subsequent calls, never a promise of provider billing.
export async function assist(snapshot:PageSnapshot,schema:ProfileSchema,plan:DecisionPlan,
  remembered:Map<string,string|null>,vault:ProfileVault,live:()=>boolean){
  const notes=new Map<string,string>();
  const agreed=new Set<string>();
  const related=(field:FormField)=>reviewedName(field);
  const abstained=new Map<string,string>();
  const supported=new Map<string,string>();
  const targets:FormField[]=[];
  const desc=schema.fields.filter(f=>f.type!=='secret'&&publicKeys.has(f.key));
  if(!desc.some(f=>f.key==='full_name') && ['family_name','given_name'].every(k=>desc.some(f=>f.key===k)))
    desc.push({key:'full_name',type:'text',label:'Full name'});
  snapshot.fields.forEach((f,i)=>{
    if(remembered.has(f.id)||!eligible(f)||f.filled||birthPart(f)||f.party)return;
    // Existing conflicts are notes only. They cannot change a local choice.
    if(related(f)||conflictingRoles(f)){
      targets.push(f);
      return;
    }
    if(plan.fields[i].profileKey || /gender|sex|性別|会員ランク|會員等級|^rank$/i.test(f.label+' '+f.name))return;
    const evidence=suggestionEvidence(f);
    if(!evidence){
      abstained.set(f.id,'匿名線索不足，請手動填寫');
      return;
    }
    if(!desc.some(field=>field.key===evidence.key)){
      abstained.set(f.id,'沒有可用的對應資料，請手動填寫');
      return;
    }
    supported.set(f.id,evidence.key);
    targets.push(f);
  });
  let message='';
  if(!targets.length||!desc.length)return {notes,agreed,abstained,message};
  // Limit the choice list to categories evidenced within this batch.
  // Reviewed names use a fixed yes/skip question with no profile criteria.
  const batch=targets.slice(0,64);
  const needed=new Set<string>();
  for(const field of batch){
    const conflict=conflictingRoles(field);
    if(conflict){
      needed.add(conflict.label);
      needed.add(conflict.name);
    }
    const key=supported.get(field.id);
    if(key)needed.add(key);
  }
  const choices=desc.filter(field=>needed.has(field.key));
  if(!choices.length && !(batch.some(related) && desc.some(f=>f.key==='full_name')))return {notes,agreed,abstained,message};
  const config=vault.read().providers.find(p=>p.id==='cloudflare-clef-omni');
  const usage=usageOf(vault.read());
  if(!config?.token || !config.accountId || (usage.limit && (usage.tokens>=usage.limit||usage.unknown))){
    message='AI 未啟用或已達用量停止條件，僅顯示本機結果。';
    return {notes,agreed,abstained,message};
  }
  const adapter=new CloudflareClefOmniProvider(config.accountId,config.token,fetch,snapshot,needed);
  try{
    await vault.update(doc=>{
      doc.aiUsage=usageOf(doc);
      doc.aiUsage.requests++;
      doc.aiUsage.unknown++;
    });
    if(!live())throw Error();
    for(const id of supported.keys())abstained.set(id,'AI 未確認用途，請手動填寫');
    for(const field of targets.slice(64))abstained.set(field.id,'超出本次 AI 分析上限，請手動填寫');
    const decisions=await new DecisionEngine(adapter).decide({...snapshot,fields:batch},{...schema,fields:desc});
    if(!live())throw Error();
    if(adapter.tokens!==undefined){
      const count=adapter.tokens;
      await vault.update(doc=>{
        if(doc.aiUsage?.month!==usage.month)return;
        doc.aiUsage.tokens+=count;
        doc.aiUsage.unknown--;
      });
      message='本次 AI '+count+' tokens，本月 '+(usage.tokens+count)+'。';
    }else message='本次 AI 未回報用量。';
    for(const d of decisions.fields){
      const f=targets.find(x=>x.id===d.fieldId)!;
      const score=d.score;
      if(score===undefined || !Number.isFinite(score)||score<0||score>1)continue;
      if(related(f)){
        notes.set(f.id,d.profileKey==='full_name'?'AI 也判斷為姓名（'+Math.round(score*100)+'%）':'AI 未確認姓名');
      }else if(conflictingRoles(f)){
        const local=plan.fields.find(x=>x.fieldId===f.id)?.profileKey;
        const choice=desc.find(x=>x.key===d.profileKey);
        if(choice)notes.set(f.id,(local===choice.key?'AI 同意本機判斷':'AI 另建議 '+choice.label)+'（'+Math.round(score*100)+'%）');
      }else if(d.profileKey && supported.get(f.id)!==d.profileKey){
        abstained.set(f.id,'AI 建議與欄位線索不符，請手動填寫');
      }else if(d.profileKey && score<.9){
        abstained.set(f.id,'AI 未達信心門檻，請手動填寫');
      }else if(d.profileKey){
        abstained.delete(f.id);
        plan.fields.find(x=>x.fieldId===d.fieldId)!.profileKey=d.profileKey;
        agreed.add(d.fieldId);
      }
    }
  }catch{ message='AI 無法完成判斷，保留本機建議。'; }
  if(targets.length>64)message+='本次只分析前 64 個候選欄位。';
  return {notes,agreed,abstained,message};
}
