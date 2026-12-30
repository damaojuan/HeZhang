// All dates are statement calendar dates (inclusive). No local-time arithmetic.
import {dateTime,dateIndex,norm} from './values.js';

export const validDay=d=>typeof d==='string'&&d.length===10&&dateTime(d)?.day===d;
export const isoDay=index=>new Date(index*86400000).toISOString().slice(0,10);
export const dayAfter=day=>isoDay(dateIndex(day)+1);
export const periodDays=p=>dateIndex(p.to)-dateIndex(p.from)+1;

export function bounds(rows){
  let from='',to='';
  for(const {day} of rows){
    if(!from||day<from)from=day;
    if(day>to)to=day;
  }
  return {from,to};
}
export function periodFits(p,b){
  return !!p&&validDay(p.from)&&validDay(p.to)&&p.from<=p.to&&p.from<=b.from&&p.to>=b.to;
}
export function userPeriod(from,to,b){
  if(!validDay(from)||!validDay(to)||from>to)throw Error('请填写有效的起止日期，结束日期不能早于开始日期。');
  if(!periodFits({from,to},b))throw Error('导出范围应包含这份账单的全部交易，不能截掉已读到的日期。');
  return {from,to,basis:'manual'};
}

// Read only the preamble. The export time, a merchant description, a filename
// or a pair of arbitrary dates is not evidence of a statement period.
const stamp=String.raw`(\d{4}(?:[-./年]\d{1,2}[-./月]\d{1,2}日?|\d{4}))(?:T?(\d{1,2}:\d{2}(?::\d{2})?))?(?![\d:T])`;
const matchStart=new RegExp('(?:起始|开始|起算)(?:时间|日期|日)[:=]?'+stamp,'g');
const matchEnd=new RegExp('(?:终止|结束|截止|截至|终了)(?:时间|日期|日)[:=]?'+stamp,'g');
const matchPair=new RegExp('(?:(?:交易|查询|统计|账单|对账|导出|流水|明细|记账)(?:日期|时间|周期|期间|区间|范围|起止)(?:范围|区间)?|起止日期|起止时间|起止日|时间范围|日期范围|交易起止日期|账期)[:=]?'+stamp+'(?:至|到|~|～|–|—|－|-{1,2})'+stamp,'g');

export function statementPeriod(lines,rows){
  if(!rows?.length||!lines.length)return null;
  const starts=new Map(),ends=new Map();
  let invalid=false;
  const add=(map,d,t)=>{
    const v=dateTime(d,t||'');
    if(!v||t&&!v.time){invalid=true;return;}
    map.set(v.day+'T'+v.time,v);
  };
  // Joining adjacent cells also handles XLSX labels and values split across cells.
  // Keep a separator before a clock. "12-2 00:00" must not become "12-20 0:00".
  const text=lines.slice(0,150).map(l=>norm(String(l).slice(0,1200).normalize('NFKC')
    .replace(/(\d|日)\s+(?=\d{1,2}:\d{2})/g,'$1T')).replace(/[【】\[\]（）()「」]/g,'')).join('\n');
  if(/(?:交易类型|收支类型|明细类型|导出类型|交易范围|筛选条件)[:=]?(?:仅|只)?(?:支出|收入|转账|退款|消费|红包|付款|收款)/.test(text))return null;
  for(const [,d,t] of text.matchAll(matchStart))add(starts,d,t);
  for(const [,d,t] of text.matchAll(matchEnd))add(ends,d,t);
  for(const [,a,t,b,u] of text.matchAll(matchPair)){add(starts,a,t);add(ends,b,u);}
  if(invalid||starts.size!==1||ends.size!==1)return null;
  const [a]=starts.values(),[b]=ends.values();
  if(a.day===b.day&&a.time&&b.time&&a.time>b.time)return null;
  const period={from:a.day,to:b.day,basis:'header'};
  if(!periodFits(period,bounds(rows)))return null;
  if(b.time&&b.time!=='23:59:59')period.partial=true;
  return period;
}

export function addHeaderPeriod(file,lines){
  const period=statementPeriod(lines,file.rows);
  return period?{...file,period}:file;
}

// Coalesce within each account, keeping disjoint windows separate. Adjacent
// windows meet at midnight. A missing day never means a missing transaction.
export function mergePeriods(periods){
  const merged=[];
  const sorted=periods.slice().sort((a,b)=>a.from<b.from?-1:a.from>b.from?1:0);
  for(const p of sorted){
    const last=merged.at(-1);
    if(!last||dateIndex(p.from)>dateIndex(last.to)+1)merged.push({from:p.from,to:p.to});
    else if(last.to<p.to)last.to=p.to;
  }
  return merged;
}
export function holes(merged){
  return merged.slice(1).map((p,j)=>({from:dayAfter(merged[j].to),to:isoDay(dateIndex(p.from)-1)}));
}
export function sharedDays(a,b){
  let i=0,j=0,count=0;
  while(i<a.length&&j<b.length){
    const start=Math.max(dateIndex(a[i].from),dateIndex(b[j].from));
    const end=Math.min(dateIndex(a[i].to),dateIndex(b[j].to));
    count+=Math.max(0,end-start+1);
    if(a[i].to<b[j].to)i++;else j++;
  }
  return count;
}
