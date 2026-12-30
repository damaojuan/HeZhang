import {locationName,defaultLocation,mac} from './platform.js';
import {btn,tool,guideCards,sourceMark,sourceText,options,blank,money} from './components.js';
import {escapeText as h,sources,sum} from './values.js';
import {icon as i} from './icons.js';
import {fileSources,importAccounts} from './accounts-view.js';
import {isBank,compactName} from './accounts.js';

function batchFunding(b,m){
  if(!isBank(b))return '';
  const names=new Set();
  for(const r of b.rows){
    const c=m.book.byId.get(r.id)?.funding;
    names.add(c?.tail?compactName(c):'未分卡');
  }
  return names.size?' · '+h([...names].slice(0,3).join('、'))+(names.size>3?' 等 '+names.size+' 张':''):'';
}
import {coveragePanel,comparisonPanel,periodLine} from './coverage-view.js';
import {intakePanel,picturePanel,conflictsPanel} from './intake.js';
const countStr=b=>b.rows.length+' 条';
export function rangeOf(rows) {
  if(!rows.length) return '无记录';
  const dates=rows.map(r=>r.day).sort();
  return dates[0]===dates.at(-1)?dates[0]:dates[0]+' 至 '+dates.at(-1);
}
export function fileStatus(b){
  return `${b.warnings.map(t=>'<p class="warn-text">'+h(t)+'</p>').join('')}
  ${b.issueCount?`<details class="issues"><summary>有 ${b.issueCount} 处异常，请核对</summary>
    <div>${b.issues.map(t=>`<p>${h(t.place)}　${h(t.reason)}</p>`).join('')}${b.issueCount>b.issues.length?'<p>仅显示前 200 项</p>':''}</div></details>`:''}`;
}
const fileHead=(b,action='',fund='')=>`<div class="batchHead">${sourceMark(b.source)}<div class="clip"><strong title="${h(b.name)}">${h(b.name)}</strong>
  <small>${sources[b.source]}${fund}　${rangeOf(b.rows)}</small></div>${action}</div>`;
