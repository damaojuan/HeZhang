import {dateIndex, timeSecs, norm, sum, sources, monthAdd, periodStart} from './values.js';
import {interpret, resolvedKind, suggestedCategory, bankChannel, walletFunding, fundingMethod, textOf} from './classify.js';

import {applyAllocations,personalAmount} from './reimburse.js';
import {isBank,sameCard,attachCards,isCertain,effectiveCard,isCmbDebit,readBank,readTail,readType} from './accounts.js';
import {cardSummary} from './card.js';
import {checkoutHints,isFundingWarning} from './combined.js';

export const pairId=(wallet,bank)=>wallet+'_'+bank;
const moneySource=r=>r.source==='wx'||r.source==='ali';
const generic=/^(?:(?:微信|支付宝|财付通|网联|银联|网上|网络|普通|快捷|在线|电子|银行|零钱|余额|扫码)?(?:支付|收款|付款|商户|转账|消费|交易|退款|平台|代扣|代付|代收|退货|扣款|充值|提现|存入|退回|入账|手续费)?|充值到零钱|平台商户|有限公司|科技有限公司|网络技术有限公司|支付科技有限公司|网络科技有限公司)$/;
const simplify=s=>norm(s).replace(/微信支付|财付通支付科技有限公司|财付通|支付宝\(中国\)网络技术有限公司|支付宝|快捷支付|网上支付|消费退款|快捷退款|网联支付|银联消费|[\s:：\-—_()（）*·,.。，/|]/g,'').toLowerCase();
function comparePeer(wallet,bank){
  const a=simplify(wallet.peer), b=simplify(bank.peer);
  const summary=simplify(bank.desc);
  const text=b+' '+summary;
  const hasName=a.length>=2&&!generic.test(a)&&!/^(?:微信|商户|转账|收款方|他人|个人|付款方|商家)$/.test(a);
  const similar=hasName&&(text.includes(a)||b.length>=3&&!generic.test(b)&&a.includes(b));
  const named=b&&!generic.test(b)?b:summary;
  const conflict=hasName&&!similar&&named.length>1&&!generic.test(named);
  const same=similar&&(a===b||a===summary);
  const unnamed=(!b||generic.test(b))&&(!summary||generic.test(summary));
  return {similar,conflict,same,unnamed};
}
function evaluate(w,b,wi,bi) {
  if(wi.flow!==bi.flow||!['in','out'].includes(wi.flow)||wi.kind==='ignore'||bi.kind==='ignore') return null;
  const channel=bankChannel(b),funding=walletFunding(w);
  const account=w.funding;
  if(!sameCard(w,b)||channel&&channel!==w.source||account?.mixed||account?.collision||
    b.funding?.collision||funding==='other'&&!isCertain(account)&&!(account?.bank&&account.bank===b.funding?.bank))return null;
  if((wi.kind==='transfer'||bi.kind==='transfer')&&(account?.type==='credit'||b.funding?.type==='credit'))return null;
  if(/还款|还信用卡|信用卡自动还/.test(textOf(b))&&bi.kind==='transfer')return null;
  const bankTail=readTail(b.method);
  if(bankTail&&account?.tail&&bankTail!==account.tail)return null;
  const {similar,conflict,same,unnamed}=comparePeer(w,b);
  const gap=dateIndex(b.day)-dateIndex(w.day);
  const elapsed=w.time&&b.time?Math.abs(gap*86400+timeSecs(b.time)-timeSecs(w.time)):null;
  const close=elapsed!==null&&elapsed<=300;
  const eligible=channel===w.source;
  const exact=!!(account?.tail&&b.funding?.tail&&isCertain(account)&&isCertain(b.funding));
  const debitBank=account?.bank&&account.bank===b.funding?.bank&&b.funding.type==='debit'&&
    (account.type==='debit'||funding==='cmb');
  const namedCard=exact||!!debitBank;
  if(gap!==0&&!(namedCard&&eligible||similar&&(eligible||namedCard))) return null;
  if(!eligible&&!namedCard&&!similar) return null;
  if(!eligible&&!similar&&!close&&(!namedCard||!/(支付|消费|网联|银联|快捷|退款|退货)/.test(textOf(b)))) return null;
  if(wi.flow==='in'&&wi.kind!=='refund'&&wi.kind!=='transfer'&&!similar&&!eligible) return null;
  const proof=[];
  if(exact)proof.push('付款卡尾号一致');
  else if(namedCard)proof.push('付款银行相符');
  if(eligible) proof.push('银行记录含'+(channel==='wx'?'微信或财付通':'支付宝'));
  if(similar) proof.push('交易对方相符');
  proof.push(gap?'相邻两天':close?'时间相差不超过 5 分钟':'同日同额');
  if(conflict) proof.push('商户名称有差异');
  if(elapsed>300) proof.push('入账时间有差异');
  const debit=wi.flow==='out'&&wi.kind==='expense'&&bi.kind==='expense';
  const quick=debit&&unnamed&&/快捷支付|快捷扣款|网络支付|网联支付/.test(textOf(b));
  if(quick&&!eligible)proof.push('银行摘要为快捷支付');
  const consistent=gap===0&&!conflict&&(elapsed===null||close)&&namedCard;
  // Date-only statements can prove a card purchase without a channel string
  // or a time of day. A transfer received later is a different direction.
  const auto=consistent&&(eligible||similar&&(close||debit||wi.kind==='refund'&&bi.kind==='refund')||quick)
    &&!(wi.flow==='in'&&wi.kind==='income')
    &&!(wi.kind==='expense'&&bi.kind==='transfer');
  const score=auto?100+(same?32:similar?20:0)+(eligible?8:0)+(close?4:0):0;
  return {wallet:w,bank:b,key:pairId(w.id,b.id),proof:proof.join('，'),auto,score,similar};
}

