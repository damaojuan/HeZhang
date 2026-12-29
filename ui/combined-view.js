import {isBank,compactName} from './accounts.js';
import {amount,precise,dateIndex,escapeText as h,norm,sources,sum} from './values.js';
import {btn,money,sourceMark,options} from './components.js';
import {canCombine,compatibleOrder,combineOrders,otherMethod,proposedShares} from './combined.js';
import {icon as i} from './icons.js';

const $=id=>document.getElementById(id);
const drafts=new WeakMap();
const stamp=r=>r.day.slice(5).replace('-',' 月 ')+' 日'+(r.time?' '+r.time.slice(0,5):'');
const name=r=>r.peer||r.desc||r.type;
const shares=(e,cents,m)=>'用卡 '+money(cents,m)+(cents===e.cents?'':' ＋ '+(otherMethod(e)||'其他方式')+' '+money(e.cents-cents,m));
function hintLine(m,hint){
  const orders=hint.orders.map(p=>m.book.entryById.get(p.id));
  const first=orders[0];
  return sources[first.source]+' · '+stamp(first)+' · '+orders.length+' 笔，共 '+money(sum(orders),m);
}
export function checkoutEntry(m,e){
  if(!canCombine(e))return '';
  const hint=m.book.hints.get(e.id);
  if(!hint&&!isBank(e)&&!m.book.entries.some(b=>isBank(b)&&canCombine(b)&&compatibleOrder(b,e)))return '';
  const title=hint?'发现同一分钟支付的多笔订单':isBank(e)?'这笔扣款支付了多个订单？':'同一次付款还有其他订单？';
  const sub=hint?hintLine(m,hint):isBank(e)?'可多选支付宝或微信订单，保留各自分类。':'选择对应的银行扣款，再勾选同平台订单。';
  return `<button type="button" class="checkoutEntry${hint?' suggested':''}" data-action="checkout" data-id="${e.id}">
    ${i('GitMerge',19)}<span><b>${title}</b><small>${sub}</small></span>
    <strong>合并多笔订单 ${i('ChevronRight',15)}</strong></button>`;
}
export function checkoutFlag(m,e){
  const hint=m.book.hints.get(e.id);
  return `<section class="card flagCard checkoutFlag">
    <div class="pairTitle"><span class="tag amber">合并付款</span><span>${h(e.attention)}，确认前分开计算</span></div>
    <div class="flagBody">${sourceMark('cmb')}<div class="clip"><strong>${h(name(e))}</strong><small>${hintLine(m,hint)}</small></div>
      <b class="amount">−${money(e.cents,m)}</b>
      <div class="actions push">${btn('detail','详情','','link',`data-id="${e.id}"`)}
        ${btn('check','暂不合并','','btn',`data-id="${e.id}"`)}
        ${btn('checkout','合并多笔订单','GitMerge','btn primary',`data-id="${e.id}"`)}</div></div></section>`;
}
export function checkoutSummary(group,m){
  if(!group.combined)return '';
  const total=sum(group.wallets),card=group.banks[0].cents;
  const extra=group.combined.orders.map((p,j)=>[group.wallets[j],p.cents]).filter(([w,n])=>w.cents>n);
  return `<div class="checkoutSummary"><div><b>${group.wallets.length} 笔订单 · ${money(total,m)}</b><span>${h(compactName(group.banks[0].funding))} · 1 笔 ${money(card,m)}${extra.length?' ＋ '+(extra.length===1&&otherMethod(extra[0][0])||'其他方式')+' '+money(total-card,m):''}</span></div>
    ${extra.map(([w,n])=>`<small>${h(name(w))}　${shares(w,n,m)}</small>`).join('')}</div>`;
}

