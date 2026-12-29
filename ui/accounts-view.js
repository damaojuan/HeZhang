import {banks,isBank,isWallet,isCertain,cardTypes,hintFor,cardKey,labelCard,compactName,matchesCard,cardInUse} from './accounts.js';
import {money,btn,tool,options,sourceMark,blank} from './components.js';
import {icon as i} from './icons.js';
import {escapeText as h,periodWord} from './values.js';

const allCards=m=>m.ledger.cards||[];
const title=c=>c.nick||c.bank||'待确认银行卡';
const typeText=c=>cardTypes[c.type]||'银行卡';
const sub=c=>[c.nick?c.bank:'',typeText(c),c.tail?'•• '+c.tail:'未分卡',c.archived?'已停用':''].filter(Boolean).join(' · ');
const bankTones=new Map(Object.entries({'招商银行':'rose','中国建设银行':'indigo','中国工商银行':'coral','中国农业银行':'teal','交通银行':'indigo','中国银行':'rose','平安银行':'coral'}));
const cardTint=c=>{
  const n=Number(c.tail?.slice(-2)||0);
  return bankTones.get(c.bank)||['indigo','teal','rose','coral','plum'][n%5];
};
// Small illustrations stay clear of the chip and the card's last four digits.
const motifs={
  coral:'<g stroke="#fff5c9" stroke-width="2.4" stroke-linecap="round"><path d="M66 5v3m-12 2 2 2m20 0 2-2M49 20h3m28 0h3"/></g><circle cx="66" cy="21" r="10.5" fill="#ffdf73"/><path d="M61 20v1m10-1v1m-7 2q2 3 4 0" fill="none" stroke="#943e31" stroke-width="1.9" stroke-linecap="round"/>',
  teal:'<circle cx="71" cy="17" r="9" fill="#ffdf87"/><path fill="#d7f6e7" d="m32 38 21-24 9 10 6-4 20 18Z"/><path fill="#408672" d="m29 42 22-21 4 4 7-1 6 5 9-3 6 9 14 5v6Z"/><path d="m64 33 18-14 14 12v12H75Z" fill="#245950"/>',
  indigo:'<path d="M62 14q-4-2 0-6m8 6q-4-2 0-6" fill="none" stroke="#fff9e8" stroke-width="2.5" stroke-linecap="round"/><path d="M75 20c10-4 8 10-1 8" fill="none" stroke="#fff5d9" stroke-width="3"/><path d="M54 18h22q0 15-10 15h-3q-9 0-9-15Z" fill="#fff5d9"/><ellipse cx="65" cy="19" rx="9" ry="2" fill="#8b543e"/>',
  rose:'<path d="M67 35q-1-8 1-17M65 34q-9 1-12-7 10 0 12 7Z" fill="#b1e7d0" stroke="#b1e7d0" stroke-width="2"/><g fill="#fff6e5"><circle cx="68" cy="11" r="5"/><circle cx="75" cy="16" r="5"/><circle cx="73" cy="24" r="5"/><circle cx="63" cy="24" r="5"/><circle cx="61" cy="16" r="5"/></g><circle cx="68" cy="18" r="6" fill="#ffbf45"/>',
  plum:'<path fill="#ffdf83" d="M70 6a13 13 0 1 0 9 20A15 15 0 0 1 70 6Z"/><path fill="#fffbe3" d="m79 7 2 4 4 2-4 2-2 4-2-4-4-2 4-2Z"/>'
};
const walletThumb=c=>{
  const tint=cardTint(c);
  return `<span class="cardArt ${tint} ${c.archived?'archived':''}" aria-hidden="true"><svg viewBox="0 0 96 60" focusable="false">${motifs[tint]}<path fill="var(--shade1)" d="M0 42Q22 28 50 34T96 32V60H0Z"/></svg><em></em><b>${h(c.tail||'••••')}</b></span>`;
};
export function fundPicker(cards,current=''){
  return options({'':'未指定',...Object.fromEntries(cards.filter(c=>!c.archived||current===c.id).map(c=>[c.id,labelCard(c)]))},current);
}
export function fundFilters(m){
  const active=m.totals.card.ranking;
  const items=new Map(allCards(m).map(c=>[cardKey(c),c]));
  for(const c of [...m.all?.card?.ranking||[],...active])items.set(c.key,c);
  const pick=Array.from(items,([key,c])=>['fund:'+key,labelCard(c)]);
  return Object.fromEntries(pick);
}
export function fileSources(m){
  const cards=allCards(m).filter(c=>!c.archived);
  return {'':'自动识别',wx:'微信支付',ali:'支付宝',bank:'银行卡（储蓄卡 / 信用卡）',
    ...Object.fromEntries(cards.map(c=>['card:'+c.id,labelCard(c)]))};
}
export function accountRank(m){
  const card=m.totals.card;
  const paid=m.rank==='paid',metric=paid?'paid':'net';
  const rows=card.ranking.filter(c=>!paid||c.count).sort((a,b)=>b[metric]-a[metric]||b.paid-a.paid);
  const listed=rows.filter(c=>c.tail&&c.bank&&!c.collision);
  const other=rows.filter(c=>!listed.includes(c));
  const max=Math.max(1,...listed.map(c=>Math.abs(c[metric])));
  const tabs=[['net','个人净支出'],['paid','刷卡金额']].map(([id,name])=>btn('rankMode',name,'',metric===id?'chosen':'',
    `aria-pressed="${metric===id}" data-value="${id}"`)).join('');
  const items=listed.slice(0,m.rankAll?listed.length:4).map((c,j)=>{
    const width=m.hide?0:Math.abs(c[metric])/max*100;
    return `<button class="rankRow" data-tone="${cardTint(c)}" data-action="fundRows" data-value="${h(c.key)}" data-metric="${metric}" title="${h(labelCard(c))} · 查看明细">
      <span class="rankIndex">${j+1}</span>${walletThumb(c)}
      <span class="rankBody"><span class="rankTitle"><strong>${h(title(c))}</strong><small>${h(sub(c))}</small></span>
      <span class="fundTrack"><b class="${c[metric]<0?'negative':''}" style="width:${width}%"></b></span></span>
      <span class="rankMoney numeric">${money(c[metric],m)}<small>${c.count?c.count+(c.platform?' 笔 · 含平台标注':' 笔消费'):'本期退款'}</small></span>${i('ChevronRight',14)}</button>`;
  }).join('');
  const unknown=other.map(c=>btn('fundRows',h(c.bank||'银行卡')+'未分卡 '+money(c[metric],m)+i('ChevronRight',13),'','link',`data-value="${h(c.key)}" data-metric="${metric}"`)).join('');
  return `<section class="card accountRank">
    <div class="cardHeading"><h2>用卡排行</h2><div class="segment" role="group" aria-label="排行口径">${tabs}</div></div>
    <p class="rankNote">${paid?'按实际用卡金额，不扣退款和垫付回款。':'刷卡金额扣除退款和已收回垫付，信用卡还款不计支出。'}</p>
    ${items||`<div class="noCards">${i('WalletCards',24)}<span>${other.length?'有扣款尚未分到具体银行卡':'本期暂无可排行的银行卡消费'}</span></div>`}
    ${listed.length>4?btn('expandRank',m.rankAll?'收起':'查看全部 '+listed.length+' 张卡',m.rankAll?'ChevronUp':'ChevronDown','link showRanks'):''}
    <div class="rankFoot">${unknown||`<small>${card.provisional?'部分付款待核实':'同一笔付款只计算一次'}</small>`}
      ${btn('nav','管理银行卡','Settings2','link push','data-to="accounts"')}</div></section>`;
}
export function focusFund(m){
  const key=m.filter.source.slice(5);
  const c=m.totals.card.ranking.find(x=>x.key===key);
  const def=c||m.all.card.ranking.find(x=>x.key===key)||allCards(m).find(x=>cardKey(x)===key);
  if(!def)return '';
  const stat=(metric,label,value)=>btn('fundRows',`<small>${label}</small><strong class="numeric">${money(value,m)}</strong>`,'',
    'fundMetric '+((metric==='net'&&m.filter.cardPart==='net')||(metric==='paid'&&m.filter.kind==='expense')||(metric==='refund'&&m.filter.kind==='refund')?'selected':''),
    `data-value="${h(key)}" data-metric="${metric}"`);
  return `<section class="card fundFocus"><div class="cardIdentity">${walletThumb(def)}
    <div class="clip"><strong>${h(title(def))}</strong><small>${h(sub(def))}</small></div></div>
    <div class="fundMetrics">${stat('net','个人净支出',c?.net||0)}${stat('paid','刷卡金额',c?.paid||0)}
    ${stat('refund','退款',c?.refund||0)}<div class="fundMetric"><small>已收回垫付</small><strong>${money(c?.recovered||0,m)}</strong></div></div>
    ${btn('nav','管理银行卡','Settings2','link','data-to="accounts"')}</section>`;
}
function suggestions(m){
  const found=new Map();
  for(const r of m.book.raw){
    const c=r.funding;
    if(c&&!c.id&&c.bank&&c.tail&&!c.collision&&(isBank(r)||isWallet(r)&&['expense','refund'].includes(m.book.meta.get(r.id).kind)))found.set(c.key,c);
  }
  return Array.from(found.values());
}
export function accountPage(m){
  const cards=allCards(m);
  const active=cards.filter(c=>!c.archived),retired=cards.filter(c=>c.archived);
  const known=suggestions(m);
  const fixed=[['wx','微信支付'],['ali','支付宝']].map(([src,name])=>`<div class="fixedWay">${sourceMark(src)}
    <div><strong>${name}</strong><small>${m.book.raw.filter(r=>r.source===src).length} 条流水</small></div><span>固定</span></div>`).join('');
  const item=c=>{
    const key=cardKey(c),usage=m.all.card.ranking.find(r=>r.key===key);
    return `<div class="managedRow">
      <button class="cardIdentity" data-action="fundRows" data-value="${h(key)}" data-metric="net" title="${h(labelCard(c))} · 查看明细">
      ${walletThumb(c)}<span class="clip"><span class="identityName"><strong>${h(title(c))}</strong><span class="typeFlag ${c.type}">${h(typeText(c))}</span></span><small>${h([c.nick?c.bank:'','尾号 '+c.tail,c.archived?'已停用':''].filter(Boolean).join(' · '))}</small></span></button>
      <div class="cardUsage">${usage?.count?usage.count+' 笔消费':'暂无消费记录'}<small>所有月份</small></div>
      <div class="actions">${!c.archived&&m.desktop&&!m.demo?btn('bankImport','导入账单','Upload','btn subtle',`data-id="${c.id}"`):''}
        ${btn('editCard','编辑','PenLine','link',`data-id="${c.id}"`)}
        ${btn('toggleCard',c.archived?'启用':'停用',c.archived?'RotateCcw':'','link',`data-id="${c.id}"`)}
        ${!cardInUse(m.ledger,c.id)?tool('deleteCard','删除这张卡','Trash2',`data-id="${c.id}"`):''}</div>
    </div>`;
  };
  const unbound=m.ledger.batches.filter(b=>isBank(b)&&b.rows.some(r=>!r.cardId&&!m.book.byId.get(r.id)?.funding?.id));
  return `<div class="accountsPage">
    <div class="methodsTitle"><h2>支付平台</h2><span>支付渠道和出资银行卡分别显示，消费只记一次。</span></div>
    <div class="fixedWays">${fixed}</div>
    <div class="methodsTitle"><h2>我的银行卡 <small>${active.length} 张</small></h2><span>只需卡号后四位，资料保存在本机账本中。</span></div>
    <section class="card bankRegistry">${active.length?active.map(item).join(''):blank('CreditCard','添加第一张银行卡','支持不同银行的储蓄卡和信用卡。导入时可根据付款方式和尾号识别。',btn('newCard','添加银行卡','Plus','btn primary'))}</section>
    ${known.length?`<div class="methodsTitle"><h2>从账单发现</h2><span>请核对银行、尾号和卡种后添加。</span></div>
      <div class="detectedCards">${known.map((c,j)=>btn('suggestCard',h(labelCard(c)),'Plus','btn',`data-index="${j}"`)).join('')}</div>`:''}
    ${unbound.length?`<div class="methodsTitle"><h2>未指定银行卡的账单</h2><span>早期导入的账单可整份指定，无需重新导入。</span></div>
      <section class="card pendingBanks">${unbound.map(b=>`<div class="managedRow">
        <div class="clip"><strong>${h(b.name)}</strong><small>${b.rows.length} 条流水 · 银行卡</small></div>
        ${btn('bindBatch','指定银行卡','Link2','btn subtle',`data-id="${b.id}"`)}</div>`).join('')}</section>`:''}
    ${retired.length?`<details class="retired"><summary>已停用的银行卡（${retired.length}）</summary><div class="card bankRegistry">${retired.map(item).join('')}</div></details>`:''}
    <p class="helpTail">信用卡消费按消费日期记账。明确标注的信用卡还款按内部转账处理，手续费、年费和利息支出另计。停用后保留历史记录。</p></div>`;
}
export function editCard(m,attrs,show){
  const existing=attrs.id&&allCards(m).find(c=>c.id===attrs.id);
  const group=attrs.group&&m.preview?.results.flatMap(x=>x.file.groups).find(g=>g.key===attrs.group);
  const c=existing||group?.hint||(attrs.index!==undefined?suggestions(m)[Number(attrs.index)]:null)||{};
  const locked=existing&&cardInUse(m.ledger,existing.id);
  show(existing?'编辑银行卡':'添加银行卡',`<form id="accountForm" class="form" autocomplete="off" data-id="${existing?.id||''}" data-group="${group?.key||''}">
    <label>银行名称<input name="bank" list="bankNames" maxlength="30" value="${h(c.bank)}" required placeholder="选择或输入银行名称" ${locked?'readonly':'autofocus'}></label>
    <datalist id="bankNames">${banks.map(b=>`<option value="${h(b)}"></option>`).join('')}</datalist>
    <div class="formGrid"><label>卡种<select name="type" ${locked?'disabled':''}>${options(cardTypes,c.type||'debit')}</select></label>
      <label>卡号后四位<input name="tail" minlength="4" maxlength="4" pattern="[0-9]{4}" inputmode="numeric" placeholder="例如 0123" value="${h(c.tail)}" required ${locked?'readonly':''}></label></div>
    <label>卡片别名（可选）<input name="nick" maxlength="20" value="${h(c.nick)}" placeholder="例如 工资卡、日常消费卡"></label>
    <p class="footnote">${locked?'已有账单关联，银行、卡种和尾号已锁定。需要换卡可添加新卡。':'只填写后四位，不需要完整卡号、密码或验证码。'}${group?'本次添加会在确认导入后一起保存。':''}</p></form>`,
    btn('close','取消')+`<button class="btn primary" form="accountForm" type="submit">${group?'用于本次导入':existing?'保存修改':'保存银行卡'}</button>`);
}
export function bindDialog(m,id,show){
  const b=m.ledger.batches.find(x=>x.id===id);
  const cards=allCards(m).filter(c=>!c.archived&&b.rows.every(r=>matchesCard(hintFor(r,m.ledger.cards),c)&&(!r.cardId||r.cardId===c.id)));
  if(!cards.length){
    show('指定银行卡','<p>尚未添加符合这份账单银行、卡种和尾号的卡。请先添加，再回到这里指定。</p>',btn('close','返回')+btn('newCard','添加银行卡','Plus','btn primary'));
    return;
  }
  show('指定银行卡',`<form class="form" id="bindForm" data-id="${b.id}"><p>将「${h(b.name)}」的 ${b.rows.length} 条流水指定到同一张卡。请先确认整份账单都属于这张卡。</p>
    <label>对应银行卡<select name="cardId" required>${fundPicker(cards)}</select></label><p class="footnote">指定后将重新核对平台付款，您可以撤回本次操作。</p></form>`,
    btn('close','取消')+'<button class="btn primary" form="bindForm" type="submit">确认指定</button>');
}