// Wallet and bank can show the shop and its acquiring company respectively.
// Evidence for different merchant names is specific to an issuing bank and
// debit card. A missing statement tail is allowed only for the historical
// single-card format, with its existing safety checks.
function debitIdentity(wallet){
  const m=fundingMethod(wallet.method),account=wallet.funding;
  if(!account||!account.bank||!account.tail||account.mixed||account.collision||
     account.type!=='debit'||readType(m)!=='debit'||readBank(m)!==account.bank||
     readTail(m)!==account.tail||/零钱|余额|组合|多卡|[+&]/.test(m))return '';
  return account.bank+'/'+account.tail;
}
function resolveQuickDebits(pending,links,raw,meta,allowed,take){
  if(!pending.length)return;
  const identities=new Map(),legacy=new Set();
  const missingOther=raw.some(r=>r.source==='bank'&&!isCmbDebit(r.funding)&&!r.funding?.tail);
  for(const w of raw){
    if(!moneySource(w))continue;
    const id=debitIdentity(w);
    if(!id)continue;
    identities.set(w.id,id);
    if(isCmbDebit(w.funding))legacy.add(id);
  }
  function sharedIdentity({bank, wallet}){
    const key=identities.get(wallet.id),b=bank.funding;
    if(!key||!b||b.bank!==wallet.funding.bank||b.type!=='debit'||b.collision||b.mixed)return '';
    if(b.tail)return b.tail===wallet.funding.tail?key:'';
    return !missingOther&&isCmbDebit(b)&&legacy.size===1?key:'';
  }
  const established=new Set(),names=new Map();
  for(const p of links){
    if(p.group?.combined||meta.get(p.bank.id).chaoBao||p.wallet.flow!=='out'||p.bank.flow!=='out')continue;
    const key=sharedIdentity(p);
    if(!key)continue;
    if(p.manual)established.add(key);
    if(!p.similar)continue;
    if(!names.has(key))names.set(key,new Set());
    const records=names.get(key);
    records.add(p.wallet.day+'/'+p.wallet.cents);
    if(records.size>=2)established.add(key);
  }
  if(!established.size)return;
  const days=new Map();
  for(const p of pending){
    if(p.wallet.day!==p.bank.day)continue;
    const key=p.wallet.day+'/'+p.wallet.cents+'/'+meta.get(p.wallet.id).flow;
    if(!days.has(key))days.set(key,[]);
    days.get(key).push(p);
  }
  for(const edges of days.values()){
    if(!edges.length||edges.length>10000)continue;
    const key=sharedIdentity(edges[0]);
    if(!established.has(key))continue;
    if(!edges.every(p=>{
      const {wallet:w,bank:b}=p;
      if(!allowed(p)||sharedIdentity(p)!==key||w.flow!=='out'||b.flow!=='out'||bankChannel(b))return false;
      if(!['expense','transfer'].includes(meta.get(w.id).kind)||meta.get(b.id).kind!=='expense')return false;
      if(!/快捷支付|快捷扣款|网联支付|网络支付/.test(textOf(b))||/ATM|现金取款|手续费|跨行转账|汇款/.test(textOf(b)))return false;
      if(w.time&&b.time&&Math.abs(timeSecs(w.time)-timeSecs(b.time))>300)return false;
      return true;
    }))continue;
    const wallets=[...new Set(edges.map(p=>p.wallet))],banks=[...new Set(edges.map(p=>p.bank))];
    if(wallets.length!==banks.length||edges.length!==wallets.length*banks.length)continue;
    if(wallets.length>1&&(
       wallets.some(w=>w.source!==wallets[0].source||meta.get(w.id).kind!=='expense')||
       banks.some(b=>b.time)))continue;
    const group=wallets.length>1?{wallets,banks}:null;
    for(const [i,w] of wallets.entries()){
      const p=edges.find(x=>x.wallet===w&&x.bank===banks[i]);
      const why=wallets.length===1?'当天该金额只有一对候选':'银行未提供交易时间，同日同额、同尾号储蓄卡，两边各 '+wallets.length+' 笔，按组去重，无法逐笔对应';
      take({...p,group,auto:true,viaCard:true,proof:group?why:p.proof+'，同尾号储蓄卡已有匹配记录，'+why});
    }
  }
}

