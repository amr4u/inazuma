// Standalone usage probe. No vault, live website, extension install, or saved request bodies.
const { CloudflareClefOmniProvider } = require('../.test-dist/src/providers/clef-omni.js');
const { localPlan, eligible } = require('../.test-dist/src/decision/local.js');
const { DecisionEngine } = require('../.test-dist/src/decision/provider.js');

const args = process.argv.slice(2);
const live = args.length === 1 && args[0] === '--live';
const report = { mode: live ? 'live' : 'offline', requests: 0, usage: null };
const schema = { id:'synthetic', name:'Example',
  fields:['email','phone','family_name','given_name'].map(key => ({key,label:key,type:'text'})) };
const snapshot = { url:'https://example.invalid/', title:'Example',
  fields:['姓','名','電話番号','Contact mail'].map((label,i)=>({
    id:'field'+i, kind:'text', inputType:'text', label, name:'field'+i, placeholder:'',
    context:'', autocomplete:'', filled:false, required:true
  })) };

function recordUsage(data,headers) {
  // Whitelist numeric counters only. Never dump authorization, provider errors or raw responses.
  const counters = {};
  for(const obj of [data?.result?.usage, data?.usage, data?.result?.meta?.usage, data?.result, data]) {
    for(const [key,v] of Object.entries(obj??{})) {
      if(/^(?:input|prompt|output|completion|total|cached)(?:_tokens|Tokens)$/.test(key) &&
         Number.isSafeInteger(v) && v>=0) counters[key]=v;
    }
  }
  for(const [key,v] of headers) {
    if(/^cf-(?:ai-)?(?:input|output|total|prompt|completion)-tokens$/.test(key) && /^\d+$/.test(v))
      counters[key]=Number(v);
  }
  if(Object.keys(counters).length) report.usage=counters;
}

let prepared=false;
async function transport(url,init) {
  const payload=JSON.parse(init.body);
  if(prepared || Object.keys(payload.questions).length!==1 || payload.model!=='clef-omni' ||
     init.method!=='POST' || init.redirect!=='error' || new URL(url).origin!=='https://api.cloudflare.com')
    throw new Error('request guard');
  prepared=true;
  report.requestBytes=Buffer.byteLength(init.body);
  if(!live) return new Response(JSON.stringify({success:true,result:{answers:{}}}));
  report.requests++;
  const response=await fetch(url,init);
  report.http=response.status;
  const data=await response.clone().json().catch(()=>null);
  recordUsage(data,response.headers);
  if(Array.isArray(data?.errors)) report.errorCodes=data.errors.map(e=>e?.code).filter(Number.isSafeInteger);
  return response;
}

async function main(){
  if(args.length && !live) throw new Error('invalid options');
  const local=localPlan(snapshot,schema);
  const fields=snapshot.fields.filter((f,i)=>eligible(f) && !f.filled && !local.fields[i].profileKey);
  report.localMatches=local.fields.filter(f=>f.profileKey).length;
  report.questions=fields.length;
  if(fields.length!==1 || fields[0].id!=='field3') throw new Error('fixture changed');
  const account=live ? process.env.CLOUDFLARE_ACCOUNT_ID : 'example';
  const token=live ? process.env.CLOUDFLARE_API_TOKEN : 'example';
  if(!account || !token) throw new Error('missing credentials');
  const provider=new CloudflareClefOmniProvider(account,token,transport);
  const plan=await new DecisionEngine(provider).decide({...snapshot,fields},schema);
  if(live) {
    const decision=plan.fields[0];
    report.choice=decision ? decision.profileKey??'skip' : 'missing';
    report.confidence=decision?.score??null;
    report.accepted=!!decision?.profileKey && (decision.score??0)>=0.9;
  }
}
main().catch(error=>{
  report.failure=['invalid options','fixture changed','missing credentials','request guard'].includes(error.message)
    ? error.message : report.http ? 'provider response rejected' : 'request failed';
  process.exitCode=1;
}).finally(()=>console.log(JSON.stringify(report,null,2)));