export function importAccounts(file,m){
  if(file.detected?.length){
    return `<div class="detectedPayments"><strong>平台付款卡</strong>${file.detected.map(c=>
      `<span>${h(labelCard(c))} · ${c.count} 笔${c.collision?'（同尾号，入账后逐笔指定）':c.id?'':'（未登记）'}</span>`).join('')}</div>`;
  }
  return (file.groups||[]).map(g=>{
    const desc=[g.hint.bank||'银行未标注',cardTypes[g.hint.type]||'',g.hint.tail?'尾号 '+g.hint.tail:'未读到尾号'].filter(Boolean).join(' · ');
    const mapped=g.auto?'尾号已匹配':g.card?'已指定':g.legacy?'尚未分卡':g.mismatch?'与所选卡不符':g.eligible.length>1&&g.hint.tail?'尾号重复':'请选择银行卡';
    const values=Object.fromEntries(g.eligible.map(c=>[c.id,labelCard(c)+(c.archived?'（已停用）':'')]));
    return `<div class="importAccount ${g.required?'needsCard':''}">
      <div><b>${mapped}</b><span>${h(desc)} · ${g.rows.length} 条</span></div>
      <div class="bindInputs"><label>对应银行卡<select aria-label="对应银行卡" data-map-card="${g.key}">${options({'':g.legacy?'暂不指定，稍后分卡':'请选择银行卡',...values},g.card?.id||'')}</select></label>
      ${g.signed&&!g.legacy?`<label>金额规则${g.remembered?'（沿用上次）':''}<select aria-label="金额规则" data-map-sign="${g.key}">${options({minus:'负数为支出',plus:'正数为支出'},g.positive?'plus':'minus')}</select></label>`:''}
      ${btn('newCard','添加卡','Plus','link',`data-group="${g.key}"`)}</div>
      <small>${g.required?'请选择对应卡后再导入。':''}支出 ${money(g.payments,m)}　退款 ${money(g.refunds,m)}${g.incomes?'　收入 '+money(g.incomes,m):''}　内部转账 ${g.transfers} 笔${g.unclear?'　'+g.unclear+' 笔入账用途不明，暂不计收支，请到对账中心核对':''}</small>
      ${g.confirmSign?'<p class="warn-text">'+g.confirmSign+'</p>':''}
    </div>`;
  }).join('');
}
export function editFunding(m,e){
  if(!e||e.source==='manual'){
    const available=allCards(m);
    return available.length?`<label>付款银行卡（可选）<select name="cardId">${fundPicker(available,e?.funding?.id||'')}</select></label>`:'';
  }
  const c=e.funding,known=c&&c.bank&&c.tail;
  const info=known||isBank(e)||c?.id?`<div class="fundProof">${i('CreditCard',18)}<span>${h(c?labelCard(c):'银行卡未指定')}${e.pair?' · 银行已核对':c?.via==='tail'?' · 尾号识别':''}</span></div>`:'';
  if(!isWallet(e)||e.pair||!['expense','refund'].includes(e.kind)||!c||c.mixed)return info;
  const hint=hintFor(e,allCards(m));
  const manual=m.ledger.edits[e.id]?.cardId;
  const available=allCards(m).filter(x=>matchesCard(hint,x));
  if(!available.length||!manual&&c.id)return info;
  return info+`<label>实际付款卡<select name="cardId" ${c.collision?'required':''}>${fundPicker(available,manual||'')}</select></label>`;
}