// Resolve only reciprocal best evidence. Weaker candidates (for example a
// different shop on the same day, or the previous day's posting) cannot
// block a unique card/merchant match. Explicit user decisions always win.
function resolveCards(candidates,occupied,crowded,state,take,links,raw,meta,allocated) {
  const available=p=>!occupied.has(p.wallet.id)&&!occupied.has(p.bank.id);
  const explicitlySeparate=new Set(state.separate.flat());
  const unedited=p=>!state.edits[p.bank.id]&&!allocated.has(p.bank.id)&&!crowded.has(p.wallet.id)&&!crowded.has(p.bank.id)
    &&!explicitlySeparate.has(p.wallet.id)&&!explicitlySeparate.has(p.bank.id);
  // Never guess which of several same-bank debit cards paid without both tails.
  const debitCounts=new Map();
  for(const c of state.cards||[])if(c.type==='debit')debitCounts.set(c.bank,(debitCounts.get(c.bank)||0)+1);
  const ambiguous=p=>p.bank.funding?.type==='debit'&&debitCounts.get(p.bank.funding.bank)>1&&
    (!p.bank.funding.tail||!p.wallet.funding?.tail);
  const eligible=p=>!ambiguous(p)&&unedited(p);
  const allowed=p=>p.auto&&eligible(p);
  function preferences(edges) {
    const prefs=new Map();
    for(const p of edges) for(const id of [p.wallet.id,p.bank.id]){
      const prev=prefs.get(id);
      if(!prev||p.score>prev[0].score)prefs.set(id,[p]);
      else if(p.score===prev[0].score)prev.push(p);
    }
    return prefs;
  }
  let rest=candidates, best;
  for(let k=0;k<10;k++){
    rest=rest.filter(available);
    best=preferences(rest);
    const ready=rest.filter(p=>allowed(p)&&
      [p.wallet.id,p.bank.id].every(id=>best.get(id).length===1&&best.get(id)[0]===p));
    if(!ready.length)break;
    ready.forEach(p=>take(p));
  }
  rest=rest.filter(available);
  best=preferences(rest);
  // Several identical purchases with date-only bank postings may have no
  // distinguishable ordering. Count one purchase per row only if the entire
  // tied group is balanced and has the same merchant, channel and card.
  const examined=new Set();
  for(const p of rest){
    const w=p.wallet,b=p.bank;
    if(examined.has(w.id)||!available(p)||!allowed(p)||!p.similar||b.time||w.flow!=='out')continue;
    const options=best.get(w.id);
    if(!options.includes(p)||options.length<2)continue;
    const wallets=best.get(b.id).map(v=>v.wallet);
    const banks=options.map(v=>v.bank);
    if(wallets.length!==banks.length||wallets.length>100)continue;
    const wids=new Set(wallets.map(x=>x.id)),bids=new Set(banks.map(x=>x.id));
    if(!wids.has(w.id)||wallets.some(x=>x.source!==w.source||x.day!==w.day||x.flow!==w.flow||
      norm(x.method)!==norm(w.method)||simplify(x.peer)!==simplify(w.peer)||x.type!==w.type||state.edits[x.id])||
      banks.some(x=>x.day!==b.day||x.time||simplify(x.peer)!==simplify(b.peer)||bankChannel(x)!==bankChannel(b)))continue;
    if(!wallets.every(x=>{
      const list=best.get(x.id);
      return list.length===banks.length&&list.every(q=>available(q)&&allowed(q)&&q.similar&&bids.has(q.bank.id));
    })||!banks.every(x=>{
      const list=best.get(x.id);
      return list.length===wallets.length&&list.every(q=>wids.has(q.wallet.id));
    }))continue;
    const group={wallets,banks};
    wallets.forEach((x,i)=>{
      examined.add(x.id);
      const match=best.get(x.id).find(q=>q.bank.id===banks[i].id);
      take({...match,group,proof:match.proof+'，两边各 '+wallets.length+' 笔，按组去重，无法逐笔对应'});
    });
  }
  resolveQuickDebits(rest.filter(available),links,raw,meta,eligible,take);
  const pending=rest.filter(available), pendingIds=new Set(), degree=new Map();
  for(const pair of pending){
    for(const id of [pair.wallet.id,pair.bank.id]){
      pendingIds.add(id);degree.set(id,(degree.get(id)||0)+1);
    }
  }
  for(const pair of pending){
    if(degree.get(pair.wallet.id)>1||degree.get(pair.bank.id)>1)pair.proof+='，存在多笔候选';
    else if(ambiguous(pair))pair.proof+='，同一银行有多张储蓄卡，请核对扣款卡';
    else if(state.edits[pair.bank.id])pair.proof+='，银行记录已编辑';
  }
  return {pending,pendingIds};
}

