import {mac,shortcut,defaultLocation} from './platform.js';
import {btn,tool,sourceMark,options,blank,money} from './components.js';
import {escapeText as h,kinds,showMoney,amount} from './values.js';
import {icon as i} from './icons.js';
import {pictureMethods} from './screen.js';
import {dialog,show} from './dialogs.js';

const $=id=>document.getElementById(id);
const MiB=1024*1024;
const sizeLabel=n=>n<1024?n+' B':n<MiB?Math.ceil(n/1024)+' KB':(n/MiB).toFixed(1)+' MB';
export function intakePanel(m){
  if(!m.desktop)return '';
  return `<div class="intakeGrid">
    <section class="card way captureWay">
      <div class="wayHeading"><span class="wayIcon">${i('ScanLine',22)}</span><h2>微信账单画面</h2></div>
      <p>${mac?'选择一张微信账单截图':'框选日期、商户和金额'}，或按 <kbd>${shortcut}</kbd> + <kbd>V</kbd> 粘贴截图。</p>
      <div class="actions">${btn('capture',mac?'选择截图':'框选画面','','btn')}${btn('pasteImage','粘贴截图','Copy','link')}</div>
    </section>
    <section class="card way">
      <div class="wayHeading"><span class="wayIcon folderIcon">${i('Inbox',22)}</span><h2>账单收件夹</h2>
        ${mac?btn('copyInbox','复制路径','Copy','link copyInbox'):''}</div>
      ${mac?`<code class="macInboxPath">${defaultLocation}/incoming</code>
      <p>在访达中放入账单，再点「读取收件夹」。</p>`:'<p>把账单放进 <code>incoming</code> 文件夹，再勾选要导入的文件。</p>'}
      <div class="actions">${btn('inbox','读取收件夹','','btn')}${btn('folder',mac?'在访达中打开':'打开文件夹','FolderOpen','link','data-value="incoming"'+(mac?' title="在访达中打开收件夹 (⇧⌘O)"':''))}</div>
    </section></div>`;
}

let activeFiles=[];
const validFile=f=>f.size>0&&f.size<=24*MiB;
export function openInbox({files,folder}){
  const sorted=files.slice().sort((a,b)=>b.modified.localeCompare(a.modified)||a.name.localeCompare(b.name));
  const allowed=sorted.filter(validFile);
  const chooseAll=allowed.length<=25&&allowed.reduce((n,f)=>n+f.size,0)<=100*MiB;
  const body=`<div class="folderPath">${i('FolderOpen',17)}<span>${h(folder)}</span>${btn('folder','打开','','link push','data-value="incoming"')}</div>
    ${sorted.length?`<div class="inboxTop"><label class="check"><input type="checkbox" id="allFiles" ${allowed.length?'':'disabled'}>全选可读文件</label>
      <small id="selectedSize" aria-live="polite"></small></div>
    <div class="inboxList">${sorted.map((f,j)=>`<label class="inboxRow">
      <input type="checkbox" class="pickFile" value="${j}" ${validFile(f)?chooseAll?'checked':'':'disabled'}>
      <span class="fileSymbol">${i(/\.pdf$/i.test(f.name)?'FileText':'FileSpreadsheet',20)}</span>
      <span class="clip"><strong title="${h(f.name)}">${h(f.name)}</strong><small>${h(f.modified.slice(0,16))}${validFile(f)?'':f.size?' · 超过 24 MB，暂不能读取':' · 空文件'}</small></span>
      <span>${sizeLabel(f.size)}</span></label>`).join('')}</div>`:
      blank('Inbox','收件夹里还没有账单','可放入 ZIP、CSV、XLSX、TSV、TXT 或文字版 PDF。放好后点「刷新」。')}
    <p class="footnote">只列出这一层的账单文件，按修改时间排序。原文件不会移动或删除。每次至多 25 份，合计不超过 100 MB。</p>`;
  show('账单收件夹',body,btn('refreshInbox','刷新','RefreshCw','btn inboxRefresh')+btn('close','取消')+btn('readInbox','预览所选文件','ArrowRight','btn primary'),'wideModal inboxDialog',()=>{activeFiles=[];});
  activeFiles=sorted;
  inboxSelection();
}
export function selectedFiles() {
  if(!dialog.open||!dialog.classList.contains('inboxDialog'))return [];
  return [...dialog.querySelectorAll('.pickFile:checked:not(:disabled)')].map(el=>activeFiles[Number(el.value)]).filter(Boolean);
}
export function inboxSelection(all=false){
  const select=$('allFiles'),go=dialog.querySelector('[data-action=readInbox]');
  if(!go)return;
  const items=[...dialog.querySelectorAll('.pickFile:not(:disabled)')];
  if(all&&select)items.forEach(e=>e.checked=select.checked);
  const files=selectedFiles(),n=files.length,size=files.reduce((s,f)=>s+f.size,0);
  if(select){select.checked=n>0&&n===items.length;select.indeterminate=n>0&&n<items.length;}
  go.disabled=!n||n>25||size>100*MiB;
  if($('selectedSize')) {
    $('selectedSize').textContent='已选 '+n+' 份 · '+sizeLabel(size)+(go.disabled&&n?'，请分批读取':'');
    $('selectedSize').classList.toggle('red',!!(n&&go.disabled));
  }
}
const peek=scan=>`<img class="scanImage" alt="本次微信账单画面，仅供核对" src="data:image/jpeg;base64,${scan.preview}">`;
export function zoomPicture(scan){
  show('核对微信账单原图',peek(scan),btn('close','返回核对','','btn primary'),'pictureZoom');
}
function pictureRow(r,n,cards){
  const attr=k=>`aria-label="第 ${n+1} 笔${k}"`;
  return `<div class="card scanRow" data-row="${n}">
    <div class="scanRowHead"><b>第 ${n+1} 笔</b>${r.notes.length?`<small class="scanNote">${h(r.notes.join(' · '))}</small>`:''}${tool('delPictureRow','移除第 '+(n+1)+' 笔','Trash2','data-index="'+n+'"')}</div>
    <div class="scanFields">
      <label class="scanPeer">交易对方<input name="peer" maxlength="100" required placeholder="请输入商户或用途" autocomplete="off" ${attr('交易对方')} value="${h(r.peer)}"></label>
      <label>金额（元）<input name="cost" autocomplete="off" inputmode="decimal" maxlength="14" required placeholder="0.00" ${attr('金额')} value="${h(r.cost)}"></label>
      <label>交易日期<input type="date" name="day" min="1990-01-01" max="2100-12-31" required ${attr('日期')} value="${h(r.day)}"></label>
      <label>时间（选填）<input type="time" step="1" name="time" ${attr('时间')} value="${h(r.time)}"></label>
      <label>收支类型<select name="kind" required ${attr('收支类型')}>${options({'':'请选择',...kinds},r.kind)}</select></label>
      <label class="scanMethod">支付方式<select name="method" ${attr('支付方式')}>${options(pictureMethods(cards,r.method),r.method)}</select></label>
    </div>
  </div>`;
}
export function picturePanel(m) {
  const scan=m.scan;
  return `<div class="scanTop">
    <div>${sourceMark('wx',true)}<h2>核对微信账单</h2><small>识别出 ${scan.count} 笔</small></div>
    ${btn('discardPicture','取消识别','X','btn subtle')}</div>
    <div class="scanLayout">
      <section class="card scanReference">
        <div class="cardHeading"><h3>原始画面</h3>${btn('zoomPicture','放大查看','Search','link')}</div>
        <button class="scanFrame" data-action="zoomPicture" aria-label="放大图片">${peek(scan)}</button>
        <p class="footnote">${i('ShieldCheck',15)} 只保留确认后的交易字段。图片不会写入账本。</p>
        <p class="scanHelp">请对照原图检查漏行、正负号、日期和金额。没有年份时参考账本月份，跨年请手动更正。看不到支付方式时可保留「未显示」。</p>
      </section>
      <form id="pictureForm" autocomplete="off">
        ${!scan.count?'<p class="scanEmpty">没有识别出明确金额。可对照原图补录，或取消后换一张清晰截图。</p>':''}
        ${scan.rows.map((r,n)=>pictureRow(r,n,m.ledger.cards)).join('')}
        ${btn('addPictureRow','补充一笔','Plus','btn scanAdd',scan.rows.length>=70?'disabled':'')}
      </form>
    </div>
    <section class="card scanFoot">
      <label class="check"><input type="checkbox" id="scanConfirmed">我已逐笔核对日期、金额和收支方向</label>
      <div class="actions"><small id="scanSummary"></small><button type="submit" form="pictureForm" class="btn primary" disabled>预览去重结果 ${i('ArrowRight',16)}</button></div>
    </section>`;
}

