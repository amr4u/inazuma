import {suggestionEvidence} from '../decision/ai-signals';
import {reviewedName} from '../decision/context';
import type { PageSnapshot, ProfileSchema, DecisionPlan, FieldDecision } from '../common/types';
import type { DecisionProvider } from '../decision/provider';

import {publicKeys,role,eligible,conflictingRoles} from '../decision/local';

// Only constant vocabulary and structural facts cross the network boundary.
function signals(field:PageSnapshot['fields'][number]) {
  if(reviewedName(field))return {kind:'text',identifier:'account',labelCategory:'personal_name',
    neighbours:field.registration!.map(t=>['target','name','email','phone','address','birthday','password','message'].includes(t)?t:'other'),
    required:!!field.required};
  const evidence=suggestionEvidence(field);
  if(evidence)return {kind:field.kind,hints:evidence.hints,required:!!field.required};
  const tokens = [field.label,field.name,field.placeholder,field.context].join(' ').toLowerCase();
  const words=['contact','address','shipping','billing','confirm','first','last','mail','mobile','zip','name',
    '姓','名','かな','カナ','住所','都道府県','電話','郵便','市区町村','メール','確認','配送','請求','建物'];
  return {kind:field.kind,role:role(field),hints:words.filter(word=>tokens.includes(word)),required:!!field.required};
}

interface ClefChoiceAnswer {
  type?: string;
  choice?: string;
  confidence?: number;
  probabilities?: Record<string, number>;
}
interface ClefEnvelope {
  success?: boolean;
  errors?: Array<{message?: string}>;
  usage?: Record<string,number>;
  result?: { usage?:Record<string,number>; answers?: Record<string, ClefChoiceAnswer> };
  answers?: Record<string, ClefChoiceAnswer>;
}

const MAX_QUESTIONS = 64;
const MAX_OPTIONS = 255;

export class CloudflareClefOmniProvider implements DecisionProvider {
  tokens?:number;
  readonly id = 'cloudflare-clef-omni';
  constructor(private readonly accountId: string, private readonly token: string,
    private readonly request: typeof fetch = fetch,
    private readonly context?:PageSnapshot,
    private readonly needed?:ReadonlySet<string>) {}

  async decide(snapshot: PageSnapshot, schema: ProfileSchema): Promise<DecisionPlan> {
    const fields = snapshot.fields;
    const allowed=schema.fields.filter(f=>f.type!=='secret' && publicKeys.has(f.key) &&
      (!this.needed || this.needed.has(f.key)));
    if (!fields.length) return { providerId: this.id, fields: [] };
    if (allowed.length + 1 > MAX_OPTIONS) throw new Error('Profile 欄位數超出目前 Clef Adapter 支援範圍');
    if (!allowed.length && !fields.some(reviewedName)) throw new Error('所選 Profile 尚未建立欄位');
    const decisions: FieldDecision[] = [];
    const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(this.accountId)}/ai/run/@cf/cloudflare/clef-omni`;

    for (let start = 0; start < fields.length; start += MAX_QUESTIONS) {
      const chunk = fields.slice(start, start + MAX_QUESTIONS);
      const criteria: Record<string, string> = {
        skip: 'The input should remain unfilled: unrelated, uncertain, promotional opt-in or no appropriate profile field.',
      };
      for (let i = 0; i < allowed.length; i++) {
        const field = allowed[i];
        criteria[`p${i}`] = field.key.replaceAll('_',' ');
      }
      const questions: Record<string, unknown> = {};
      for (let i = 0; i < chunk.length; i++) {
        questions[`f${i}`] = {
          type: 'choice',
          instructions: `For DOM element f${i}, choose the corresponding user's profile field. Use context of neighboring elements and grouped labels, not only its own name. Choose skip if not confidently related.`,
          criteria:reviewedName(chunk[i])?{skip:'Login ID, nickname or uncertain',full:'Personal full name for user confirmation'}:criteria,
        };
      }
      const state = {
        task: 'Analyze a complete web form and choose values to fill, using only the provided profile field descriptions. The state contains no profile values.',
        fields:chunk.map((field,i)=>{
          const group=this.context?.fields.filter(f=>f.group===field.group && eligible(f) && !f.party);
          const index=group?.indexOf(field)??-1;
          const near=index<0?undefined:group?.slice(Math.max(0,index-2),index+3).map(f=>
            f===field?'target':role(f)??'unknown');
          const length=field.maxLength;
          return {id:'f'+i,...signals(field),near,conflict:conflictingRoles(field),
            maxLength:length && length>0 && length<=256?length:undefined};
        }),
      };
      const response = await this.request(endpoint, {
        signal:AbortSignal.timeout(15000),redirect:'error',
        method: 'POST',
        headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'clef-omni', state, questions }),
      });
      let envelope: ClefEnvelope;
      try { envelope = await response.json() as ClefEnvelope; }
      catch { throw new Error(`Decision API 回應格式無效（HTTP ${response.status}）`); }
      if (!response.ok || envelope.success === false) {
        const reason = response.status===429?'已達請求上限，請改用本機模式':'';
        throw new Error(`Decision API 請求失敗（HTTP ${response.status}）${reason ? `：${reason}` : ''}`);
      }
      const usage=envelope.result?.usage??envelope.usage;
      if(usage){
        const total=usage.total_tokens??((usage.input_tokens??usage.prompt_tokens)+(usage.output_tokens??usage.completion_tokens));
        if(Number.isSafeInteger(total)&&total>=0)this.tokens=(this.tokens??0)+total;
      }
      const answers = envelope.result?.answers ?? envelope.answers;
      if (!answers) throw new Error('Decision API 回應缺少 answers');
      for (let i = 0; i < chunk.length; i++) {
        const answer = answers[`f${i}`];
        if (!answer || typeof answer.choice !== 'string') continue;
        if(reviewedName(chunk[i])){
          decisions.push({fieldId:chunk[i].id,profileKey:answer.choice==='full'?'full_name':null,score:answer.confidence});
          continue;
        }
        const code = answer.choice;
        const index = /^p\d+$/.test(code) ? Number(code.slice(1)) : -1;
        const key = index >= 0 && index < allowed.length ? allowed[index].key : null;
        decisions.push({ fieldId: chunk[i].id, profileKey: key,
          score: typeof answer.confidence === 'number' ? answer.confidence : undefined });
      }
    }
    return { providerId: this.id, fields: decisions };
  }
}