function rowState(row,edit,allocated){
  const inferred=interpret(row);
  const kind=resolvedKind(row,inferred,edit,allocated);
  return {...inferred,kind,category:edit?.category||suggestedCategory(row,kind),note:edit?.note||'',
    why:edit?.kind?'手动指定收支类型':kind!==inferred.kind?'保留已有垫付关联，解除后恢复自动归类':inferred.why,attention:edit?.checked?'':inferred.attention,
    checked:!!edit?.checked};
}
export function reconcile(state) {
  const raw=attachCards(state,state.batches.flatMap(b=>b.rows));
  const byId=new Map(raw.map(r=>[r.id,r]));
  const assigned=new Set((state.reimbursements||[]).flatMap(x=>[x.expense,x.receipt]));
  const meta=new Map(raw.map(r=>[r.id,rowState(r,state.edits[r.id],assigned.has(r.id))]));
  const separated=new Set(state.separate.map(([w,b])=>pairId(w,b)));
  const links=[],occupied=new Set(), indexes=new Map(), candidates=[];
  function take(pair,manual=false) {
    links.push({...pair,manual});
    occupied.add(pair.wallet.id);occupied.add(pair.bank.id);
  }
  for (const [w,b] of state.linked) {
    if(!byId.has(w)||!byId.has(b)||occupied.has(w)||occupied.has(b)) continue;
    take({wallet:byId.get(w),bank:byId.get(b),key:pairId(w,b),proof:'手动确认同一笔'},true);
  }
  // A single bank proof is counted once. All its orders are reserved
  // before automatic matching, including orders paid in part by a wallet.
  for(const combined of state.combined||[]){
    const bank=byId.get(combined.bank),wallets=combined.orders.map(p=>byId.get(p.id));
    const group={combined,wallets,banks:[bank]};
    const wallet=wallets[0];
    take({wallet,bank,group,key:pairId(wallet.id,bank.id),
      proof:'一笔银行扣款对应 '+wallets.length+' 笔平台订单，保留每笔订单的金额和分类'},true);
    for(const w of wallets)occupied.add(w.id);
  }
  // A cash sweep must never compete with a card charge for the same amount.
  for(const r of raw) if(isBank(r)&&!occupied.has(r.id)&&!meta.get(r.id).chaoBao) {
    const key=dateIndex(r.day)+'/'+r.cents;
    if(!indexes.has(key)) indexes.set(key,[]);
    indexes.get(key).push(r);
  }
  const crowded=new Set();
  for(const w of raw) if(moneySource(w)&&!occupied.has(w.id)) {
    const date=dateIndex(w.day);
    for(const d of [date,date-1,date+1]){
      const nearby=indexes.get(d+'/'+w.cents)||[];
      if(nearby.length>100||candidates.length>=30000){
        if(nearby.length){crowded.add(w.id); for(const b of nearby) crowded.add(b.id);}
        continue;
      }
      for(const b of nearby) {
        if(separated.has(pairId(w.id,b.id))) continue;
        const pair=evaluate(w,b,meta.get(w.id),meta.get(b.id));
        if(!pair) continue;
        candidates.push(pair);
      }
    }
  }
  const {pending,pendingIds}=resolveCards(candidates,occupied,crowded,state,take,links,raw,meta,assigned);
  const linkedById=new Map();
  for(const l of links){
    linkedById.set(l.bank.id,l);
    if(l.group?.combined){
      for(const part of l.group.combined.orders){
        const wallet=byId.get(part.id);
        linkedById.set(part.id,{...l,wallet,key:pairId(part.id,l.bank.id),cardCents:part.cents});
      }
    }else linkedById.set(l.wallet.id,l);
  }
  const entries=[];
  for(const r of raw) {
    const pair=linkedById.get(r.id);
    if(pair&&r.id!==pair.wallet.id) continue;
    const info=meta.get(r.id);
    const entry={...r,...info,primary:r,pair,funding:effectiveCard(r,pair?.bank),peer:r.peer||r.desc||r.type||sources[r.source],
      possible:pendingIds.has(r.id),other:pair?.group?undefined:pair?.bank};
    if(!pair&&entry.funding?.collision&&moneySource(r)&&['expense','refund'].includes(entry.kind)){
      entry.attention='多张卡尾号相同，请选择实际付款卡';
    }
    if(pair?.group?.combined&&isFundingWarning(entry))entry.attention='';
    if(crowded.has(r.id)&&!info.checked) entry.attention='同额流水过多，请手动核对';
    entries.push(entry);
  }
  // A refund status on a purchase never creates a second refund event.
  const refundOrders=new Set(entries.filter(e=>e.kind==='refund'&&e.merchant).map(e=>e.source+'|'+e.merchant));
  for (const e of entries) if(e.attention.includes('原付款')&&e.merchant&&refundOrders.has(e.source+'|'+e.merchant)) e.attention='';
  entries.sort((a,b)=>(b.day+b.time).localeCompare(a.day+a.time));
  pending.sort((a,b)=>b.wallet.day.localeCompare(a.wallet.day));
  links.sort((a,b)=>b.wallet.day.localeCompare(a.wallet.day));
  const rejected=state.separate.map(([w,b])=>({wallet:byId.get(w),bank:byId.get(b),key:pairId(w,b),proof:'已确认分开计算'})).filter(p=>p.wallet&&p.bank);
  const allocations=applyAllocations(state,entries);
  const hints=checkoutHints(entries,state.separate);
  for(const [id,hint] of hints){
    const e=allocations.entryById.get(id);
    if(id===hint.bank)e.attention='可能是 '+hint.orders.length+' 笔订单的合并付款';
    else if(isFundingWarning(e))e.attention='';
    // Until confirmed, only the bank debit belongs in the card estimate.
    if(id!==hint.bank)e.checkoutPending=true;
  }
  const cards=state.cards||[];
  const multi=cards.length>0||raw.some(r=>r.source==='bank'||isCertain(r.funding)&&!isCmbDebit(r.funding));
  return {raw,byId,meta,entries,links,linkedById,pending,rejected,hints,cards,multi,...allocations};
}