function pickBank(m,order,show){
  const gap=b=>Math.abs(dateIndex(b.day)-dateIndex(order.day));
  const banks=m.book.entries.filter(e=>isBank(e)&&compatibleOrder(e,order)&&canCombine(e)).sort((a,b)=>gap(a)-gap(b));
  show('选择银行扣款',`<p class="explanation">选择这次合并付款对应的银行记录。仅列出前后 7 天内尚未合并、未关联垫付的扣款。</p>
    <div class="checkoutBanks">${banks.map(b=>`<button type="button" data-action="checkout" data-id="${order.id}" data-bank="${b.id}">
      ${sourceMark(b.source)}<span class="clip"><strong>${h(name(b))}</strong><small>${h(compactName(b.funding))} · ${b.day} ${h(b.desc)}</small></span><b class="amount">${money(b.cents,m)}</b>${i('ChevronRight',16)}</button>`).join('')||'<p>没有可用的银行扣款。</p>'}</div>`,
    btn('detail','返回详情','','btn',`data-id="${order.id}"`),'wideModal');
}

function selected(d){
  return Array.from(d.ids,id=>d.rows.get(id));
}
function proposal(d){
  const list=selected(d),total=sum(list),gap=total-d.bank.cents;
  const guess=proposedShares(d.bank,list);
  const parts=list.map((o,j)=>{
    const value=d.edited.get(o.id)??precise(guess?.orders[j].cents??o.cents);
    const cents=amount(value);
    return {id:o.id,cents,value,invalid:!cents||cents<=0||cents>o.cents};
  });
  const assigned=sum(parts,p=>p.invalid?0:p.cents);
  const split=parts.filter(p=>!p.invalid&&p.cents<d.rows.get(p.id).cents);
  const diff=assigned-d.bank.cents;
  let error='';
  if(list.length<2)error='请至少选择两笔订单';
  else if(gap<0)error='还差 '+money(-gap)+'，请继续勾选订单';
  else if(parts.some(p=>p.invalid))error='银行卡付款须大于零，且不能超过订单金额';
  else if(diff)error='用卡分摊'+(diff>0?'多了 ':'还差 ')+money(Math.abs(diff))+'，请调整每笔用卡实付';
  const other=split.length===1&&otherMethod(d.rows.get(split[0].id))||'其他方式';
  return {list,total,gap,guess,parts,assigned,error,other};
}
function result(d){
  const p=proposal(d),count=p.list.length;
  $('checkoutCount').textContent='已选 '+count+' 笔';
  $('checkoutTotal').textContent=money(p.total);
  $('checkoutOther').textContent=p.gap>0?(p.error?'待分摊':p.other):p.gap<0?'还差':'差额';
  $('checkoutBalance').textContent=money(Math.abs(p.gap));
  $('checkoutBalance').className=p.error?'warn-text':'';
  const confirm=$('checkoutSave');
  confirm.disabled=!!p.error;
  confirm.textContent=d.preview?'确认合并 '+count+' 笔':'核对所选订单';
  $('checkoutStatus').textContent=p.error||'保留 '+count+' 笔消费，扣款不再重复计入支出';
  $('checkoutStatus').classList.toggle('invalid',!!p.error);
  const help=$('checkoutHelp');
  if(p.gap>0&&count>=2){
    const inferred=p.guess&&!d.edited.size;
    help.innerHTML=`<b>${inferred?'根据付款方式推算':'核对组合付款'}</b> ${p.error?'请填写每笔用卡实付，剩余部分计入其他支付。':
       '用卡 '+money(p.assigned)+' ＋ '+p.other+' '+money(p.gap)+'，共支出 '+money(p.total)+'。'}${inferred?'可修改下方金额。':'仅在差额由其他资金实际支付时合并。'}`;
  }else help.textContent=d.preview?'合并后只保留平台订单计入支出，银行流水保留作凭据。':'请选择同一次付款的订单，已合并和内部划转的记录不在列表中。';
  return p;
}
function resetShares(d){
  d.edited.clear();
  d.preview=false;
  d.page=0;
}
function rowMarkup(d,o,parts,split){
  const part=parts.get(o.id),on=!!part;
  const method=o.method||o.desc||o.type;
  return `<div class="checkoutOrder${on?' picked':''}">
    <label><input type="checkbox" data-order="${o.id}" ${on?'checked':''}>
      ${sourceMark(o.source,true)}<span class="clip"><strong title="${h(name(o))}">${h(name(o))}</strong>
        <small title="${h(method)}">${stamp(o)} · ${h(method)}</small></span>
      <b class="amount">${money(o.cents)}</b></label>
    ${split&&on?`<label class="checkoutPortion"><span>用卡实付</span><input inputmode="decimal" autocomplete="off" aria-label="${h(name(o))} 用卡实付（元）" data-share="${o.id}" maxlength="14" value="${h(part.value)}" aria-invalid="${part.invalid}"></label>`:''}</div>`;
}

