// Card funding is a second view of reconciled entries. It never adds postings
// to the book or changes how a wallet row is paired with a bank debit.
import {walletFunding,fundingMethod} from './classify.js';
import {isBank,isCertain,cardKey,isCmbDebit} from './accounts.js';
import {sum} from './values.js';

const wallet=e=>e.source==='wx'||e.source==='ali';
// A card-funded order can also use funds from a wallet. This projection
// affects the card account only. The category ledger uses the whole order.
export const cardPaid=e=>e.pair?.cardCents??e.cents;
export const cardRecovered=e=>Math.min(cardPaid(e),e.repaid||0);
export const cardNet=e=>e.kind==='expense'?cardPaid(e)-cardRecovered(e):e.kind==='refund'?-e.cents:0;

export function hasBankRecord(e){
  // With a balanced group there is no unique "other", but every wallet
  // purchase is backed by one bank record from the same group.
  return isBank(e)||isBank(e.pair?.bank);
}
export function cardEvidence(e){
  if(e.kind!=='expense'&&e.kind!=='refund')return '';
  if(hasBankRecord(e))return 'statement';
  if(e.checkoutPending)return 'pending';
  if(e.source==='manual'&&e.funding?.id)return 'manual';
  if(e.funding?.mixed||e.funding?.collision)return '';
  if(!wallet(e))return '';
  if(isCertain(e.funding))return e.possible||e.attention?.includes('同额流水过多')?'pending':'platform';
  if(walletFunding(e)!=='cmb')return '';
  const method=fundingMethod(e.method);
  // A mixed payment is not evidence that the entire purchase was on this
  // card. Do not infer funding from the counterparty, memo or a sweep amount.
  if(/组合|共同支付|混合支付|多种方式|[+&]|同时支付|联合支付/.test(method))return '';
  if(!/招商银行|招行|CMB/i.test(method)&&!/^一卡通(?:储蓄卡|借记卡)?(?:\(?\d{4}\)?)?$/.test(method))return '';
  // Do not count an unconfirmed wallet candidate on top of a bank entry.
  if(e.possible||e.attention?.includes('同额流水过多'))return 'pending';
  return 'platform';
}
export function inCardAccount(e){
  return hasBankRecord(e)||['platform','manual'].includes(cardEvidence(e));
}
export function cardPartMatches(e,part){
  if(!part)return true;
  if(part==='sweeps')return isBank(e)&&e.kind==='transfer'&&e.chaoBao==='transfer';
  if(e.kind!=='expense')return false;
  if(part==='statement'||part==='platform')return cardEvidence(e)===part;
  return part==='cmb'?isBank(e):e.source===part;
}

const subtotal=items=>({count:items.length,cents:sum(items,cardPaid)});
export function cardSummary(entries){
  const expenses=[],refunds=[],statement=[],platform=[],manual=[],funds=new Map();
  let pending=0,platformRefunds=0,sweeps=0;
  for(const e of entries){
    if(e.kind==='transfer'&&e.chaoBao==='transfer'&&isBank(e))sweeps++;
    const evidence=cardEvidence(e);
    if(!evidence)continue;
    if(evidence==='pending'){pending++;continue;}
    const fund=e.funding||{bank:'招商银行',type:'debit',tail:''};
    const key=fund.key||cardKey(fund);
    if(!funds.has(key))funds.set(key,{...fund,key,count:0,paid:0,recovered:0,refund:0,net:0,platform:0,manual:0});
    const item=funds.get(key);
    item.net+=cardNet(e);
    if(evidence==='platform')item.platform++;
    if(evidence==='manual')item.manual++;
    if(e.kind==='refund'){
      item.refund+=e.cents;
      refunds.push(e);
      if(evidence==='platform')platformRefunds++;
    }else{
      expenses.push(e);
      item.count++;item.paid+=cardPaid(e);item.recovered+=cardRecovered(e);
      (evidence==='statement'?statement:evidence==='manual'?manual:platform).push(e);
    }
  }
  const paid=sum(expenses,cardPaid),refund=sum(refunds),recovered=sum(expenses,cardRecovered);
  const debits=new Set(statement.map(e=>e.pair?.bank.id||e.id)).size;
  const bySource=['wx','ali','cmb',...(manual.length?['manual']:[])].map(source=>({source,...subtotal(expenses.filter(e=>source==='cmb'?isBank(e):e.source===source))}));
  const ranking=Array.from(funds.values()).sort((a,b)=>b.paid-a.paid||b.net-a.net);
  const generic=ranking.some(c=>!isCmbDebit(c));
  return {count:expenses.length,debits,ranking,generic,manual:subtotal(manual),paid,refund,refundCount:refunds.length,recovered,afterRefund:paid-refund,
    net:paid-refund-recovered,statement:subtotal(statement),platform:subtotal(platform),bySource,
    pending,sweeps,platformRefunds,provisional:!!platform.length||pending>0||expenses.some(e=>e.possible||e.attention)};
}
