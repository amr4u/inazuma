import type {FormField} from '../common/types';
type Part='year'|'month'|'day'|'date'|'era'|'calendarYear';
const normalize=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[\s_*:().-]/g,'');

export function birthPart(f:FormField):Part|undefined {
  if(!['text','date','number','select'].includes(f.inputType)) return;
  const signals=[f.name,f.elementId||'',f.label,f.context,f.placeholder].map(normalize);
  if(signals.some(s=>/family|child|relative|dependent|spouse|parent|emergency|guest|recipient|家族|家屬|家人|子女|配偶|同行|緊急|お子|收件/.test(s))) return;
  const ac=f.autocomplete.toLowerCase().trim().split(/\s+/).pop();
  if(ac && !['off','on','bday','bday-year','bday-month','bday-day'].includes(ac)) return;
  const calendar=signals.join(' ');
  if(/民國|民国|和暦|元号|年號/.test(calendar)){
    if(!/生日|出生日期|出生年|生年月日|birth|bday/.test(calendar+' '+f.autocomplete))return;
    if(f.inputType==='date' || /民[國国]/.test(calendar) && /和暦|元号|年號/.test(calendar))return;
    if(/元号|年號/.test(signals[2]) && !/年$/.test(signals[2]))return 'era';
    if(/(年|year)$/.test(signals[2]) || /bday-year/.test(f.autocomplete))return 'calendarYear';
    if(!/月$|日$/.test(signals[2]) || /^(生日|生年月日|出生日期)$/.test(signals[2]))return;
  }
  const parts=new Set<Part>();
  if(/^(dateofbirth|birthday|生年月日|出生日期|生日)$/.test(signals[3])){
    if(/^(year|年)$/.test(signals[2]))parts.add('year');
    if(/^(month|月)$/.test(signals[2]))parts.add('month');
    if(/^(day|日)$/.test(signals[2]))parts.add('day');
  }
  if(ac?.startsWith('bday-'))parts.add(ac.slice(5) as Part);
  if(/^(?:date[_-]of[_-])?birth[_-]day$/i.test(f.name) && f.inputType!=='date' && ac!=='bday')parts.add('day');
  let full=ac==='bday';
  for(const s of signals.slice(0,3)){
    const m=s.match(/^(?:birth(?:day|date)?|dateofbirth|dob|bday|生日|出生日期|出生年月日|生年月日)(year|yyyy|yy|年|month|mm|月|day|dd|日)?$/)
      ||s.match(/^(yyyy|yy|mm|dd|year|month|day)birth$/);
    if(!m)continue;
    if(!m[1])full=true;
    else parts.add(/^(y|年)/.test(m[1])?'year':/^(m|月)/.test(m[1])?'month':'day');
  }
  if(parts.size>1 || (parts.size && (f.inputType==='date'||ac==='bday')))return;
  return parts.values().next().value ?? (full?'date':undefined);
}

export function validBirthday(s:string):boolean {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s) || s.startsWith('0000'))return false;
  const date=new Date(s+'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10)===s && date.getTime()<=Date.now();
}

export function birthdayValue(f:FormField,s:string):string|undefined {
  const part=birthPart(f);
  if(!part || !validBirthday(s))return;
  if(part==='era'||part==='calendarYear'){
    const hint=[f.context,f.name,f.label,f.placeholder].join(' ');
    const roc=/民[國国]/.test(hint);
    const era=['2019-05-01 令和','1989-01-08 平成','1926-12-25 昭和','1912-07-30 大正','1873-01-01 明治']
      .map(x=>x.split(' ')).find(([start])=>s>=start);
    if(!roc&&!era)return;
    const base=roc?1911:era![1]==='明治'?1867:Number(era![0].slice(0,4))-1;
    const n=Number(s.slice(0,4))-base;
    if(n<=0)return;
    const label=roc?'民國':era![1];
    const year=String(n);
    const first=!roc && n===1?'元':year;
    if(f.kind==='select'){
      const labels=part==='era'?[label]:[year,first].flatMap(y=>[y,y+'年',label+y,label+y+'年']);
      const opts=f.options?.filter(o=>o.value && labels.includes(normalize(o.label)));
      return opts?.length===1?opts[0].value:undefined;
    }
    if(part==='era')return label;
    return !roc && f.inputType==='text' && /和暦/.test(f.label) && !/数字/.test(hint)?label+first+'年':year;
  }
  if(part==='date'){
    if(f.inputType==='date') return s;
    if(f.kind==='select')return;
    const hint=f.placeholder.normalize('NFKC').toUpperCase();
    if(/^(MM|DD)[/.-]/.test(hint)){
      const [year,month,day]=s.split('-');
      const separator=hint[2];
      if(hint==='MM'+separator+'DD'+separator+'YYYY')return [month,day,year].join(separator);
      if(hint==='DD'+separator+'MM'+separator+'YYYY')return [day,month,year].join(separator);
      return;
    }
    if(f.maxLength===8 || hint==='YYYYMMDD' || f.digitsOnly)return s.replaceAll('-','');
    if(hint==='YYYY/MM/DD')return s.replaceAll('-','/');
    return f.inputType==='number'?undefined:s;
  }
  const [year,month,day]=s.split('-');
  const raw={year,month,day}[part];
  if(f.kind==='select'){
    // Compare the displayed calendar number, never infer it from an option index.
    if(part==='month'){
      const monthName=['January','February','March','April','May','June','July','August','September','October','November','December'][Number(month)-1].toLowerCase();
      const matches=f.options?.filter(o=>o.value && [monthName,monthName.slice(0,3),month+monthName,Number(month)+monthName].includes(normalize(o.label)));
      if(matches?.length)return matches.length===1?matches[0].value:undefined;
    }
    const matches=f.options?.filter(o=>o.value && new RegExp('^0*'+Number(raw)+({year:'年',month:'月',day:'日'}[part])+'?$').test(normalize(o.label)));
    return matches?.length===1?matches[0].value:undefined;
  }
  return f.inputType==='number'||f.maxLength===1?String(Number(raw)):raw;
}
