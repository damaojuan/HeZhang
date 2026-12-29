import {periodWord} from './values.js';
import {money,btn,sourceMark} from './components.js';
import {icon as i} from './icons.js';

const channels={wx:'微信支付',ali:'支付宝',cmb:'招行单列',manual:'手动指定'};
export const cardPartName={...channels,net:'消费与退款',statement:'有招行扣款',platform:'仅平台标注',sweeps:'朝朝宝划转'};
export function cardPaymentTitle(card){
  return card.provisional?'招行卡付款（暂计）':'招行卡付款';
}
export function cardOverview(m,modal=false){
  const c=m.totals.card;
  const combined=c.debits<c.statement.count;
  const active=modal?'':m.filter?.cardPart||'';
  const hasBankRows=m.totals.counts.some(r=>r.source==='cmb'&&r.count);
  const missing=!hasBankRows&&!c.statement.count;
  const limited=missing&&!c.count&&!c.refundCount;
  const note=limited?periodWord(m)+'还没有招行付款记录，导入账单后可核对。':
    missing?'未见'+periodWord(m)+'招行流水，暂按平台标注和手动指定的付款统计。':
    c.platform.count?`含 ${c.platform.count} 笔平台注明用卡、尚未匹配到银行扣款的支出。`:'';
  const piece=(key,text,cls,hint)=>`<button class="${cls}" data-action="cardPart" data-value="${key}"
    aria-pressed="${active===key}" title="${hint}">${text}</button>`;
  const evidence=(name,what)=>piece(name,`<span>${name==='statement'&&combined?'招行扣款 '+c.debits+' 笔':cardPartName[name]+' '+what.count+' 笔'}</span><b>${money(what.cents,m)}</b>`,'cardEvidence',
    name==='manual'?'只看手动指定银行卡的支出':name==='platform'?'只看付款方式写明招行卡、还没找到银行扣款的支出':'只看能在招行账单核对的支出');
  const lines=c.bySource.map(p=>piece(p.source,
    `${sourceMark(p.source,true)}<span>${channels[p.source]}<small>${p.count} 笔</small></span><b class="numeric">${money(p.cents,m)}</b>${i('ChevronRight',13)}`,
    'cardChannel',p.source==='cmb'?'只看单独记在招行的付款':'只看通过'+channels[p.source]+'使用招行卡的付款')).join('');
  const notes=[];
  if(c.refundCount)notes.push(`<button data-action="cardRefunds">退款 ${money(c.refund,m)}${c.platformRefunds?'（含平台标注）':''}${i('ChevronRight',13)}</button>`);
  if(c.recovered)notes.push(`<span>已收回垫付 ${money(c.recovered,m)}</span>`);
  if(notes.length)notes.push(`<span>${m.book?.multi?'银行卡合计净支出':'本卡个人净支出'} <b>${money(c.net,m)}</b></span>`);
  const markup=`<section class="cardFunding ${modal?'cardDialog':''}" aria-label="${periodWord(m)}招行卡付款">
    <div class="cardFundingTop">
      <div class="cardOverviewTotal">
        <div class="cardFundingTitle">${periodWord(m)}${cardPaymentTitle(c)}<span>${c.count} 笔${combined?'消费':''}</span></div>
        <button class="cardOriginal numeric" title="查看${periodWord(m)}所有招行卡付款" data-action="cardAll">${limited?'—':money(c.paid,m)}${i('ChevronRight',17)}</button>
        <div class="cardEvidenceList">${evidence('statement',c.statement)}${c.platform.count?evidence('platform',c.platform):''}${c.manual?.count?evidence('manual',c.manual):''}</div>
      </div>
      <div class="cardChannels">${lines}</div>
    </div>
    ${notes.length?`<div class="cardOffset">${notes.join('')}</div>`:''}
    <div class="cardFoot">
      <div>${note}${combined?'多笔订单合付时，只统计各笔招行实付。':''}${limited?'':'用卡消费已计入总账。'}${c.sweeps?`<button data-action="cardSweeps">${c.sweeps} 条朝朝宝划转不计收支${i('ChevronRight',13)}</button>`:limited?'':'本人账户间划转不计收支。'}${c.pending?`<br>另有 ${c.pending} 条平台记录存在重复候选，卡付款暂按银行一侧计算。`:''}</div>
      ${limited?btn('goImport','导入账单','Upload','link'):modal||m.filter?.kind!=='expense'||active||m.filter?.q||m.filter?.day||m.filter?.category?btn('sourceNet','查看全部付款'+i('ArrowRight',14),'','link','data-source="cmb"'):''}
    </div>
  </section>`;
  return m.book?.multi?markup.replaceAll('招行卡','银行卡').replaceAll('招行','银行'):markup;
}
export function directWarning(m){
  const html=`<div class="directNote">${i('CircleHelp',17)}<span>这里只列出未合并的招行流水。已与微信、支付宝合并的扣款不在这里。</span>
    ${btn('sourceNet','查看招行卡付款 '+money(m.totals.card.paid,m)+i('ChevronRight',14),'','link','data-source="cmb"')}</div>`;
  return m.book?.multi?html.replaceAll('招行卡','银行卡').replaceAll('招行','银行'):html;
}
