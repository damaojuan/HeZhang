import {kinds,categories,today,sources,escapeText as h,precise,pad,within,periodWord} from './values.js';
import {btn,tool,catIcon,sourceMark,options,guidance,money,defaultDay,currentClock,amountLabel} from './components.js';
import {sourceRecord,groupSources} from './lists.js';
import {alternatePairs} from './match.js';
import {icon as i} from './icons.js';
import {repayDetail} from './repay-view.js';
import {cardOverview} from './card-view.js';
import {editFunding} from './accounts-view.js';
import {isBank} from './accounts.js';
import {checkoutEntry} from './combined-view.js';

export const dialog=document.getElementById('dialog');
let onExit;
export function dismiss() {
  if(!dialog.open) return;
  dialog.close();
  dialog.innerHTML='';
  if(onExit){const callback=onExit;onExit=null;callback();}
}
export function show(title,body,actions='',size='',closed=null) {
  dismiss();
  dialog.className=size;
  dialog.innerHTML=`<div class="modalHead"><h2 id="modalTitle">${title}</h2>${tool('close','关闭','X')}</div>
    <div class="modalBody">${body}</div><p role="alert" id="dialogError" hidden></p>
    ${actions?`<div class="modalFoot">${actions}</div>`:''}`;
  onExit=closed;
  dialog.showModal();
  dialog.querySelector('[autofocus]')?.focus();
}
export function dialogError(message) {
  const box=document.getElementById('dialogError');
  if(box) {box.hidden=false;box.textContent=message;}
}
export function ask(title,body,okText,action,attrs='',danger=false) {
  show(title,`<div class="explanation">${body}</div>`,btn('close','取消')+btn(action,okText,'','btn '+(danger?'danger':'primary'),attrs),'compactModal');
}
export function guide(key,local=false) {
  const g=guidance[key];
  const banking=key==='bank'||key==='credit';
  const sample=banking?`<div class="formatSample"><div class="cardHeading"><strong>表头与示例</strong>${local?btn('folder','打开模板文件夹','FolderOpen','link','data-value="cardTemplate"'):''}</div><code>交易日期,交易金额,收支方向,摘要,发卡行,卡种,卡号后四位<br>2026-11-02,35.20,支出,商户消费,建行,${key==='credit'?'信用卡':'储蓄卡'},0123</code>${local?'<p class="footnote">使用空白模板时，请先另存一份。每行一笔，金额填正数，另选收支方向。只填本人卡号后四位。</p>':''}</div>`:'';
  show(banking?g.name+'账单格式':g.name+'账单',`<div class="sourceGuide">${sourceMark(key)}<b>${g.kind}</b></div>
  <ol class="instructions">${g.steps.map(s=>'<li>'+s+'</li>').join('')}</ol>${sample}<div class="softBox">${g.note}</div>${banking?'':'<p class="footnote">入口名称可能随版本变化，以 App 实际显示为准。</p>'}`,
  btn('close','知道了')+btn('chooseSource','选择'+g.name+'文件','FolderOpen','btn primary',`data-source="${banking?'bank':key}"`));
}
export function rules() {
  show('如何计算每月收支',`<div class="how">
    <div class="softBox">净支出 = 去重后的支出 − 已收回的垫付 − 当月到账退款<br>结余 = 收入 − 净支出</div>
    <h3>一笔消费，可能有两条记录</h3>
    <p>例如微信付款 68 元，银行卡同步扣款 68 元。系统会核对金额、方向、日期、付款方式、银行摘要和可用的交易时间。证据充分且一一对应时，按微信消费算一次，保留银行记录备查。</p>
    <p>会优先核对实际付款卡的银行、卡种和尾号。如果银行只提供记账日，系统还会检查同日同额的商户、支付渠道和候选数量。多笔同额扣款缺少逐笔时间时，可按组去重并保留每笔消费。可在「已合并」中拆分。</p>
    <h3>银行卡和信用卡</h3>
    <p>「支付方式」可登记多张银行卡。微信和支付宝是支付渠道，卡是出资账户，不能把两者的金额相加。尾号重复时再核对银行和卡种，仍无法区分就由你指定。信用卡消费和退款计入对应银行卡，信用卡还款按内部转账处理。</p>
    <p>用卡排行默认看个人净支出，扣除本期退款与已收回的垫付。刷卡金额则只看付款原额。组合付款仅计卡支付的部分。时间范围以选中的月份为截止月，跨年时同样按自然月汇总。</p>
    <h3>一笔扣款支付多笔订单</h3>
    <p>在收支明细打开银行扣款，点「合并多笔订单」。同平台、同一分钟且付款方式和扣款能相互印证的订单，会给出建议，确认后才合并。也可从支付宝或微信订单选择银行扣款，勾选前后 7 天的同平台支出。</p>
    <p>组合付款时，银行卡实付合计须与银行扣款完全一致。若只有一笔还使用了余额宝等资金，可按差额推算并修改。差额必须是确实付出的其他资金。总账保留每笔订单的完整金额和分类，银行卡只统计用卡部分。可在任意一笔订单详情撤销整组。</p>
    <h3>亲友转回垫付的钱</h3>
    <p>你先付 200 元，之后家人转回 80 元。把这两笔关联后，消费当月实际承担 120 元，转回的 80 元不计收入。可以按人或按笔分摊，跨月也按原消费月抵扣。结余反映个人收支，不代表当月银行卡余额变化。</p>
    <h3>暂时不能确定怎么办</h3>
    <p>疑似重复先分开计算，直到你在对账中心确认。微信零钱、支付宝余额等明确由其他资金支付的记录不会自动匹配银行扣款。漏配的同向同额交易可在明细里手动关联，已合并的也可拆开。</p>
    <h3>退款和转账</h3>
    <p>按流水上的日期归月，跨月合并取支付平台日期。只在实际退款到账时冲减支出，原付款的退款标记不会再扣一次。只有退款标记时，请核查明细，必要时手记退款。</p>
    <h3>活钱理财与内部转账</h3>
    <p>朝朝宝转入、转出、申购和赎回的本金属于内部转账。比如微信消费 100 元，朝朝宝转出 100 元补足活期，再从银行卡扣款 100 元，银行卡付款和微信消费都会显示这 100 元，全月只花了 100 元。朝朝宝单列的收益和费用仍计入收支。</p>
    <p>「银行卡付款」按扣款原额统计，不扣除退款或亲友转回的垫付款。明确使用银行卡、暂时没有匹配银行扣款的平台消费单列为「仅平台标注」。有重复候选时，卡付款先按银行一侧计入。内部转账可以在明细中查看。</p>
    <p>自己的账户间充值、提现、还款等默认排除。给他人转账通常仍计收支，可手动修改。支出图表按退款前金额显示。已关闭交易不计入。</p>
    <h3>结果取决于导入范围</h3>
    <p>每条原始记录只在账本中保留一份。没有交易号时，用日期、方向、金额、余额或摘要等信息比对重复导入。「导入账单」按平台和银行卡分别检查日期范围。空档只提示可能遗漏，请核对原件，也可标记已确认没有流水的日期。</p>
  </div>`,btn('close','知道了','','btn primary'),'wideModal');
}
export function monthPicker(m,year=Number(m.month.slice(0,4))) {
  const months=new Set(m.book.raw.map(r=>r.day.slice(0,7)));
  const list=Array.from({length:12},(_,j)=>{
    const key=year+'-'+pad(j+1);
    return btn('jumpMonth',j+1+' 月','','monthCell '+(key===m.month?'selected ':'')+(months.has(key)?'hasData':''),`data-value="${key}"`);
  });
  show(m.span>1?'选择截止月份':'选择月份',`<div class="yearHead">${tool('year','上一年','ChevronLeft',`data-year="${year-1}" ${year<=1990?'disabled':''}`)}<b>${year} 年</b>${tool('year','下一年','ChevronRight',`data-year="${year+1}" ${year>=2100?'disabled':''}`)}</div>
    <div class="monthGrid">${list.join('')}</div>`,
    '<span class="footnote">圆点表示有流水</span>'+btn('jumpMonth','回到本月','','link push',`data-value="${today().slice(0,7)}"`),'compactModal');
}
export function showEstimate(items){
  const reasons=items.map(r=>`<div class="reasonRow">
    <span class="reasonIcon">${i(r.icon,18)}</span><div><h3>${h(r.title)}</h3>
    <p>${h(r.detail)}</p>${btn(r.action,h(r.link)+i('ArrowRight',15),'','link',r.tab?'data-tab="'+r.tab+'"':'')}</div></div>`).join('');
  show('为什么净支出是暂计？',`<div class="reasonList">${reasons}</div>`,btn('rules','查看计算规则','CircleHelp','link')+btn('close','知道了','','btn primary'));
}
export function coverageDialog(m) {
  const s=m.totals,rows=s.counts.filter(c=>c.source!=='manual'||c.count);
  const outside=m.book.links.filter(l=>within(l.bank.day,m.month,m.span)&&!within(l.wallet.day,m.month,m.span)).length;
  show(periodWord(m)+'账单来源',`${cardOverview(m,true)}
    <h3 class="accountingTitle">${m.span>1?'本期':'全月'}净支出按记账来源拆分</h3>
    <p class="explanation">已合并的消费记在微信、支付宝名下。“银行未合并部分”只列其余收支。</p>
    <div class="sourceStats"><div class="sourceStatsHead"><span>记账来源</span><span>计入净支出</span></div>
    ${rows.map(c=>`<div>${sourceMark(c.source)}<div><b>${c.source==='cmb'?('银行未合并部分'):sources[c.source]}　${c.source==='cmb'?s.entries.filter(e=>isBank(e)).length:c.count} 条</b>
      <small>${c.count?(c.source==='cmb'?'原账单 '+c.count+' 条 · ':'')+c.first+' 至 '+c.last:periodWord(m)+'未见流水'}</small></div>
      <strong class="numeric push">${c.count?money(c.net,m):'—'}</strong>
      ${c.count?btn('sourceNet',c.source==='cmb'?'仅看这部分':'查看明细','','link',`data-source="${c.source==='cmb'?'direct':c.source}"`):btn('goImport','补充账单','','link')}</div>`).join('')}
    <div class="sourceSum"><b>合计净支出</b><strong class="numeric push">${money(s.net,m)}</strong></div></div>
    <p class="footnote">日期为${periodWord(m)}读到的首末交易日，请对照原件检查导入范围。${outside?'有 '+outside+' 笔银行流水已合并到其他月份的支付记录。':''}${s.reviewCount?'待核对交易暂按当前归类计算。':''}</p>`,
    (m.demo?'':btn('goRanges','检查账单完整性','CalendarDays'))+btn('importHistory','查看导入历史','FolderOpen','btn'),'wideModal');
}
export function categoriesDialog(m) {
  const s=m.totals;
  show(periodWord(m)+'支出构成',`<p class="explanation">个人承担的支出（退款前） <b>${money(s.gross,m)}</b></p><div class="catList">${s.byCategory.map(c=>`<button data-action="filterCat" data-cat="${h(c.category)}">${catIcon(c.category)}${h(c.category)}<span>${m.hide?'':(100*c.cents/s.gross).toFixed(1)+'%'}</span>
  <b>${money(c.cents,m)}</b>${i('ChevronRight',16)}</button>`).join('')}</div>`);
}
export function catChoices(kind) {
  if(kind==='expense')return categories.slice(0,11);
  if(kind==='income')return ['其他收入','工资薪金'];
  return [kinds[kind]];
}
function classification(kind,cat,note=''){
  return `<div class="formGrid"><label>收支类型<select name="kind" id="editKind">${options(kinds,kind)}</select></label>
    <label>分类<select name="category" id="editCat">${options(catChoices(kind),cat)}</select></label></div>
    <label>备注<input type="text" maxlength="180" name="note" autocomplete="off" value="${h(note)}" placeholder="可选，如出差垫付"></label>`;
}
export function manual(m,row=null){
  show(row?'编辑手工记录':'记一笔',`<form id="manualForm" data-id="${row?.id||''}" class="form" autocomplete="off">
    <label>金额（元）<input name="cost" inputmode="decimal" value="${row?precise(row.cents):''}" maxlength="14" required placeholder="0.00" autofocus></label>
    <label>交易对方或用途<input name="peer" type="text" maxlength="100" value="${h(row?.peer)}" required placeholder="例如午餐"></label>
    <div class="formGrid"><label>日期<input type="date" min="1990-01-01" max="2100-12-31" name="day" required value="${row?.day||defaultDay(m.month)}"></label>
    <label>时间<input type="time" name="clock" value="${row?.time?.slice(0,5)||currentClock()}"></label></div>
    ${classification(row?.kind||'expense',row?.category||'其他支出',row?.note)}
    ${editFunding(m,row)}
    ${row?repayDetail(m,row):''}
    <p class="footnote">手工记录独立计算，不自动与导入账单合并。</p></form>`,
    (row?btn('deleteManual','删除','Trash2','link red',`data-id="${row.id}"`):'')+
    btn('close','取消','','btn push')+`<button class="btn primary" type="submit" form="manualForm" data-id="${row?.id||''}">保存</button>`);
}