export function imports(m){
  if(m.demo) return `<section class="card">${blank('FlaskConical','当前是演示账本','先退出演示，再把文件导入自己的账本。',btn('exitImport','返回并导入','ArrowLeft','btn primary'))}</section><div class="sectionTitle"><h2>如何获取账单</h2></div>${guideCards()}`;
  if(m.preview) return preview(m);
  if(m.scan) return picturePanel(m);
  const batches=m.ledger.batches.filter(b=>b.source!=='manual').slice().reverse();
  return `<div class="importChoices ${m.desktop?'hasWays':''}"><section class="card importCard">
    <div class="cardHeading"><h2>账单文件</h2>
    <label class="inline">账单来源<select id="sourceMode">${options(fileSources(m),m.sourceMode)}</select></label>
    </div>
    <button class="dropZone" data-action="choose">
      <span class="fileFan" aria-hidden="true">
        <span class="slip"><b></b></span><span class="slip"><b></b></span><span class="slip">${i('FileUp',24)}</span>
      </span>
      <strong>拖入账单，或<span>选择文件</span></strong>
      <p>可多选 ZIP、CSV、XLSX、分隔文本或银行文字版 PDF</p>
    </button>
    <div class="belowDrop">${i('ShieldCheck',16)} 本机预览，确认后入账。每个文件不超过 24 MB。</div>
  </section>${intakePanel(m)}</div>
  <div class="bankImportTip">${i('CreditCard',18)}<span>储蓄卡和信用卡按尾号匹配。没有尾号时，可在预览里指定银行卡。</span>${btn('guide','查看账单格式','FileText','link','data-source="bank"')}${btn('nav','管理银行卡','Settings2','link','data-to="accounts"')}</div>
  ${coveragePanel(m)}
  <div class="sectionTitle"><h2>如何获取账单</h2><span>建议选择相同时间段的全部交易</span></div>${guideCards()}
  <div class="sectionTitle"><h2 id="importHistory" tabindex="-1">导入历史 <small>${batches.length} 份</small></h2><span>只保留有新增记录的批次</span></div>
  <div class="card batchHistory">${batches.length?batches.map(b=>`<div class="batchRow">
    ${fileHead(b,`<div class="batchCount"><b>新增 ${countStr(b)}</b><small>${b.skipped?'重复 '+b.skipped+' 条 · ':''}${new Date(b.when).toLocaleDateString('zh-CN')} 导入</small></div>${tool('removeBatch','撤销此批导入','Trash2',`data-id="${b.id}"`)}`,batchFunding(b,m))}
    ${fileStatus(b)}</div>`).join(''):blank('Inbox','还没有导入记录','导入后可在此查看每批的条数和时间范围。')}</div>`;
}
export function previewNeedsCheck(preview) {
  return preview.errors.length>0||preview.results.some(r=>r.batch.issueCount||r.batch.warnings.length||r.file?.groups?.some(g=>g.confirmSign));
}
function sample(rows,m) {
  const rawOut=sum(rows,r=>r.flow==='out'?r.cents:0),rawIn=sum(rows,r=>r.flow==='in'?r.cents:0);
  return `<div class="sampleRows"><p>原始支出 <b>${money(rawOut,m)}</b>　原始收入 <b>${money(rawIn,m)}</b></p>
    <small>按原表收支方向加总，尚未剔除重复、内部转账或未完成交易。</small>
    <div class="sampleLine sampleHead"><span>交易日期</span><span>交易对方 / 摘要</span><span>原始方向</span><span>金额</span></div>${rows.slice(0,8).map(r=>`<div class="sampleLine"><span>${r.day}</span><span title="${h(r.peer||r.desc)}">${h(r.peer||r.desc)}</span><span>${({in:'收入',out:'支出',neutral:'不计'})[r.flow]}</span><b>${money(r.cents,m)}</b></div>`).join('')}<small>${rows.length>8?'仅预览前 8 条，':''}导入后可在收支明细查看。</small></div>`;
}
function olderImports(p,m){
  if(!p.legacy?.length)return '';
  return `<section class="card overlaps">
    <div class="cardHeading"><h2>与未指定银行卡的账单核对</h2></div>
    <p>旧账单没有尾号，以下流水与它的日期、金额及摘要一致。如果是同一张卡，可以跳过重叠记录，再到「支付方式」指定旧账单。</p>
    ${p.legacy.map(g=>`<div class="overlap"><div><b>银行卡尾号 ${g.tail} · ${g.rows.length} 条可能重复</b>
      <p>原账单　${h(g.name)}</p><p>${rangeOf(g.rows)}　合计 ${money(sum(g.rows),m)}</p></div>
      <select aria-label="未分卡账单核对" data-overlap="${g.key}">${options({'':'请选择是否同一张卡',skip:'同一张卡，跳过重叠流水',keep:'不同的卡，分别计算'},g.choice)}</select></div>`).join('')}
  </section>`;
}
function preview(m){
  const p=m.preview;
  const n=sum(p.batches,b=>b.rows.length),repeat=sum(p.results,r=>r.duplicateRows.length);
  const updates=p.supplemented?.length||0,extra=p.continuity?.supplemental||0,changes=n||updates||extra;
  const onlyDates=!n&&!updates&&extra;
  const err=p.errors.map(o=>`<div class="card fileError">${i('CircleAlert')}<div><strong>${h(o.name)}</strong><p>${h(o.message)}</p></div></div>`).join('');
  const files=p.results.map(({batch:b,file},index)=>`<section class="card fileBlock">
    ${fileHead({...b,rows:file.rows},`<div class="batchCount"><b>新增 ${countStr(b)}</b><small>共 ${file.rows.length} 条，重复 ${b.skipped} 条</small></div>${m.scan?'':tool('dropFile','移除此文件','X',`data-index="${index}"`)}`)}
    ${m.scan?'':periodLine(file,index)}
    ${importAccounts(file,m)}
    ${fileStatus(b)}
    <details class="sample"><summary>预览原始交易</summary>${sample(file.rows,m)}</details>
  </section>`).join('');
  const diff=p.summary;
  return `<div class="preview">
    <section class="card previewTop"><h2>确认导入</h2>
      <div class="previewNums">${[[n,'新增流水'],[repeat,'同来源重复'],[diff.links,'导入后已合并'],[diff.review,'导入后待核对']].map(([v,k])=>`<div><b>${v}</b><small>${k}</small></div>`).join('')}</div>
      <p>${onlyDates?'没有新增流水，确认后只补充 '+extra+' 个账单范围，不会重复入账。':changes?'合并数和待核对数包括账本内所有月份。请核对文件来源、日期范围和金额。':p.errors.length?'未读取到可新增的记录。':'没有新流水，重复记录不会再次入账。'}</p></section>
    ${comparisonPanel(p)}
    ${p.openGroups?`<p class="notice">${i('CircleAlert',17)}还有 ${p.openGroups} 组银行流水需要指定银行卡。确认前请核对消费方向、卡种与尾号。</p>`:''}
    ${olderImports(p,m)}${conflictsPanel(p,m)}<div class="stack">${err}${files}</div>
    <section class="card previewBottom">${changes&&previewNeedsCheck(p)?'<label class="check"><input type="checkbox" id="acceptWarnings">我已核对金额方向和提示，只导入已识别的交易</label>':''}
      <div class="actions push">${m.scan?btn('editPicture','返回修改','ArrowLeft'):''}${btn('cancelImport',changes?'取消':'返回导入') }${changes?btn('commitImport',n?'确认导入 '+n+' 条':updates?'确认补全付款卡':'仅保存账单范围','Check','btn primary',previewNeedsCheck(p)||p.unresolved?'disabled':''):''}</div>
    </section></div>`;
}
export function dataPage(m){
  const counts=m.book.raw.length;
  const lock=m.demo||!m.desktop;
  const sub=(icon,title,text,action)=>`<div class="dataLine"><div class="dataIcon">${i(icon,21)}</div><div><h3>${title}</h3><p>${text}</p></div>${action}</div>`;
  return `<section class="card dataOverview"><div class="cardHeading"><h2>${m.demo?'演示账本':'我的账本'}</h2>${i('ShieldCheck',21)}</div>
    <div class="dataStats"><div><b>${counts}</b><small>原始流水</small></div><div><b>${m.book.entries.length}</b><small>合并后记录</small></div><div><b>${m.book.links.length}</b><small>已合并银行流水</small></div><div><b>${new Set(m.book.raw.map(r=>r.day.slice(0,7))).size}</b><small>有记录的月份</small></div></div>
    <div class="footnote">${m.demo?'演示数据仅暂存在内存里，退出演示后不会保留。':'交易时间范围　'+rangeOf(m.book.raw)}</div>
  </section>
  ${lock?'':`<section class="card projectLocation"><div class="cardHeading"><h3>${locationName}</h3>${btn('folder',mac?'在访达中显示':'打开项目','FolderOpen','link','data-value="root"')}</div><p>${h(m.projectDir||defaultLocation)}</p>
    <div class="actions">${btn('folder','账单收件夹','Inbox','btn subtle','data-value="incoming"')}${btn('folder','加密备份','FileLock2','btn subtle','data-value="backups"')}${btn('folder','导出明细','FileText','btn subtle','data-value="exports"')}</div></section>`}
  <div class="sectionTitle"><h2>备份与恢复</h2></div>
  <section class="card settings">
    ${sub('FileLock2','创建加密备份','保存在 backups 文件夹。换电脑或重装系统前请另存一份到安全位置。',btn('backup','创建备份','Download','btn primary',lock||!counts&&!m.ledger.cards?.length?'disabled':''))}
    ${sub('ArchiveRestore','从独立备份恢复','选择 Windows 或 Mac 上创建的 .hzbook 文件，输入口令并核对条数后再替换当前账本。',btn('restore','选择备份','Upload','btn',lock?'disabled':''))}
    ${sub('RotateCcw','恢复上一次保存','每次写入时保留上一版，只可在原电脑的同一用户下恢复。',btn('previous','读取上一版','','btn',lock?'disabled':''))}
  </section>
  <div class="sectionTitle"><h2>隐私与文件</h2></div>
  <section class="card privacyInfo"><p>${i('ShieldCheck',18)}<span>账本保存在 <code>data</code> 文件夹，${mac?'由登录钥匙串保管本机加密密钥':'用当前 Windows 账户加密'}。能使用该登录会话的人也能打开应用。保护好电脑的登录密码，离开时请锁屏。</span></p>
  <p>${i('FileText',18)}<span>原始下载文件保持原样。导出明细存放在 <code>exports</code>，CSV 是明文。请勿公开账单、备份和导出文件。</span></p>
  <p>${i('CloudOff',18)}<span>合账本不连接银行、微信或支付宝，不提供云同步。支持人民币个人账单和多张储蓄卡、信用卡。银行卡只需登记后四位。</span></p></section>`;
}
