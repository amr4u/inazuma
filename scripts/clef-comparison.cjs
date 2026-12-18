// OFFLINE replay only. No network, environment variables, vault or raw provider responses.
// node scripts/clef-comparison.cjs [p1=0.99 p0=1 p2=0.9]
const {createHash}=require('node:crypto');
const {comparison,expected}=require('../tests/anonymous-cases.cjs');
const {assist}=require('../.test-dist/src/decision/assist.js');
const {localPlan}=require('../.test-dist/src/decision/local.js');

const digest='37d1362369f26a746e04dc6a402a3f0f4917356a6df95802ec53361607fdc78a';

function summarize(keys){
  let correct=0,wrong=0;
  keys.forEach((key,i)=>{
    if(key===expected[i])correct++;
    else if(key)wrong++;
  });
  return {correct,wrong,omitted:expected.length-correct-wrong};
}

function answersFrom(args){
  if(args.length!==0 && args.length!==expected.length)throw Error('invalid argument count');
  const answers={};
  for(const [i,value] of args.entries()){
    if(value==='missing')continue;
    const match=/^(p[0-2]|skip)=(0(?:\.\d+)?|1(?:\.0+)?)$/.exec(value);
    if(!match)throw Error('invalid answer');
    answers['f'+i]={type:'choice',choice:match[1],confidence:Number(match[2])};
  }
  return answers;
}

async function replay(args){
  const answers=answersFrom(args);
  const {page,schema}=comparison();
  const plan=localPlan(page,schema);
  const baseline=summarize(plan.fields.map(f=>f.profileKey));
  const doc={providers:[{id:'cloudflare-clef-omni',accountId:'offline-only',token:'offline-only'}]};
  const vault={read:()=>doc,update:async fn=>fn(doc)};
  const saved=global.fetch;
  let attempts=0,verified=false;
  try{
    global.fetch=async(_,init)=>{
      const hash=createHash('sha256').update(init.body).digest('hex');
      if(++attempts!==1 || init.method!=='POST'||init.redirect!=='error'||hash!==digest)
        throw Error('comparison fixture changed');
      verified=true;
      return new Response(JSON.stringify({result:{answers,usage:{total_tokens:0}}}));
    };
    const {agreed,abstained}=await assist(page,schema,plan,new Map(),vault,()=>true);
    if(!verified || attempts!==1 || doc.aiUsage?.unknown!==0 || agreed.size+abstained.size!==expected.length)
      throw Error('comparison unavailable');
    const accepted=summarize(plan.fields.map(f=>f.profileKey));
    const options=['family_name','given_name','email'];
    const raw=summarize(expected.map((_,i)=>options[answers['f'+i]?.choice.slice(1)]));
    return {mode:'offline replay',externalRequests:0,sha256:digest,questions:expected.length,
      baseline,raw,accepted,additionalCorrect:accepted.correct-baseline.correct};
  }finally{global.fetch=saved;}
}
if(require.main===module){
  replay(process.argv.slice(2)).then(report=>console.log(JSON.stringify(report,null,2))).catch(()=>{
    console.error('Offline comparison stopped. Verify the frozen fixture and use three anonymous choice=score values or missing.');
    process.exitCode=1;
  });
}
module.exports={replay};