const totals=entries=>{
  const charges=entries.filter(r=>r.kind==='expense'),received=entries.filter(r=>r.kind==='income');
  const expenses=charges.filter(e=>personalAmount(e)>0);
  const refunds=entries.filter(r=>r.kind==='refund');
  const incomes=received.filter(e=>personalAmount(e)>0);
  const internal=entries.filter(r=>r.kind==='transfer');
  const paid=sum(charges), recovered=sum(charges,e=>e.repaid||0), returned=sum(received,e=>e.repaid||0);
  const gross=paid-recovered,refund=sum(refunds),income=sum(incomes,personalAmount);
  return {expenses,refunds,incomes,internal,paid,recovered,returned,gross,refund,income,net:gross-refund,balance:income-gross+refund};
};
export function summarize(book,month,span=1) {
  const start=periodStart(month,span);
  const matches=r=>!month||(r.day.slice(0,7)>=start&&r.day.slice(0,7)<=month);
  const rows=book.raw.filter(matches);
  const entries=book.entries.filter(matches);
  const links=book.links.filter(l=>l.group?.combined?l.group.wallets.some(matches):matches(l.wallet));
  const pending=book.pending.filter(p=>matches(p.wallet)||matches(p.bank));
  const flags=entries.filter(e=>e.attention).sort((a,b)=>Number(b.returnCandidate)-Number(a.returnCandidate));
  const reimbursements=book.reimbursements.filter(l=>matches(l.paid)||matches(l.received));
  const counts=['wx','ali','cmb','manual'].map(source=>{
    const times=rows.filter(r=>source==='cmb'?isBank(r):r.source===source).map(r=>r.day).sort();
    return {source,count:times.length,first:times[0],last:times.at(-1),...totals(entries.filter(e=>source==='cmb'?isBank(e):e.source===source))};
  });
  const t=totals(entries);
  const groups=new Map();
  for(const r of t.expenses) groups.set(r.category,(groups.get(r.category)||0)+personalAmount(r));
  const byCategory=Array.from(groups,([category,cents])=>({category,cents})).sort((a,b)=>b.cents-a.cents);
  const reviewCount=pending.length+flags.length;
  const avoided=sum(links.filter(l=>book.meta.get(l.bank.id).kind==='expense'&&book.meta.get(l.wallet.id).kind==='expense'),
    p=>p.group?.combined?sum(p.group.combined.orders,o=>matches(book.byId.get(o.id))?o.cents:0):p.bank.cents);
  return {month,start,span,monthsWithData:new Set(rows.map(r=>r.day.slice(0,7))).size,rows,entries,counts,links,avoided,pending,flags,reimbursements,reviewCount,byCategory,card:cardSummary(entries),...t};
}
export function timeline(book,month,months=6) {
  return Array.from({length:months},(_,i)=>{
    const date=monthAdd(month,i+1-months);
    const list=book.entries.filter(e=>e.day.startsWith(date));
    return {month:date,count:list.length,...totals(list)};
  });
}
export function mayPair(a,b){
  const w=moneySource(a)?a:b, bank=w===a?b:a;
  return moneySource(w)&&isBank(bank)&&w.cents===bank.cents&&
    interpret(w).flow===interpret(bank).flow&&['out','in'].includes(interpret(w).flow)&&
    Math.abs(dateIndex(w.day)-dateIndex(bank.day))<=7;
}
export function alternatePairs(book,id){
  const current=book.byId.get(id);
  if(!current||book.linkedById.has(id)||book.meta.get(id)?.chaoBao) return [];
  return book.raw.filter(r=>r.id!==id&&!book.linkedById.has(r.id)&&!book.meta.get(r.id)?.chaoBao&&mayPair(current,r)&&sameCard(current,r))
    .sort((a,b)=>Math.abs(dateIndex(a.day)-dateIndex(current.day))-Math.abs(dateIndex(b.day)-dateIndex(current.day)));
}
