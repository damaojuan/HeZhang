import {btn,tool,blank,money,catIcon} from './components.js';
import {amount,precise,showMoney,escapeText as h,norm,sources,within,periodWord} from './values.js';
import {personalAmount,returnOptions} from './reimburse.js';
import {icon as i} from './icons.js';

const $=id=>document.getElementById(id);
const stamp=r=>r.day+(r.time?' '+r.time.slice(0,5):'');
const attrs=r=>`data-expense="${r.expense}" data-receipt="${r.receipt}"`;
const chip=(e,m,title,shown=e.cents)=>`<div class="payChip">
  ${catIcon(e.category)}<div class="clip"><small>${title} · ${stamp(e)} · ${sources[e.source]}</small>
  <strong title="${h(e.peer)}">${h(e.peer)}</strong></div><b class="numeric">${money(shown,m)}</b></div>`;

export function repayDetail(m,e){
  if(!e||!['income','expense'].includes(e.kind))return '';
  const outgoing=e.kind==='expense';
  const sides=m.book.reimbursements.filter(l=>l.expense===e.id||l.receipt===e.id);
  const left=personalAmount(e);
  const title=outgoing?'收到亲友转回的垫付款？':'这笔转入包含垫付款？';
  return `<div class="repayDetail">
    <div class="cardHeading"><div>${i('HandCoins',17)}<strong>${e.repaid?
      (outgoing?'实际承担 ':'计入收入 ')+money(left,m):title}</strong></div>
      ${left>0?btn('repay',e.repaid?'继续关联':outgoing?'关联转入':'关联垫付','Link2','link',`data-id="${e.id}"`):''}</div>
    ${sides.map(l=>{const other=outgoing?l.received:l.paid;
      return `<div class="paidLink"><span>${other.day}　${h(other.peer)}</span>
        <b>${money(l.cents,m)}</b>${btn('changeReturn','修改','','link',attrs(l))}${btn('removeReturn','解除','','link',attrs(l))}</div>`;
    }).join('')}
  </div>`;
}
export function repayCard(r,m){
  const e=r.paid,x=r.received;
  return `<section class="card pairCard repaidCard">
    <div class="pairTitle"><span class="tag good">已抵扣 ${money(r.cents,m)}</span><span>计入 ${e.day.slice(0,7)}，本笔消费实际承担 ${money(personalAmount(e),m)}</span></div>
    <div class="pairBody">
      <button class="returnSide" data-action="detail" data-id="${e.id}">${chip(e,m,'原支出')}</button>
      <span class="together">${i('ArrowLeft',21)}</span>
      <button class="returnSide" data-action="detail" data-id="${x.id}">${chip(x,m,'转回款')}</button>
    </div>
    <div class="pairFoot">
      ${personalAmount(e)>0?btn('repay','再关联一笔转入','Plus','link',`data-id="${e.id}"`):''}
      ${personalAmount(x)>0?btn('repay','分给另一笔消费','Plus','link',`data-id="${x.id}"`):''}
      <div class="actions push">${btn('removeReturn','解除关联','Link2Off','btn',attrs(r))}
      ${btn('changeReturn','修改金额','PenLine','btn',attrs(r))}</div>
    </div>
  </section>`;
}
const sideButton=(e,m,hint,action,extra)=>`<button class="repayChoice" type="button" data-action="${action}" ${extra}>
   ${catIcon(e.category)}
   <span class="clip"><strong>${h(e.peer)}${hint?`<em>${h(hint)}</em>`:''}</strong>
   <small>${stamp(e)} · ${sources[e.source]}${e.desc||e.note?' · '+h(e.note||e.desc):''}</small></span>
   <span class="right"><b>${money(personalAmount(e),m)}</b>${e.repaid?'<small>剩余可用</small>':''}</span>
   ${i('ChevronRight',17)}</button>`;
