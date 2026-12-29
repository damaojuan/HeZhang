import {btn,tool,sourceMark,sourceText,table,paged,options,blank,amountLabel,money,catIcon} from './components.js';
import {sources,kinds,categories,sum,escapeText as h,norm,precise,within} from './values.js';
import {icon as i} from './icons.js';
import {netAmount,personalAmount} from './reimburse.js';
import {repayCard} from './repay-view.js';
import {checkoutFlag,checkoutSummary} from './combined-view.js';
import {isBank,cardKey,labelCard} from './accounts.js';
import {focusFund,fundFilters} from './accounts-view.js';
import {cardPartMatches,inCardAccount,cardPaid,cardRecovered,cardNet} from './card.js';
import {cardOverview,cardPartName,directWarning} from './card-view.js';

export const cleanFilter=()=>({q:'',source:'',kind:'',category:'',day:'',cardPart:'',page:1});
export function filtered(m) {
  const f=m.filter;
  const q=norm(f.q).toLowerCase();
  return m.totals.entries.filter(e=>{
    if(f.source==='cmb'||f.source.startsWith('fund:')){
      if(!inCardAccount(e))return false;
      if(f.source.startsWith('fund:')&&e.funding?.key!==f.source.slice(5))return false;
      if(f.cardPart==='net'?!['expense','refund'].includes(e.kind):!cardPartMatches(e,f.cardPart))return false;
    }else if(f.source==='direct'?!isBank(e):f.source&&e.source!==f.source)return false;
    if(f.kind&&e.kind!==f.kind||f.category&&e.category!==f.category||f.day&&e.day!==f.day) return false;
    if(!q) return true;
    return norm([e.peer,e.desc,e.method,e.memo,e.type,e.note,e.category,e.trade,e.merchant,e.day,precise(e.cents),e.funding?.nick,e.funding?.bank,e.funding?.tail,
      e.pair?.group?.combined?precise(cardPaid(e)):'',e.pair?.group?.combined?precise(e.pair.bank.cents):'',
      e.other?.peer,e.other?.desc,e.other?.trade,...(e.pair?.group?.banks.flatMap(b=>[b.peer,b.desc,b.trade])||[])].filter(Boolean).join(' ')).toLowerCase().includes(q);
  });
}
export function rowsPanel(m) {
  const rows=filtered(m);
  const onCard=m.filter.source==='cmb'||m.filter.source.startsWith('fund:'),cardExpense=onCard&&m.filter.kind==='expense';
  const metric=cardExpense?'付款原额':({income:'实际收入',refund:'退款合计',expense:'实际支出'})[m.filter.kind];
  const total=sum(rows,cardExpense?cardPaid:metric?personalAmount:onCard?cardNet:netAmount);
  const part=onCard&&m.filter.cardPart?btn('clearPart',(m.filter.cardPart==='net'?'消费与退款':m.book.multi?cardPartName[m.filter.cardPart].replace('招行','银行'):cardPartName[m.filter.cardPart])+i('X',14),'','dayChip'):'';
  const recovered=cardExpense?sum(rows,cardRecovered):0;
  const caption=metric||(m.filter.source==='direct'?'未合并部分净支出':onCard?'筛选后个人净支出':'筛选后净支出');
  const summary=`<div class="detailSummary">${part}${m.filter.day?btn('clearDay',m.filter.day+i('X',14),'','dayChip'):''}<span>共 <b>${rows.length}</b> 笔</span><span>${caption} <b>${money(total,m)}</b></span>${recovered?`<span>个人承担（退款前） <b>${money(total-recovered,m)}</b></span>`:''}${m.totals.reviewCount?btn('reviewTab','去核对','CircleAlert','link warn-text','data-tab="pending"'):''}
    ${btn('exportCsv','导出明细','FileDown','btn subtle push',!rows.length||m.demo?'disabled':'')}</div>`;
  if(!rows.length) return summary+blank('Search','没有符合条件的流水','可尝试更换月份或清除筛选。',btn('clearFilter','清除筛选'));
  return summary+paged(rows,m.filter.page,rs=>table(rs,m));
}
export function ledgerList(m){
  const f=m.filter;
  const tabs=Object.entries({'':'全部',...kinds}).map(([id,title])=>btn('kind',title,'',id===f.kind?'on':'',`data-value="${id}" aria-pressed="${id===f.kind}"`)).join('');
  return `<div class="ledgerPanel">
  ${f.source==='cmb'?cardOverview(m):f.source.startsWith('fund:')?focusFund(m):f.source==='direct'?directWarning(m):''}
  <div class="tabs" role="group" aria-label="收支类型">${tabs}</div>
  <div class="filters"><label class="search">${i('Search',17)}<input id="query" placeholder="搜索商户、说明、金额或订单号" type="search" autocomplete="off" maxlength="100" aria-label="搜索账单" value="${h(f.q)}"></label>
    <select aria-label="账单来源" id="filterSource">${options({'':'全部来源',wx:'微信支付',ali:'支付宝',cmb:m.book.multi?'全部银行卡（含平台付款）':'招行卡（含平台付款）',direct:m.book.multi?'仅银行未合并流水':'仅招行未合并流水',manual:sources.manual,...fundFilters(m)},f.source)}</select>
    <select aria-label="分类" id="filterCat">${options({'':'全部分类',...Object.fromEntries(categories.map(t=>[t,t]))},f.category)}</select>
    ${btn('clearFilter','重置','RotateCcw','link')}
  </div>
  <div id="rowPanel">${rowsPanel(m)}</div></div>
  <p class="helpTail">合并后按支付平台的日期归月。银行卡付款包含微信和支付宝用卡消费。合并付款时，银行卡只列每笔订单的用卡金额，总账保留完整订单。</p>`;
}

