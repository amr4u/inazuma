import type { FormField } from '../common/types';

export function taiwanPostalSegment(label:string){
  const cue=label.normalize('NFKC').trim().replace(/[\s()＊*：:]/g,'').replace(/(?:必填|選填)$/,'');
  if(/^郵遞區號前(?:半)?3碼$/.test(cue))return 'postal_prefix';
  if(/^郵遞區號後(?:半)?3碼$/.test(cue))return 'postal_suffix';
}


interface Segment {
  key:string;
  widths:number[];
  anchorId:string;
  exact?:boolean[];
}

function exactWidth(field:FormField):number | undefined {
  const match=field.pattern?.match(/^\^?(?:\\d|\[0-9\])\{([1-5])\}\$?$/);
  return match ? Number(match[1]) : undefined;
}

function width(field:FormField):number {
  // An exact digit pattern takes precedence over a larger maximum.
  const max=field.maxLength??-1;
  const exact=exactWidth(field);
  if(exact===undefined) return max;
  return max>=0 && max<exact ? -1 : exact;
}

export function groupedSegments(fields:FormField[],roles:(string|undefined)[]):Map<number,Segment>{
  const result=new Map<number,Segment>();
  for(let i=0;i<fields.length;i++){
    const first=fields[i],anchor=roles[i];
    if(result.has(i) || first.container===undefined || first.position===undefined) continue;
    const start=first.position;
    const phone=anchor==='phone' || anchor==='phone_area';
    if(!phone && anchor!=='postal_code' && anchor!=='postal_prefix') continue;
    const keys=phone ? ['phone_area','phone_prefix','phone_suffix'] : ['postal_prefix','postal_suffix'];
    const run=fields.slice(i,i+keys.length);
    if(run.length!==keys.length || !run.every((f,n)=>{
      const role=roles[i+n];
      if(f.group!==first.group || f.container!==first.container || f.position!==start+n ||
        !['text','tel','number'].includes(f.inputType) || f.context!==first.context) return false;
      if(role===keys[n] || role===(phone?'phone':'postal_code')) return true;
      // Follow an unlabeled continuation only when no other semantic hint conflicts.
      return !role && !f.label.trim() && !f.autocomplete.replace(/^(on|off)$/i,'') &&
        !f.placeholder.replace(/[0-9０-９xX#\s-]/g,'');
    })) continue;
    const widths=run.map(width);
    if(phone){
      const [a,b,c]=widths;
      if(a<2 || a>5 || b<1 || b>4 || c!==4 || a+b+c<10 || a+b+c>11) continue;
    } else if(!['3-4','3-3','5-4'].includes(widths.join('-'))) continue;
    const exact=phone ? run.map(field=>exactWidth(field)!==undefined) : undefined;
    keys.forEach((key,n)=>result.set(i+n,{key,widths,exact,anchorId:first.id}));
  }
  return result;
}

// Only slice when every digit is accounted for and any explicit separators agree.
export function segmentValue(key:string,value:string,widths:number[],exact?:boolean[]):string|undefined {
  const phone=key.startsWith('phone_');
  const keys=phone ? ['phone_area','phone_prefix','phone_suffix'] : ['postal_prefix','postal_suffix'];
  const index=keys.indexOf(key);
  if(index===-1 || widths.length!==keys.length) return;
  const normalized=value.normalize('NFKC').trim().replace(/^〒\s*/,'').replace(/[‐‑−]/g,'-');
  if(!/^\d+(?:[- ]\d+)*$/.test(normalized)) return;
  const chunks=normalized.split(/[- ]/);
  const digits=chunks.join('');
  if(chunks.length>1){
    if(chunks.length!==keys.length || chunks.some((s,i)=>s.length>widths[i] || (exact?.[i] && s.length!==widths[i]))) return;
    if(phone && (chunks[2].length!==4 || digits.length<10)) return;
    if(!phone && chunks.some((s,i)=>s.length!==widths[i])) return;
    return chunks[index];
  }
  if(digits.length!==widths.reduce((a,b)=>a+b,0)) return;
  const offset=widths.slice(0,index).reduce((a,b)=>a+b,0);
  return digits.slice(offset,offset+widths[index]);
}