export function drawReturnOptions(m,p=1){
  const panel=$('returnOptions');
  if(!panel)return;
  const anchor=m.book.entryById.get(panel.dataset.id),q=$('returnSearch').value;
  const needExpense=anchor?.kind==='income';
  const label=needExpense?'原支出':'转回款';
  let list;
  if(anchor) list=returnOptions(m.book,anchor.id,q);
  else {
    const key=norm(q).toLowerCase();
    list=m.book.entries.filter(e=>e.kind==='income'&&personalAmount(e)>0&&(!key?
      within(e.day,m.month,m.span):norm([e.peer,e.day,e.desc,e.note,precise(e.cents),e.type].join('|')).toLowerCase().includes(key)))
      .sort((a,b)=>Number(b.returnCandidate)-Number(a.returnCandidate)).map(entry=>({entry,hint:entry.returnCandidate?'待核对':''}));
  }
  const pages=Math.max(1,Math.ceil(list.length/7)),page=Math.min(Math.max(p,1),pages);
  const rows=list.slice((page-1)*7,page*7);
  panel.innerHTML=rows.length?rows.map(({entry:e,hint})=>{
    if(!anchor)return sideButton(e,m,hint,'repay',`data-id="${e.id}"`);
    const data={expense:needExpense?e.id:anchor.id,receipt:needExpense?anchor.id:e.id};
    return sideButton(e,m,hint,'pickReturn',attrs(data)+` data-id="${anchor.id}"`);
  }).join('')+(pages>1?`<div class="optionPager">
    <small>共 ${list.length} 笔</small>
    ${tool('returnPage','上一页','ChevronLeft',`data-page="${page-1}" ${page===1?'disabled':''}`)}
    <span>${page} / ${pages}</span>
    ${tool('returnPage','下一页','ChevronRight',`data-page="${page+1}" ${page===pages?'disabled':''}`)}</div>`:''):
    blank('Search','没有找到可关联的'+label,q?'换个商户、日期或金额试试。':'已用完的记录不再列出。可先导入对应账单或用「记一笔」补录。');
  panel.closest('.modalBody').scrollTop=0;
}
export function selectReturn(m,id,show){
  const e=m.book.entryById.get(id);
  if(id&&!e)throw Error('这笔交易已变化，请刷新后再试。');
  if(e&&(!['expense','income'].includes(e.kind)||personalAmount(e)<=0))throw Error('这笔交易没有可抵扣金额。');
  const source=e?.kind==='income';
  const title=source?'选择你先付的消费':'选择亲友转回的款项';
  const guide=e?'按时间和金额列出候选，可以跨月搜索。选中后再确认抵扣金额。':'先选择一笔转入，再找到对应的消费。下方列出'+periodWord(m)+'转入，输入关键词可跨月查找。';
  show(title,`<div class="returnPicker"><div class="returnTop">
    ${e?chip(e,m,(source?'转入':'支出')+(e.repaid?'剩余可用':''),personalAmount(e)):''}
    <p>${guide}</p>
    <label class="search">${i('Search',17)}<input id="returnSearch" type="search" maxlength="100" placeholder="搜索商户、姓名、日期或金额" autocomplete="off" aria-label="搜索关联流水"></label></div>
    <div id="returnOptions" data-id="${e?.id||''}"></div></div>`,'','wideModal chooseReturn');
  drawReturnOptions(m);
}
export function returnForm(m,a,show){
  const e=m.book.entryById.get(a.expense),r=m.book.entryById.get(a.receipt);
  if(!e||!r||e.kind!=='expense'||r.kind!=='income')throw Error('请选择有效的支出和转入。');
  const old=m.book.reimbursements.find(x=>x.expense===e.id&&x.receipt===r.id);
  const paid=personalAmount(e)+(old?.cents||0),received=personalAmount(r)+(old?.cents||0);
  const limit=Math.min(paid,received);
  if(!limit)throw Error('可用金额不足，请先检查已有的关联。');
  const current=old?.cents||limit;
  show(old?'修改垫付金额':'确认收回垫付',`<form id="returnForm" class="form" autocomplete="off" ${attrs(a)}
      data-paid="${paid}" data-received="${received}" data-limit="${limit}" data-private="${m.hide?'1':'0'}">
      <div class="confirmSides">${chip(e,m,'原支出')}${chip(r,m,'转回款')}</div>
      ${r.day<e.day||r.day===e.day&&r.time&&e.time&&r.time<e.time?'<p class="warn-text">转入早于消费，请核对是否选对了流水。</p>':''}
      <label>本次抵扣金额（元）<input id="returnAmount" name="cost" inputmode="decimal" maxlength="14" required
        autofocus value="${m.hide?'':precise(current)}" placeholder="填写本次实际转回金额"></label>
      <small class="limitHint">最多可抵扣 ${money(limit,m)}。可以只抵扣一部分，也可以分次关联。</small>
      <div class="returnEffect">
        <div><span>这笔消费实际承担</span><b id="chargeLeft"></b></div>
        <div><span>这笔转入仍计收入</span><b id="incomeLeft"></b></div>
      </div>
      <p class="footnote">抵扣计入原消费月 ${e.day.slice(0,7)}，已抵扣部分不算 ${r.day.slice(0,7)} 的收入。原始流水保留，可在「垫付记录」修改或解除。</p></form>`,
    (a.id?btn('repay','重选流水','ArrowLeft','link',`data-id="${a.id}"`):'')+
    btn('close','取消','','btn push')+'<button type="submit" form="returnForm" class="btn primary">确认抵扣</button>','repayModal');
  updateReturnEffect();
}
export function updateReturnEffect(){
  const form=$('returnForm');
  if(!form)return;
  const cents=amount($('returnAmount').value);
  const ok=cents>0&&cents<=Number(form.dataset.limit);
  const out=n=>form.dataset.private==='1'?'¥ ••••':ok?showMoney(n-cents):'—';
  $('chargeLeft').textContent=out(Number(form.dataset.paid));
  $('incomeLeft').textContent=out(Number(form.dataset.received));
  if($('dialogError'))$('dialogError').hidden=true;
  const input=$('returnAmount');
  input.setCustomValidity(!input.value||ok?'':cents>Number(form.dataset.limit)?'金额超过了可抵扣上限。':'请填写大于零的有效金额。');
}

