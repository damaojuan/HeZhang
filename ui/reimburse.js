import {dateIndex,norm,precise} from './values.js';
import {interpret,resolvedKind,textOf} from './classify.js';

export const personalAmount=e=>e.cents-(e.repaid||0);
export const netAmount=e=>e.kind==='expense'?personalAmount(e):e.kind==='refund'?-e.cents:0;

// Only explicit user decisions allocate money. These hints are for display.
export function looksLikeReturn(e){
  if(e.kind!=='income'||e.chaoBao||/尚未确定|等待到账/.test(e.attention||''))return false;
  const t=textOf(e)+'|'+norm(e.note);
  return /转账|转帐|转入|收款|汇款|还钱|借款|垫付|代付|分摊|拼单|拼账|报销|群收款|AA制|收回|还我|补款/i.test(t)&&
    !/工资|薪资|奖金|代发|利息|结息|收益|提现|赎回|养老金|理财|退税/.test(t);
}
const key=(a,b)=>a+'_'+b;
export const isAllocated=(state,id)=>(state.reimbursements||[]).some(x=>x.expense===id||x.receipt===id);

export function checkAllocations(state,rows) {
  const list=state.reimbursements;
  if(list===undefined)return;
  if(!Array.isArray(list)||list.length>150000)throw Error('无效的垫付记录。');
  if(!list.length)return;
  const totals=new Map(),seen=new Set(),hidden=new Set(state.linked.map(p=>p[1]));
  for(const r of list) {
    if(!r||typeof r!=='object'||!Number.isSafeInteger(r.cents)||r.cents<=0||
      typeof r.expense!=='string'||typeof r.receipt!=='string'||r.expense===r.receipt)
      throw Error('垫付金额必须为正数，精确到分。');
    const k=key(r.expense,r.receipt);
    if(seen.has(k))throw Error('这笔消费与这笔转入已经关联，请修改原有的抵扣金额。');
    seen.add(k);
    for(const [id,expected] of [[r.expense,'expense'],[r.receipt,'income']]){
      const raw=rows.get(id);
      if(!raw||hidden.has(id))throw Error('垫付对应的流水已被移除或合并，请先解除垫付关联。');
      if(resolvedKind(raw,interpret(raw),state.edits[id],true)!==expected)
        throw Error('这笔流水已有垫付关联。要更改收支类型，请先在「垫付记录」中解除关联。');
      const total=(totals.get(id)||0)+r.cents;
      if(total>raw.cents)throw Error(expected==='expense'?'抵扣总额超过了原消费金额。':'分配总额超过了实际转入金额。');
      totals.set(id,total);
    }
  }
}

export function applyAllocations(state,entries) {
  const index=new Map(entries.map(e=>[e.id,e])),list=[];
  for(const link of state.reimbursements||[]){
    const paid=index.get(link.expense),received=index.get(link.receipt);
    if(!paid||!received||paid.kind!=='expense'||received.kind!=='income')throw Error('无法识别垫付对应的两条流水，请检查关联。');
    for(const e of [paid,received]){
      e.repaid=(e.repaid||0)+link.cents;
      if(e.repaid>e.cents)throw Error('垫付抵扣超过可用金额。');
    }
    list.push({...link,paid,received});
  }
  for(const e of entries){
    e.returnCandidate=e.kind==='income'&&!e.checked&&!e.repaid&&(looksLikeReturn(e)||e.attention.includes('确认这笔往来'));
    if(e.returnCandidate)e.attention='这笔转入是亲友转回的垫付款吗？';
    if(e.repaid&&/确认这笔往来|收回垫付|亲友转回/.test(e.attention))e.attention='';
  }
  list.sort((a,b)=>(b.received.day+b.received.time).localeCompare(a.received.day+a.received.time));
  return {reimbursements:list,entryById:index};
}

// One purchase may have many payers and one receipt may cover many purchases.
// Re-editing a pair replaces its amount. It can never increment twice by mistake.
export function assignReturn(state,book,expense,receipt,cents){
  const paid=book.entryById.get(expense),received=book.entryById.get(receipt);
  if(paid?.kind!=='expense'||received?.kind!=='income')throw Error('请选择一笔支出和一笔收入。');
  if(!Number.isSafeInteger(cents)||cents<=0)throw Error('请输入大于零的抵扣金额，最多两位小数。');
  const old=book.reimbursements.find(l=>l.expense===expense&&l.receipt===receipt);
  const left=Math.min(personalAmount(paid),personalAmount(received))+(old?.cents||0);
  if(cents>left)throw Error('这两笔最多可抵扣 ¥'+precise(left)+'。');
  const current=(state.reimbursements||[]).filter(x=>x.expense!==expense||x.receipt!==receipt);
  return {...state,reimbursements:[...current,{expense,receipt,cents}]};
}
export function removeReturn(state,expense,receipt){
  return {...state,reimbursements:(state.reimbursements||[]).filter(x=>x.expense!==expense||x.receipt!==receipt)};
}
export function returnOptions(book,id,query=''){
  const anchor=book.entryById.get(id);
  if(!anchor||!['expense','income'].includes(anchor.kind))return [];
  const need=anchor.kind==='income'?'expense':'income';
  const existing=new Set(book.reimbursements.filter(x=>x.expense===id||x.receipt===id)
    .map(x=>x.expense===id?x.receipt:x.expense));
  const q=norm(query).toLowerCase();
  const options=[];
  for(const e of book.entries){
    if(e.kind!==need||personalAmount(e)<=0||existing.has(e.id))continue;
    if(q&&!norm([e.peer,e.day,precise(e.cents),e.note,e.desc,e.type,e.category,e.method,e.memo].join('|')).toLowerCase().includes(q))continue;
    const paid=need==='expense'?e:anchor,received=need==='income'?e:anchor;
    const gap=dateIndex(received.day)-dateIndex(paid.day);
    const before=gap<0||(gap===0&&!!paid.time&&!!received.time&&received.time<paid.time);
    const cost=personalAmount(paid),money=personalAmount(received);
    const same=money===cost, share=money>0&&cost%money===0&&cost/money<=8?cost/money:0;
    const short=gap>=0&&gap<=7&&!before;
    const hint=before?'转入时间较早':same?'同额':share===2?'恰好一半':share?'恰好 1/'+share:gap===0?'同一天':'相隔 '+gap+' 天';
    const score=(short?75:!before?20:-45)+(same?55:share===2?42:share?27:money<cost?12:0)+
      (need==='income'&&looksLikeReturn(e)?40:0)-Math.min(97,Math.abs(gap))*2-(e.possible?12:0);
    options.push({entry:e,score,hint});
  }
  return options.sort((a,b)=>b.score-a.score||(b.entry.day+b.entry.time).localeCompare(a.entry.day+a.entry.time));
}