export function detail(m,id) {
  const e=m.book.entries.find(r=>r.id===id||r.other?.id===id);
  if(!e) return;
  if(e.source==='manual') return manual(m,e);
  const edit=m.ledger.edits[e.id],pair=e.pair;
  const pairs=pair?[]:alternatePairs(m.book,e.id);
  const flag=m.book.hints.has(e.id)&&isBank(e)?'':[e.possible?'这笔交易可能重复，请到对账中心核对。':'',e.attention].filter(Boolean).join(' ');
  const pairBtns=pair?.group?btn('apartGroup','撤销整组合并','Link2Off','link',`data-id="${e.id}"`):pair?btn('apart','撤销合并','Link2Off','link',`data-bank="${pair.bank.id}" data-wallet="${pair.wallet.id}"`):
    pairs.length?btn('findPair','手动关联','Link2','link',`data-id="${e.id}"`):'';
  const batch=m.ledger.batches.find(b=>b.rows.some(r=>r.id===e.id));
  show('收支详情',`<div class="detailHero">${catIcon(e.category)}<div class="clip"><strong>${h(e.peer)}</strong><small>${h(e.why)}</small></div>${amountLabel(e,m)}</div>
    ${flag?`<div class="notice">${i('CircleAlert',16)}<span>${h(flag)}</span></div>`:''}
    <div class="subHead"><h3>${pair?.group?'同组原始流水':pair?'两条原始流水':'原始流水'}</h3>${pairBtns}</div>
    <div class="detailSources">${pair?.group?groupSources(pair.group,m,e.id):sourceRecord(e.primary,m,true)+(pair?sourceRecord(pair.bank,m,true):'')}</div>
    <div class="footnote">${pair?('已合并，'+h(pair.proof)+'。'):h(batch?.name)}</div>
    ${checkoutEntry(m,e)}
    ${repayDetail(m,e)}
    <form class="form" id="editForm" data-id="${e.id}">${editFunding(m,e)}${classification(e.kind,e.category,e.note)}</form>`,
    (edit?btn('resetEdit','恢复自动归类','','link',`data-id="${e.id}"`):'')+btn('close','取消','','btn push')+
    '<button class="btn primary" type="submit" form="editForm">确认并保存</button>','wideModal');
}
export function findPair(m,id){
  const row=m.book.byId.get(id);
  const pairs=alternatePairs(m.book,id);
  show('手动关联流水',`<p class="explanation">以下为前后 7 天内同方向、同金额的未合并流水。请先确认付款方式和交易对手一致。合并后以支付平台为准。</p>
    <div class="detailSources">${sourceRecord(row,m)}</div><div class="alternateList">${pairs.map(r=>{
      const [wallet,bank]=isBank(row)?[r,row]:[row,r];
      return `<div>${sourceRecord(r,m)}${btn('join','合并这笔','','btn',`data-wallet="${wallet.id}" data-bank="${bank.id}"`)}</div>`;
    }).join('')}</div>`,'','wideModal');
}
export function filePassword(invalid=false,type='PDF',name='') {
  const label=type==='PDF'?'PDF 打开口令':'ZIP 解压口令';
  return new Promise(resolve=>{
    show('打开加密 '+type,`<form id="pdfPassForm" class="form" autocomplete="off"><p><b>${h(name)}</b></p><p>只需此文件的口令。仅在本机解密，不保存口令。请勿输入银行登录密码、支付密码或验证码。</p>
      <label>${label}<input type="password" name="pass" autocomplete="new-password" required autofocus></label></form>`,
      btn('close','取消')+'<button type="submit" class="btn primary" form="pdfPassForm">打开</button>','compactModal',()=>resolve(null));
    if(invalid) dialogError('口令不正确或文件不完整，请核对文件口令。');
    document.getElementById('pdfPassForm').onsubmit=event=>{
      event.preventDefault();
      const el=event.target.elements.pass;
      resolve(el.value);el.value='';dismiss();
    };
  });
}
export function backupForm(restore=false) {
  show(restore?'读取独立备份':'创建加密备份',`<form class="form" id="backupForm" data-restore="${restore?1:0}" autocomplete="off">
    <p>${restore?'输入这份备份对应的口令。下一步核对备份信息，当前账本不会立即改变。':'加密文件将写入 backups 文件夹。请另设口令，忘记后无法恢复。'}</p>
    <label>备份口令<input type="password" required name="pass" maxlength="200" autocomplete="new-password" autofocus placeholder="${restore?'输入口令':'至少 10 个字符'}"></label>
    ${restore?'':'<label>再次输入<input type="password" name="again" required maxlength="200" autocomplete="new-password"></label>'}
    </form>`,btn('close','取消')+`<button type="submit" class="btn primary" form="backupForm">${restore?'读取备份':'保存到 backups'}</button>`,'compactModal');
}