export function sourceRecord(r,m,full=false) {
  const meta=m.book.meta.get(r.id);
  const details=[r.desc!==r.peer?r.desc:'',r.type,r.method].filter(Boolean).join(' · ');
  const sub=[r.status,r.memo].filter(Boolean).join(' · ');
  return `<div class="rawRecord">
    <div class="rawHead">${isBank(r)&&r.funding&&m.book.multi?`<span class="sourceText">${sourceMark(r.source,true)}${h(labelCard(r.funding))}</span>`:sourceText(r.source)}<span>${r.day} ${r.time||''}</span></div>
    <div class="rawTitle"><b title="${h(r.peer||r.desc)}">${h(r.peer||r.desc||r.type)}</b>
    <span class="amount">${r.flow==='in'?'+':r.flow==='out'?'−':''}${money(r.cents,m)}</span></div>
    <div class="rawDetails">${h(details||meta?.why||'')}</div>
    ${full?`${sub?'<div class="rawDetails">'+h(sub)+'</div>':''}${r.trade?'<div class="rawDetails">交易号尾号 '+h(r.trade.slice(-6))+'</div>':''}`:''}
  </div>`;
}
export function groupSources(group,m,highlight=''){
  return `${checkoutSummary(group,m)}<div class="pairBody grouped">
    <div class="groupColumn">${group.wallets.map(w=>`<button type="button" data-action="detail" data-id="${w.id}" class="groupItem${w.id===highlight?' selected':''}">${sourceRecord(w,m,!!highlight)}</button>`).join('')}</div>
    <span class="together">${i('Link2',21)}</span>
    <div class="groupColumn">${group.banks.map(b=>sourceRecord(b,m,!!highlight)).join('')}</div>
  </div>`;
}
function pairCard(p,m,tab) {
  if(p.group)return `<section class="card pairCard groupCard">
    <div class="pairTitle"><span class="tag good">${p.group.combined?'合并付款':'按组合并'} · ${p.group.wallets.length} 笔</span><span>${h(p.proof)}</span></div>
    ${groupSources(p.group,m)}
    <div class="pairFoot"><small>点击平台消费可查看详情。右侧仅作整组凭据。</small>
      ${btn('apartGroup','撤销整组合并','Split','btn push',`data-id="${p.wallet.id}"`)}</div></section>`;
  const merged=tab==='links',separate=tab==='apart';
  const attrs=`data-wallet="${p.wallet.id}" data-bank="${p.bank.id}"`;
  const heading=merged?p.manual?'手动合并':p.viaCard?'按卡尾号自动合并':'自动合并':separate?'分开计算':'疑似同一笔';
  return `<section class="card pairCard" data-rowkey="${p.wallet.id}">
    <div class="pairTitle"><span class="tag ${merged?'good':separate?'':'amber'}">${heading}</span><span>${h(p.proof)}</span></div>
    <div class="pairBody">
      ${sourceRecord(p.wallet,m)}
      <span class="together">${i(merged?'Link2':separate?'Link2Off':'ArrowLeftRight',21)}</span>
      ${sourceRecord(p.bank,m)}
    </div>
    <div class="pairFoot">
      ${merged?btn('detail','查看归类','ReceiptText','link',`data-id="${p.wallet.id}"`):''}
      <div class="actions push">
      ${merged?btn('apart','撤销合并','Split','btn',attrs):
        separate?btn('resetPair','重新判断','RotateCcw','btn',attrs)+(!m.book.linkedById.has(p.wallet.id)&&!m.book.linkedById.has(p.bank.id)?btn('join','确认合并','GitMerge','btn primary',attrs):''):
        btn('apart','分开计算','Split','btn',attrs)+btn('join','确认合并','GitMerge','btn primary',attrs)}
      </div>
    </div></section>`;
}
function flagCard(r,m){
  if(isBank(r)&&m.book.hints.has(r.id))return checkoutFlag(m,r);
  const transfer=r.returnCandidate;
  return `<section class="card flagCard ${transfer?'incomingReview':''}" aria-label="${h(r.attention)}">
    ${transfer?'':`<div class="pairTitle"><span class="tag amber">确认归类</span><span>${h(r.attention)}</span></div>`}
    <div class="flagBody">${catIcon(r.category)}<div class="clip"><strong class="flagName"><span>${h(r.peer)}</span>${transfer?`<span class="tag returnTag" title="${h(r.attention)}">核对转入</span>`:''}</strong><small>${r.day} · ${sources[r.source]} · ${h(r.desc||r.type)}</small></div>
      ${amountLabel(r,m)}
      <div class="actions push">${btn('detail','调整归类','PenLine',r.returnCandidate?'link':'btn',`data-id="${r.id}"`)}
        ${r.funding?.collision?'':btn('check','确认'+kinds[r.kind],'Check',r.returnCandidate?'btn':'btn primary',`data-id="${r.id}"`)}
        ${r.returnCandidate?btn('repay','关联垫付','Link2','btn primary',`data-id="${r.id}"`):''}</div>
    </div></section>`;
}
export function reviewItems(m,tab){
  if(tab==='repaid')return m.totals.reimbursements;
  if(tab==='links')return m.totals.links;
  if(tab==='apart')return m.book.rejected.filter(p=>within(p.wallet.day,m.month,m.span)||within(p.bank.day,m.month,m.span));
  const combined=r=>isBank(r)&&m.book.hints.has(r.id);
  return [...m.totals.flags.filter(combined),...m.totals.flags.filter(r=>r.returnCandidate),...m.totals.pending,...m.totals.flags.filter(r=>!r.returnCandidate&&!combined(r))];
}
export function review(m){
  const active=m.reviewTab;
  const tabs=Object.entries({pending:'待核对',repaid:'垫付记录',links:'已合并',apart:'已分开'}).map(([key,text])=>
    btn('reviewTab',text+' <b>'+reviewItems(m,key).length+'</b>','',active===key?'on':'',`data-tab="${key}" aria-pressed="${active===key}"`)).join('');
  const intro={
    pending:(m.totals.flags.some(r=>isBank(r)&&m.book.hints.has(r.id))?'一笔扣款对应多个订单时，先核对合并付款。':'')+'亲友转回的垫付款选「关联垫付」，普通收款选「确认收入」。'+(m.totals.pending.length?'疑似重复的记录暂时分开算。':''),
    repaid:'显示原消费或转回款在本期的关联。按原消费月份抵扣，已抵扣的部分不再计为收入。',
    links:'每笔消费只计一次，银行记录保留作凭据。无法逐笔对应时按组显示，可撤销合并。',
    apart:'这里保留你确认分开的记录。选择重新判断后，系统会再次检查这两条流水。'
  };
  const transfers=m.totals.flags.filter(r=>r.returnCandidate);
  const inferred=m.totals.links.filter(p=>p.viaCard||!p.manual&&p.proof.includes('付款卡尾号一致'));
  const only=active==='pending'&&m.filterReview, byCard=active==='links'&&m.filterReview;
  const toggle=(action,enabled,label,reset)=>btn(action,enabled?reset:label,enabled?'FilterX':'Filter',
    'btn subtle'+(enabled?' activeFilter':''),`aria-pressed="${enabled}"`);
  let filterButton='';
  if(active==='pending'&&(only||transfers.length>0&&m.totals.reviewCount>transfers.length)){
    filterButton=toggle('onlyReturns',only,'只看转入 · '+transfers.length,'查看全部待核对');
  }else if(active==='links'&&(byCard||inferred.length)){
    filterButton=toggle('onlyByCard',byCard,'按卡尾号匹配 · '+inferred.length,'查看全部合并');
  }
  const items=(only?transfers:byCard?inferred:reviewItems(m,active)).filter(p=>!p.group||p.wallet===p.group.wallets[0]);
  const alternative=m.book.entries.find(e=>e.attention&&!within(e.day,m.month,m.span))?.day.slice(0,7)||
    m.book.pending.find(p=>!within(p.wallet.day,m.month,m.span)&&!within(p.bank.day,m.month,m.span))?.wallet.day.slice(0,7);
  const empty=byCard?blank('CheckCheck','没有按卡尾号匹配的记录','可切回全部合并记录查看其他交易。'):only?blank('CheckCheck','本期转入已核对完',m.totals.reviewCount?'还有 '+m.totals.reviewCount+' 项其他记录待核对。':'本期已经没有待核对项。'):
    active==='repaid'?blank('HandCoins','本期还没有垫付记录','比如你先付 200 元，朋友转回 80 元。确认关联后，你实际承担 120 元。',btn('repay','选择转入记录','Plus','btn primary')):
    active==='pending'?blank('CheckCheck','此时段没有待核对项',alternative?'其他月份还去核对。':'可在“已合并”里复查每组流水。',alternative?btn('jumpMonth','查看 '+alternative,'ArrowRight','btn',`data-value="${alternative}"`):btn('allRows','浏览收支明细','Rows3')):
    blank('GitMerge',active==='links'?'本期还没有合并记录':'本期没有分开记录','系统会在这里保留对应的核对结果。');
  return `<div class="reviewHeader"><div class="tabs" role="group" aria-label="核对状态">${tabs}</div><p class="reviewGuide"><span>${only?'当前只显示可能涉及垫付的转入。确认收入或关联原消费后，这笔就会移出待核对。':byCard?'这些扣款依据双方卡尾号或同尾号的可靠匹配记录，并结合日期、金额和银行摘要合并。可以撤销。':intro[active]}</span>${filterButton}
    ${active==='repaid'&&items.length?btn('repay','新增关联','Plus','btn subtle'):''}</p></div>
  <div class="stack">${items.length?paged(items,m.reviewPage,list=>list.map(r=>active==='repaid'?repayCard(r,m):r.wallet?pairCard(r,m,active):flagCard(r,m)).join(''),'reviewPage',12):'<div class="card">'+empty+'</div>'}</div>`;
}