function draw(d,keepScroll=false){
  const p=result(d);
  const parts=new Map(p.parts.map(part=>[part.id,part]));
  const filter=$('checkoutFilters'),list=$('checkoutList'),oldScroll=list.scrollTop;
  filter.hidden=d.preview;
  $('checkoutExpand').hidden=!d.preview;
  $('checkoutClear').hidden=d.preview||!d.ids.size;
  $('checkoutGuess').hidden=d.preview||!d.hint;
  $('checkoutHeading').textContent=d.preview?(d.hint&&d.ids.size===d.hint.orders.length&&d.hint.orders.every(o=>d.ids.has(o.id))?'同一分钟支付的订单':'核对所选订单'):'选择同一次付款的订单';
  const q=norm($('checkoutQuery').value).toLowerCase();
  const wide=$('checkoutDate').value==='week';
  const visible=d.preview?p.list:d.candidates.filter(o=>o.source===d.channel&&
    (wide||o.day===d.bank.day||d.ids.has(o.id))&&
    (!q||norm([name(o),o.desc,o.method,o.trade,o.category,o.day,precise(o.cents),o.time].join('|')).toLowerCase().includes(q)));
  const pageSize=20,more=visible.length>(d.page+1)*pageSize;
  const split=p.gap>0&&p.list.length>=2;
  $('checkoutCols').classList.toggle('split',split);
  $('checkoutCols').lastElementChild.hidden=!split;
  list.classList.toggle('split',split);
  const shown=d.preview?visible:visible.slice(0,(d.page+1)*pageSize);
  list.innerHTML=shown.map(o=>rowMarkup(d,o,parts,split)).join('')||
    '<p class="checkoutEmpty">没有符合条件的订单，可切换平台、扩大日期范围或清空搜索。</p>';
  if(more&&!d.preview)list.insertAdjacentHTML('beforeend','<button type="button" class="link checkoutMore" id="checkoutMore">显示更多订单</button>');
  if(keepScroll)list.scrollTop=oldScroll;
  else list.scrollTop=0;
}
function takeHint(d){
  d.ids=new Set(d.hint.orders.map(p=>p.id));
  d.channel=d.rows.get(d.hint.orders[0].id).source;
  $('checkoutSource').value=d.channel;
  resetShares(d);
  d.preview=true;
}
export function showCheckout(m,id,bankId,show){
  const anchor=m.book.entryById.get(id);
  if(!canCombine(anchor))throw Error('这笔记录已有合并、垫付或不属于可选支出。');
  if(m.hide){
    show('金额已隐藏','<p>合并多笔订单需要核对金额。请先在页面右上角显示金额，再打开合并。</p>',btn('close','知道了','','btn primary'),'compactModal');
    return;
  }
  const fromBank=isBank(anchor),hint=m.book.hints.get(id);
  if(!fromBank&&!bankId&&!hint)return pickBank(m,anchor,show);
  const bank=fromBank?anchor:m.book.entryById.get(bankId||hint.bank);
  if(!canCombine(bank)||!isBank(bank)||!fromBank&&!compatibleOrder(bank,anchor))throw Error('请重新选择银行扣款。');
  const gap=e=>Math.abs(dateIndex(e.day)-dateIndex(bank.day));
  const candidates=m.book.entries.filter(o=>compatibleOrder(bank,o)&&canCombine(o))
    .sort((a,b)=>gap(a)-gap(b)||Number(!a.method)-Number(!b.method));
  const channels=[...new Set(candidates.map(o=>o.source))];
  const channel=fromBank?channels[0]||'ali':anchor.source;
  const d={bank,anchor,candidates,rows:m.book.entryById,channel,hint:hint?.bank===bank.id?hint:null,
    ids:new Set(fromBank?[]:[id]),edited:new Map(),preview:false,page:0};
  const tabs=Object.fromEntries((channels.length?channels:['ali','wx']).map(s=>[s,sources[s]]));
  show('合并多笔订单',`<div id="checkout">
    <div class="checkoutBank">${sourceMark('cmb')}<span class="clip"><strong title="${h(name(bank))}">${h(name(bank))}</strong><small>${h(compactName(bank.funding))} · ${bank.day} ${h(bank.desc)}</small></span>
      <span class="right"><small>本次扣款</small><b>${money(bank.cents)}</b></span></div>
    <div class="checkoutHeading"><h3 id="checkoutHeading"></h3>
      <button type="button" id="checkoutGuess" class="link" hidden>恢复建议</button>
      <button type="button" id="checkoutClear" class="link" hidden>清空选择</button>
      <button type="button" id="checkoutExpand" class="link" hidden>${i('PenLine',15)}修改选择</button></div>
    <div id="checkoutFilters">
      <select id="checkoutSource" aria-label="支付平台">${options(tabs,channel)}</select>
      <select id="checkoutDate" aria-label="订单日期">${options({day:'扣款当天',week:'前后 7 天'},(!fromBank&&anchor.day!==bank.day||!candidates.some(o=>o.day===bank.day&&o.source===channel))?'week':'day')}</select>
      <input type="search" id="checkoutQuery" placeholder="搜索商户、金额或时间" aria-label="搜索候选订单" autocomplete="off" maxlength="100">
    </div>
    <p id="checkoutHelp"></p>
    <div id="checkoutCols"><span>平台订单</span><span>订单金额</span><span>用卡实付（元）</span></div>
    <div id="checkoutList"></div>
    <div class="checkoutMath" aria-live="polite">
      <div><small id="checkoutCount"></small><b id="checkoutTotal"></b></div>
      <div><small>银行扣款</small><b>${money(bank.cents)}</b></div>
      <div><small id="checkoutOther"></small><b id="checkoutBalance"></b></div>
    </div></div>`,
    `<span id="checkoutStatus" role="status"></span>`+btn('detail','返回','','btn',`data-id="${id}"`)+
    btn('saveCheckout','确认合并','', 'btn primary','id="checkoutSave" disabled'),'checkoutDialog',()=>{document.title='合账本';});
  document.title='合账本 · 合并多笔订单';
  const root=$('checkout');
  drafts.set(root,d);
  if(d.hint)takeHint(d);
  draw(d);
  root.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button)return;
    switch(button.id){
      case 'checkoutMore':d.page++;draw(d,true);break;
      case 'checkoutExpand':d.preview=false;draw(d);break;
      case 'checkoutGuess':takeHint(d);draw(d);break;
      case 'checkoutClear':d.ids.clear();resetShares(d);draw(d);break;
    }
  });
  root.addEventListener('change',event=>{
    const el=event.target;
    if(el.dataset.order){
      const id=el.dataset.order;
      if(el.checked)d.ids.add(id);else d.ids.delete(id);
      d.preview=false;d.edited.clear();
      draw(d,true);
      root.querySelector('[data-order="'+id+'"]')?.focus({preventScroll:true});
    }else if(el.id==='checkoutSource'){
      d.channel=el.value;d.ids.clear();resetShares(d);draw(d);
    }else if(el.id==='checkoutDate'){d.page=0;draw(d);}
  });
  root.addEventListener('input',event=>{
    const el=event.target;
    if(el.id==='checkoutQuery'){d.page=0;draw(d);}
    if(el.dataset.share){
      d.edited.set(el.dataset.share,el.value);
      const p=result(d);
      el.setAttribute('aria-invalid',String(p.parts.find(part=>part.id===el.dataset.share)?.invalid));
    }
  });
}
export function confirmedCheckout(m){
  const d=drafts.get($('checkout'));
  if(!d||d.rows!==m.book.entryById||m.hide)throw Error('明细已经变化，请重新选择订单。');
  const p=proposal(d);
  if(p.error)throw Error(p.error);
  const next=combineOrders(m.ledger,m.book,d.bank.id,p.parts);
  if(!d.preview){
    d.preview=true;
    draw(d);
    $('checkout').closest('.modalBody').scrollTop=0;
    return null;
  }
  return {next,count:p.list.length};
}
