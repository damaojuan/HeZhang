// A combined checkout is a receipt for multiple purchases. The order amounts
// never change. Only each order's share of the single card debit is stored.
import {dateIndex,norm,sum} from './values.js';
import {isBank,sameCard,isCertain,readBank,readTail} from './accounts.js';
import {bankChannel,interpret,resolvedKind,textOf,walletFunding} from './classify.js';

const isCard=m=>!!readBank(m);
const mixedWarning=s=>s?.startsWith('存在多种付款方式');
export function otherMethod(order) {
  const method=norm(order.method);
  if(!isCard(method))return '';
  const found=method.match(/余额宝|零钱通|支付宝余额|账户余额|余额|零钱|花呗|储值卡|购物金|亲情卡/g);
  if(found?.length===1)return found[0];
  return found||/组合支付|组合付款|共同支付|混合支付|多种方式/.test(method)?'其他方式':'';
}
function tail(r) {
  if(r.funding?.tail)return r.funding.tail;
  const name=norm(r.method);
  if(!isBank(r)&&!isCard(name))return '';
  if(readTail(name))return readTail(name);
  return name.match(/(?:储蓄卡|借记卡|一卡通|卡尾号|尾号|招商银行|招行)[^\d]{0,8}(\d{4})(?!\d)/)?.[1]||'';
}
function expense(r,info) {
  return r.flow==='out'&&info.kind==='expense'&&!info.chaoBao&&
    (isBank(r)||['ali','wx'].includes(r.source)&&(walletFunding(r)!=='other'||isCard(norm(r.method))));
}
export function canCombine(e){
  return !!e&&!e.pair&&expense(e,e)&&!(isBank(e)&&e.repaid)&&
    interpret(e.primary||e).kind==='expense';
}
export function compatibleOrder(bank,order) {
  const channel=bankChannel(bank);
  return isBank(bank)&&sameCard(bank,order)&&['ali','wx'].includes(order.source)&&(!channel||order.source===channel)&&
    Math.abs(dateIndex(bank.day)-dateIndex(order.day))<=7&&(!tail(bank)||!tail(order)||tail(bank)===tail(order));
}
export function combinedContains(state,id){
  return (state.combined||[]).some(g=>g.bank===id||g.orders.some(o=>o.id===id));
}
function checkGroup(group,rows,available) {
  if(!group||typeof group.bank!=='string'||!Array.isArray(group.orders)||group.orders.length<2)
    throw Error('请选择一笔银行扣款和至少两笔平台订单。');
  const bank=rows.get(group.bank);
  if(!bank||!isBank(bank)||!available(bank))throw Error('这笔银行扣款不可用。请检查已有合并、垫付和收支类型。');
  let channel='',card=tail(bank),total=0;
  const seen=new Set();
  for(const part of group.orders){
    const order=rows.get(part?.id);
    if(!order||!compatibleOrder(bank,order)||!available(order)||seen.has(part.id))
      throw Error('订单已合并、重复或与扣款不符。请选择扣款前后 7 天内未合并的支出。');
    if(channel&&order.source!==channel)throw Error('同一次付款只能选择一个支付平台的订单。');
    if(card&&tail(order)&&card!==tail(order))throw Error('所选订单的银行卡尾号不同，请核对付款方式。');
    channel=order.source;
    card=card||tail(order);
    seen.add(part.id);
    if(!Number.isSafeInteger(part.cents)||part.cents<=0||part.cents>order.cents)
      throw Error('每笔订单的银行卡付款须大于零，且不能超过订单金额。');
    total+=part.cents;
  }
  if(!Number.isSafeInteger(total)||total!==bank.cents)throw Error('各订单的银行卡付款合计须与银行扣款相等，请核对差额。');
}
export function checkCombined(state,rows,occupied) {
  if(state.combined===undefined)return;
  if(!Array.isArray(state.combined)||state.combined.length>rows.size/3)throw Error('多笔订单的合并记录不完整。');
  const allocated=new Set((state.reimbursements||[]).map(x=>x.expense));
  for(const group of state.combined){
    checkGroup(group,rows,r=>{
      const info=interpret(r);
      return !occupied.has(r.id)&&expense(r,info)&&resolvedKind(r,info,state.edits[r.id])==='expense'&&
        (!isBank(r)||!allocated.has(r.id));
    });
    occupied.add(group.bank);
    for(const order of group.orders)occupied.add(order.id);
  }
}
export function combineOrders(state,book,bank,orders){
  const group={bank,orders:orders.map(({id,cents})=>({id,cents}))};
  checkGroup(group,book.entryById,canCombine);
  return {...state,combined:[...(state.combined||[]),group]};
}
export function removeCombined(state,bank){
  if(!state.combined?.some(g=>g.bank===bank))throw Error('这组合并已变化，请重新打开明细。');
  return {...state,combined:state.combined.filter(g=>g.bank!==bank)};
}

// A residual is suggested only if one order explicitly names a second
// funding source. Neither a discount label nor a mere date match is proof.
export function proposedShares(bank,orders) {
  if(!bank||orders.length<2)return null;
  const gap=sum(orders)-bank.cents;
  if(gap<0)return null;
  const mixed=orders.filter(otherMethod);
  if(gap&&(mixed.length!==1||gap>=mixed[0].cents))return null;
  const parts=orders.map(o=>({id:o.id,cents:o.cents-(o===mixed[0]?gap:0)}));
  return {bank:bank.id,orders:parts};
}
export function isFundingWarning(e) {
  return mixedWarning(e.attention);
}
export function checkoutHints(entries,separate) {
  // Group by the minute of checkout, never by an arbitrary subset sum.
  // Bank statements often lack a time. Require a unique matching debit
  // and a unique matching set of orders before suggesting anything.
  const minute=new Map(),debits=new Map(),excluded=new Set(separate.flat());
  for(const e of entries){
    if(e.pair||e.possible||e.kind!=='expense'||excluded.has(e.id)||!canCombine(e))continue;
    if(isBank(e)){
      if(e.checked||e.attention||!(/快捷支付|快捷扣款|消费|网联支付|网络支付|银联支付/.test(textOf(e))||bankChannel(e)))continue;
      if(!debits.has(e.day))debits.set(e.day,[]);
      debits.get(e.day).push(e);
    }else if(e.time){
      const k=e.source+'/'+e.day+'/'+e.time.slice(0,5);
      if(!minute.has(k))minute.set(k,[]);
      minute.get(k).push(e);
    }
  }
  const matches=new Map(),hints=new Map();
  for(const orders of minute.values()){
    const banks=debits.get(orders[0].day);
    if(orders.length<2||!banks||banks.length>500||orders.some(r=>!isCard(norm(r.method))||
        r.attention&&!isFundingWarning(r)||walletFunding(r)!=='cmb'&&!isCertain(r.funding)&&!otherMethod(r)))continue;
    if(new Set(orders.map(tail).filter(Boolean)).size>1)continue;
    const total=sum(orders),mixed=orders.filter(otherMethod);
    const hits=banks.filter(b=>b.cents<=total&&
      (b.cents===total?!mixed.length:mixed.length===1&&total-b.cents<mixed[0].cents)&&
      orders.every(o=>compatibleOrder(b,o)));
    for(const b of hits){
      if(hits.length!==1||matches.has(b.id))matches.set(b.id,null);
      else matches.set(b.id,proposedShares(b,orders));
    }
  }
  for(const hint of matches.values())if(hint){
    hints.set(hint.bank,hint);
    for(const p of hint.orders)hints.set(p.id,hint);
  }
  return hints;
}