export function readDraft(){
  return [...document.querySelectorAll('.scanRow')].map(row=>Object.fromEntries(
    [...row.querySelectorAll('[name]')].map(el=>[el.name,el.value])));
}
export function updateDraft(scan,uncheck=true) {
  if(!scan||!$('pictureForm'))return;
  const draft=readDraft();
  let total=0;
  draft.forEach((v,j)=>{
    Object.assign(scan.rows[j],v);
    if(v.kind==='expense')total+=amount(v.cost)||0;
    if(v.kind==='refund')total-=amount(v.cost)||0;
  });
  $('scanSummary').textContent=draft.length+' 笔 · 净支出 '+showMoney(total);
  if(uncheck)$('scanConfirmed').checked=false;
  document.querySelector('[form=pictureForm]').disabled=!$('scanConfirmed').checked||!draft.length;
}
export function conflictsPanel(p,m){
  if(!p.conflicts?.length)return '';
  const left=p.conflicts.filter(c=>!c.choice).length;
  const tag=r=>h((r.capture?'画面':'账单')+' · '+(r.time?r.time.slice(0,5)+' ':'')+(r.peer||r.desc||'未显示商户')+(r.statementMethod||r.method?' · '+(r.statementMethod||r.method):''));
  return `<section class="card overlaps">
    <div class="cardHeading"><h2>与微信画面记录核对</h2><span>${left?'还需确认 '+left+' 笔':'已确认'}</span></div>
    <p>选「同一笔」保留已记交易。画面缺少付款卡时，可用微信账单补全银行和尾号。选「不同笔」保留两条。</p>
    ${p.supplemented?.length?`<p class="tipLine">确认后将补全 ${p.supplemented.length} 笔付款卡信息，原画面记录保留。</p>`:''}
    ${p.conflicts.map(({incoming:r,matches,choice},j)=>`<div class="overlap">
      <div><b>${h(r.day)}　${r.flow==='in'?'收':'支'} ${money(r.cents,m)}</b><p>本次${tag(r)}</p><p class="oldCapture">已记${tag(matches[0])}${matches.length>1?' 等 '+matches.length+' 笔':''}</p></div>
      <select data-overlap="${r.id}" aria-label="第 ${j+1} 笔重复核对">
        <option value="">请选择是否同一笔</option>
        ${matches.map(old=>`<option value="${old.id}" ${choice===old.id?'selected':''}>同一笔，保留已记${tag(old)}</option>`).join('')}
        <option value="keep" ${choice==='keep'?'selected':''}>不同笔，分别计算</option>
      </select></div>`).join('')}
    </section>`;
}

