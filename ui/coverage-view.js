import {escapeText as h,sources} from './values.js';
import {compactName,labelCard,cardTypes} from './accounts.js';
import {btn,sourceMark} from './components.js';
import {icon as i} from './icons.js';
import {coverageHistory,filePeriod} from './coverage.js';
import {bounds,periodDays} from './period.js';

const basisText={header:'账单标注',manual:'手动指定',estimate:'按交易估算',quiet:'已确认无流水'};
const date=d=>d?`<time datetime="${d}">${d}</time>`:'—';
const span=p=>p.from===p.to?date(p.from):date(p.from)+' 至 '+date(p.to);
const badge=(text,tone='')=>`<span class="rangeBadge ${tone}">${tone==='warn'?i('CircleAlert',14):tone==='ok'?i('Check',14):''}${text}</span>`;
const accountName=a=>a.card?labelCard(a.card):sources[a.source];
const attrs=a=>`data-value="${h(a.key)}"`;
const daysText=n=>`${n} 天`;
const pendingText=n=>`可能遗漏 ${daysText(n)}`;
function source(a){
  const type=a.card?.type,mark=type==='credit'?'credit':a.source;
  const name=a.card?compactName(a.card):sources[a.source];
  const extra=a.card?[a.card.nick?a.card.bank:'',cardTypes[type]].filter(Boolean).join(' · '):'';
  return `<div class="rangeSource" title="${h(accountName(a))}">${sourceMark(mark,true)}<div><strong>${h(name)}</strong>${extra?'<small>'+h(extra)+'</small>':''}</div></div>`;
}
function gapList(gaps){
  if(!gaps.length)return '';
  return `<small>${span(gaps[0])}</small>`+(gaps.length>1?
    `<details class="rangeMore"><summary>另有 ${gaps.length-1} 段</summary>${gaps.slice(1).map(p=>'<small>'+span(p)+'</small>').join('')}</details>`:'');
}
function historyRow(a){
  const next=a.gaps[0]?.from||a.next;
  const note=a.days?'优先补导':a.repeat?'从当天再导一次':'';
  const status=a.days?badge(pendingText(a.days),'warn'):!a.last?badge('尚未导入'):
    a.uncertain?badge('有导入提示','warn'):a.estimated?badge('未见空档 · 估算'):badge('未发现空档','ok');
  const action=a.last?btn('rangeDetails','查看'+i('ChevronRight',15),'','link',attrs(a)+` aria-label="查看${h(accountName(a))}账单范围"`):'';
  return `<tr><th scope="row">${source(a)}</th><td>${date(a.last)}${a.last&&a.parts.filter(p=>p.to===a.last).every(p=>p.basis==='estimate')?'<small>估算</small>':''}</td>
    <td><strong>${date(next)}</strong>${note?'<small>'+note+'</small>':''}</td>
    <td>${status}${gapList(a.gaps)}</td><td>${action}</td></tr>`;
}
export function coveragePanel(m){
  const {list,unassigned}=coverageHistory(m.ledger);
  const pending=list.filter(a=>a.days).length,empty=!list.some(a=>a.last);
  return `<section class="card rangePanel" aria-labelledby="rangeTitle">
    <div class="rangeTitle"><h2 id="rangeTitle" tabindex="-1">账单完整性检查</h2>${pending?badge(pending+' 个来源有空档','warn'):''}</div>
    ${empty?'<p class="rangeHint">导入后，这里会分别记住微信、支付宝和每张银行卡的账单范围，提醒你下次从哪天开始导出。</p>':
    `<table class="rangeTable"><thead><tr><th>账单来源</th><th>上次截止</th><th>建议下次从</th><th>检查结果</th><th aria-label="查看详情"></th></tr></thead>
    <tbody>${list.map(historyRow).join('')}</tbody></table>
    <p class="rangeHint">${i('CalendarDays',16)}<span>无起止日时按交易估算。估算或当天未结束时，建议重导截止日。空档也可能只是没有交易。</span></p>`}
    ${unassigned?`<div class="rangePending">${unassigned} 份银行账单还未分卡，指定后才能按卡检查。${btn('nav','指定银行卡','','link','data-to="accounts"')}</div>`:''}
  </section>`;
}
function previewRow(a){
  const notes=[],badges=[];
  if(a.unassigned)badges.push(badge('未分卡，暂不检查','warn'));
  else{
    if(a.days)badges.push(badge(pendingText(a.days),'warn'));
    if(a.closed)badges.push(badge('本次补齐 '+daysText(a.closed),'ok'));
    if(a.overlap)badges.push(badge('重叠 '+daysText(a.overlap),'ok'));
    if(!badges.length)badges.push(a.previous?badge('日期连续','ok'):badge('首次导入'));
    if(a.internal)notes.push('所选文件之间有重叠');
    if(a.overlap||a.duplicate||a.internal)notes.push(a.duplicate?'自动跳过 '+a.duplicate+' 条重复流水':'未发现重复流水');
    if(a.estimated)notes.push('含估算日期');
    if(a.uncertain)notes.push('原账单有导入提示，请核对');
  }
  return `<tr><th scope="row">${source(a)}</th><td>${date(a.previous)}</td><td>${date(a.first)}
      ${a.spans.length>1?`<small>共 ${a.spans.length} 段</small>`:''}</td>
    <td><div class="rangeBadges">${badges.join('')}</div>${gapList(a.gaps)}${notes.length?'<small>'+notes.join(' · ')+'</small>':''}</td></tr>`;
}
export function comparisonPanel(p){
  const items=p.continuity?.comparisons||[];
  if(!items.length)return '';
  return `<section class="card rangePanel" aria-labelledby="rangeTitle">
    <div class="rangeTitle"><h2 id="rangeTitle">账单完整性检查</h2><span>确认导入后保存范围</span></div>
    <table class="rangeTable"><thead><tr><th>账单来源</th><th>上次截止</th><th>本次起始</th><th>检查结果</th></tr></thead>
    <tbody>${items.map(previewRow).join('')}</tbody></table>
    <p class="rangeHint">${i('CalendarDays',16)}<span>日期重叠时只跳过识别出的重复流水。${items.some(a=>a.days)?'空档也可能只是没有交易，可稍后补导或确认无流水。':''}${items.some(a=>a.estimated)?'缺少起止日时按首末笔交易估算，可在下方调整。':''}</span></p>
  </section>`;
}
export function periodLine(file,index){
  if(!file.rows.length||file.rows[0].capture)return '';
  const p=filePeriod(file);
  return `<div class="rangeFile"><span>账单范围　${span(p)}</span><small>${basisText[p.basis]}${p.partial?' · 截止日未满一天':''}</small>
    ${btn('editRange','调整日期','PenLine','link',`data-index="${index}"`)}</div>`;
}
export function rangeDetails(ledger,key,show){
  const a=coverageHistory(ledger).byKey.get(key);
  if(!a?.last)throw Error('找不到该来源的账单。');
  const gapRows=a.gaps.map(p=>`<div class="rangeItem">
    <div><b>${span(p)}</b><small>可能遗漏 ${daysText(periodDays(p))}，请核对后补导。</small></div>
    ${btn('quietRange','确认无流水','','link',attrs(a)+` data-from="${p.from}" data-to="${p.to}"`)}</div>`).join('');
  const parts=a.parts.map(p=>{
    const quiet=p.basis==='quiet';
    const label=quiet?'已确认无流水':(p.extra?'补充范围 · ':'')+basisText[p.basis]+(p.partial?' · 截止日未满一天':'');
    const action=p.extra?btn('removeRange',quiet?'撤销确认':'移除补充','','link',`data-id="${h(p.id)}"`):
      btn('editRange','调整日期','PenLine','link',attrs(a)+` data-anchor="${h(p.anchor)}"`);
    return `<div class="rangeItem"><div><b>${span(p)}</b>
      <small>${label}${!p.extra?' · '+h(p.name):''}${p.problem?' · 原账单有导入提示，请核对':''}</small></div>${action}</div>`;
  }).join('');
  show('账单范围',`<div class="rangeDetail">${source(a)}
    <p>${a.days?'建议先从 <b>'+date(a.gaps[0].from)+'</b> 补导。':''}继续导出新账单，可从 <b>${date(a.next)}</b> 开始。${a.repeat?'从截止日再导一次，可以覆盖当天后续的交易。':''}</p>
    ${gapRows?'<h3>待核对的空档</h3>'+gapRows:''}
    <h3>已记录范围</h3>${parts}
    <p class="footnote">只检查账单日期。没有交易的日子也可能落在空档里。调整范围或确认无流水不会修改收支，手记和截图不计入覆盖范围。</p>
  </div>`,btn('close','完成','','btn primary'),'wideModal');
}
export function editRange(m,data,show){
  const preview=data.index!==undefined;
  const file=preview?m.preview?.originals[+data.index]:null;
  const p=file?filePeriod(file):coverageHistory(m.ledger).byKey.get(data.value)?.parts.find(r=>!r.extra&&r.anchor===data.anchor);
  if(!p)throw Error('找不到该账单。');
  const b=file?bounds(file.rows):p.bounds;
  const target=file?`data-index="${+data.index}"`:`data-anchor="${h(p.anchor)}"`;
  const reset=file?.overridePeriod?btn('resetRange','恢复识别日期','','link',target):'';
  show('调整账单范围',`<form id="periodForm" class="form" ${target}>
    <p class="rangeFilename">${h(file?.name||p.name)}</p>
    <p>按导出时选择的起止日填写，包含首尾两天。${file?.rows&&m.preview.results[+data.index].file.groups?.length>1?'本次调整适用于文件里的所有银行卡。':''}</p>
    <div class="formGrid">
      <label>起始日期<input type="date" name="from" value="${p.from}" min="1990-01-01" max="${b.from}" required></label>
      <label>截止日期<input type="date" name="to" value="${p.to}" min="${b.to}" max="2100-12-31" required></label>
    </div>
    <p class="footnote">范围需包含已识别的交易（${span(b)}）。仅用于检查日期，不会增加或删除流水。</p>
  </form>`,reset+btn('close','取消')+`<button type="submit" form="periodForm" class="btn primary">${preview?'更新预览':'保存范围'}</button>`);
}
