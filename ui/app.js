import {mac,platformUser} from './platform.js';
import {today,monthAdd,amount,dateTime,parseTime,mask,escapeText as h,sources,kinds,within} from './values.js';
import {icon as i} from './icons.js';
import {emptyLedger,validate,addManual,setEdit,decide,splitGroup,withoutBatch} from './ledger.js';
import {reconcile,summarize} from './match.js';
import {demoLedger,demoMonth} from './demo.js';
import {snapshot,settle,bindLegend} from './motion.js';
import {desktop,writeTheme,loadLedger,saveLedger,writeBackup,decryptCopy,writeCsv} from './storage.js';
import {importFile} from './import.js';
import {accountPage,editCard,bindDialog} from './accounts-view.js';
import {buildPreview,rebuildPreview} from './bank-import.js';
import {correctPeriod,confirmQuiet,removeExtraPeriod} from './coverage.js';
import {bounds,userPeriod} from './period.js';
import {rangeDetails,editRange} from './coverage-view.js';
import {isBank,saveCard,changeCard,bindBatch} from './accounts.js';
import {assignReturn,removeReturn} from './reimburse.js';
import {showCheckout,confirmedCheckout} from './combined-view.js';
import {drawReturnOptions,selectReturn,returnForm,updateReturnEffect} from './repay-view.js';
import {displayFolder,locationPath,listInbox,loadInboxFile,takePicture,copyInboxPath} from './storage.js';
import {openInbox,selectedFiles,inboxSelection,zoomPicture,updateDraft,readDraft} from './intake.js';
import {pictureDraft,pictureFile,blankPictureRow} from './screen.js';
import {openZip} from './archives.js';
import {shell,btn,options,blank,money} from './components.js';
import {home,estimateReasons} from './dashboard.js';
import {ledgerList,review,cleanFilter,filtered,rowsPanel} from './lists.js';
import {imports,dataPage,rangeOf,previewNeedsCheck} from './files.js';
import {dialog,dismiss,show,dialogError,ask,guide,rules,monthPicker,coverageDialog,showEstimate,categoriesDialog,catChoices,manual,detail,findPair,filePassword,backupForm} from './dialogs.js';

const $=id=>document.getElementById(id);
bindLegend();
let savingTheme=false;
async function toggleTheme(){
  if(savingTheme)return;
  const root=document.documentElement, before=root.dataset.theme;
  const apply=theme=>{
    root.dataset.theme=theme;
    document.querySelector('.themeSwitch')?.setAttribute('aria-checked',String(theme==='dark'));
  };
  apply(before==='dark'?'light':'dark');
  if(!desktop)return;
  savingTheme=true;
  try{await writeTheme(root.dataset.theme);}
  catch(e){apply(before);throw e;}
  finally{savingTheme=false;}
}
const m={desktop,rank:'net',rankAll:false,span:1,longTrend:'months',page:'home',demo:false,month:today().slice(0,7),hide:false,filter:cleanFilter(),reviewTab:'pending',reviewPage:1,filterReview:false,
  trend:'cumulative',sourceMode:'',projectDir:'',preview:null,scan:null,ledger:emptyLedger(),failure:''};
let personal=m.ledger, personalMonth=m.month,personalSpan=1,restoring=null,backupFile=null,undo=null;
let busy=false,toastTimer, chosenSource='';
const views={home,list:ledgerList,review,accounts:accountPage,import:imports,data:dataPage};
function readMonth(){
  m.totals=summarize(m.book,m.month,m.span);
  m.alertFiles=m.ledger.batches.filter(b=>(b.issueCount||b.warnings.length)&&b.rows.some(r=>within(r.day,m.month,m.span))).length;
}
function useLedger(ledger){
  validate(ledger);
  m.ledger=ledger;
  m.book=reconcile(ledger);
  m.all=summarize(m.book,'');
  readMonth();
}
function latest(ledger) {
  let day='';
  for(const b of ledger.batches) for(const r of b.rows) if(r.day>day) day=r.day;
  return day.slice(0,7)||today().slice(0,7);
}
function switchMonth(month){
  if(!dateTime(month+'-01'))return;
  m.month=month;
  const {source,kind,cardPart}=m.filter;
  const keepAccount=m.page==='list'&&(source==='cmb'||source.startsWith('fund:'));
  m.filter=keepAccount?{...cleanFilter(),source,kind,cardPart}:cleanFilter();
  m.reviewPage=1;m.filterReview=false;readMonth();
}
function render(top=false) {
  const previous=document.querySelector('main')?.scrollTop||0, before=snapshot();
  if(m.failure){
    $('app').innerHTML=`<section class="fault card">${blank('ShieldAlert','未能读取本机账本',h(m.failure)+'<br>当前文件会保留。请检查原来的 '+platformUser+'，或选择下方的恢复方式。',`<div class="actions">${btn('previous','读取上一版','RotateCcw')}${btn('restore','从备份恢复','ArchiveRestore','btn primary')}</div>`)}</section>`;
    return;
  }
  $('app').innerHTML=shell(m,views[m.page](m));
  if(m.scan&&!m.preview)updateDraft(m.scan);
  if(!top)document.querySelector('main').scrollTop=previous;
  settle(before);
}
function navigate(page,reset=true){
  dismiss();m.page=page;
  if(reset) {m.filter=cleanFilter();m.reviewPage=1;m.reviewTab='pending';}
  if(page!=='import') {m.preview=null;m.scan=null;m.sourceMode='';}
  render(true);
}
function notify(message,allowUndo=false) {
  clearTimeout(toastTimer);
  const region=$('notifications');
  region.innerHTML=`<div class="toast${allowUndo?' canUndo':''}">${i('CircleCheck',17)}<span>${h(message)}</span>${allowUndo?btn('undo','撤回','','toastAction'):''}</div>`;
  toastTimer=setTimeout(()=>{region.innerHTML='';},allowUndo?8000:4600);
}
function errorMessage(error) {
  const msg=error?.message||String(error);
  return /[\u4e00-\u9fff]/.test(msg)?msg:'操作无法完成，请检查文件格式和可用空间。';
}
function fail(error) {
  const text=errorMessage(error);
  if(dialog.open) dialogError(text);
  else show('操作未完成',`<p class="explanation">${h(text)}</p>`,btn('close','知道了','','btn primary'),'compactModal');
}
function lock(state,message='处理中…',progress=null){
  busy=state;document.body.classList.toggle('busy',state);
  if(state) {
    $('working')?.remove();
    const el=document.createElement('div');el.id='working';el.className='toast progress';
    const mark=progress===null?i('LoaderCircle',18):`<svg class="progressRing" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
      <circle cx="10" cy="10" r="8" opacity=".25"/><circle cx="10" cy="10" r="8" pathLength="100" stroke-linecap="round" stroke-dasharray="${100*progress} 100"/></svg>`;
    el.innerHTML=mark+'<span>'+h(message)+'</span>';document.body.append(el);
  } else $('working')?.remove();
}
async function persist(next,text,{after,canUndo=true}={}) {
  validate(next);
  const previous=m.ledger;
  const testBook=reconcile(next);
  summarize(testBook,'');
  if(!m.demo) {
    lock(true,'正在保存到本机…');
    try{await saveLedger(next);}finally{lock(false);}
    personal=next;
  }
  undo=canUndo?previous:null;
  dismiss();
  m.failure='';m.preview=null;m.scan=null;
  useLedger(next);
  if(after) after();
  render(!!after);
  notify(text,!!undo);
}
function canEdit(){
  if(desktop||m.demo)return true;
  show('请使用桌面程序',`<p class="explanation">请打开合账本桌面应用后导入和保存账单。浏览器预览只提供演示。</p>`,
    btn('close','知道了')+btn('demo','打开演示','Play','btn primary'),'compactModal');
  return false;
}

function enterDemo(start) {
  dismiss();undo=null;m.preview=null;restoring=null;backupFile=null;
  $('notifications').innerHTML='';
  if(start) {
    if(!m.demo){personalMonth=m.month;personalSpan=m.span;}
    m.span=1;
    m.demo=true;m.month=demoMonth;useLedger(demoLedger());
  } else {
    m.demo=false;m.month=personalMonth;m.span=personalSpan;useLedger(personal);
  }
  m.rank='net';m.rankAll=false;m.trend='cumulative';m.sourceMode='';m.hide=false;
  navigate('home');
}
function goFiles(){if(m.demo){enterDemo(false);}if(canEdit()) navigate('import');}
function openFiles(source=''){
  dismiss();
  if(m.demo) {navigate('import');return;}
  if(!canEdit()) return;
  chosenSource=source;
  $('incoming').value='';$('incoming').click();
}
function previewImport(good,errors){
  clearTimeout(toastTimer);$('notifications').innerHTML='';
  m.preview=buildPreview(m.ledger,good,errors);
  m.sourceMode='';
  navigate('import');
}
function updatePreview(options){
  m.preview=rebuildPreview(m.ledger,m.preview,options);
  render();
}
function revisePeriod(index,period){
  const originals=m.preview.originals.map((file,j)=>j===index?{...file,overridePeriod:period}:file);
  const updated=rebuildPreview(m.ledger,m.preview,{originals});
  dismiss();m.preview=updated;render();
}
function updateBinding(group,id,positive){
  const previous=m.preview.bindings;
  const current=previous[group]||{};
  const choice=id===undefined?{...current,positive}:{id};
  updatePreview({bindings:{...previous,[group]:choice}});
}
async function readFiles(fileList,source='') {
  if(!fileList.length||busy||!canEdit()||m.failure)return;
  if(m.demo){navigate('import');return;}
  if(fileList.length>25||fileList.reduce((a,f)=>a+f.size,0)>100*1024*1024) throw Error('请分批导入，每次至多 25 份文件、合计 100 MB。');
  const presetCard=source.startsWith('card:')?source.slice(5):'';
  if(presetCard)source='bank';
  const parsed=[],errors=[];
  let expanded=0;
  const unlock=async (invalid,type,name)=>{
    lock(false);
    const p=await filePassword(invalid,type,name);
    lock(true,'正在本机读取账单…');
    return p;
  };
  lock(true,'正在本机读取文件…');
  try {
    for(const [n,entry] of fileList.entries()){
      let file=entry;
      lock(true,`正在读取 ${n+1} / ${fileList.length}…`,fileList.length>1?(n+1)/fileList.length:null);
      await new Promise(done=>setTimeout(done,14));
      try {
        if(entry.ticket)file=await loadInboxFile(entry);
        const parts=/\.zip$/i.test(file.name)?await openZip(file,unlock):[file];
        for(const part of parts){
          expanded+=part.size;
          if(expanded>150*1024*1024||parsed.length>=30) throw Error('解压后账单数量或合计大小超过限制，请分批选择。');
          try{
            const data=await importFile(part,source,invalid=>unlock(invalid,'PDF',mask(part.name)));
            parsed.push(presetCard&&isBank(data)?{...data,presetCard}:data);
          }catch(err){errors.push({name:mask(part.name),message:errorMessage(err)});}
        }
      }catch(err){errors.push({name:mask(file.name),message:errorMessage(err)});}
    }
    previewImport(parsed,errors);
  }finally{lock(false);}
}
function toList(filter={}) {
  m.filter={...cleanFilter(),...filter};
  navigate('list',false);
}
function openReview(tab,all=false) {
  m.reviewTab=tab;m.reviewPage=1;m.filterReview=false;
  if(all&&!m.totals.reviewCount&&m.all.reviewCount) switchMonth((m.all.pending[0]?.wallet.day||m.all.flags[0].day).slice(0,7));
  navigate('review',false);
}
function showRestore(ledger){
  restoring=validate(ledger);
  const rows=ledger.batches.flatMap(b=>b.rows);
  ask('确认恢复账本',`<p>备份有 <b>${ledger.cards?.length||0}</b> 张银行卡和 <b>${rows.length}</b> 条原始流水${rows.length?`，覆盖 ${rangeOf(rows)}`:''}。</p>
    <p>恢复会整体替换当前账本，不会与现有记录合并。需要保留当前版本时，请先单独备份。</p>`,
    '恢复此版本','commitRestore','',true);
}
function confirmRemove(id) {
  const b=m.ledger.batches.find(b=>b.id===id);
  if(!b)return;
  const desc=b.source==='manual'?'删除这笔手工记录？':`撤销“${h(b.name)}”导入的 ${b.rows.length} 条记录？`;
  ask('确认移除',`<p>${desc}</p><p>相关合并和垫付关联也将解除，原始文件不会改动。若其他文件曾跳过与此批重复的记录，请重新导入那些文件。</p>`,'确认移除','commitRemove',`data-id="${id}"`,true);
}
async function beginPicture(action) {
  if(!desktop||m.demo||m.failure||m.page!=='import'||m.preview||m.scan||dialog.open||busy)return;
  lock(true,action==='capture'?(mac?'请选择账单截图…':'请框选账单区域，按 Esc 可取消…'):'正在本机识别截图…');
  try{
    const result=await takePicture(action);
    if(!result)return;
    m.scan=pictureDraft(result,m.month,m.ledger.cards);
    m.sourceMode='';
    render(true);
  }finally{lock(false);}
}
async function command(action,a) {
  const {id,value,source,tab}=a;
  switch(action) {
    case 'nav':
      if(a.to==='review') openReview('pending',true);
      else navigate(a.to);
      break;
    case 'demo': enterDemo(true); break;
    case 'exitDemo': enterDemo(false); break;
    case 'exitImport': goFiles();break;
    case 'close':dismiss();break;
    case 'theme':await toggleTheme();break;
    case 'privacy':m.hide=!m.hide;render();break;
    case 'guide':guide(source,desktop&&!m.demo);break;
    case 'rules':rules();break;
    case 'coverage':coverageDialog(m);break;
    case 'explainEstimate':showEstimate(estimateReasons(m));break;
    case 'categories':categoriesDialog(m);break;
    case 'nextMonth':case 'prevMonth':case 'jumpMonth':{
      const month=action==='jumpMonth'?value:monthAdd(m.month,action==='nextMonth'?1:-1);
      dismiss();switchMonth(month);render(true);break;
    }
    case 'period':
      if([1,3,6,12].includes(Number(value))&&Number(value)!==m.span){
        m.span=Number(value);m.longTrend='months';
        m.filter.day='';m.filter.page=1;m.reviewPage=1;m.filterReview=false;
        readMonth();render(true);
      }
      break;
    case 'focusMonth':
      m.span=1;m.trend='cumulative';switchMonth(value);render(true);break;
    case 'rangeTrend':m.longTrend=value;render();break;
    case 'pickMonth':monthPicker(m);break;
    case 'year':monthPicker(m,Number(a.year));break;
    case 'trend':if(m.trend!==value){m.trend=value;render();}break;
    case 'rankMode':m.rank=value;m.rankAll=false;render();break;
    case 'expandRank':m.rankAll=!m.rankAll;render();break;
    case 'fundRows':
      toList({source:'fund:'+value,kind:a.metric==='paid'?'expense':a.metric==='refund'?'refund':'',cardPart:a.metric==='net'?'net':''});break;
    case 'newCard':case 'editCard':case 'suggestCard':
      if(canEdit())editCard(m,a,show);break;
    case 'bindBatch':if(canEdit())bindDialog(m,id,show);break;
    case 'bankImport':m.sourceMode='card:'+id;navigate('import');break;
    case 'toggleCard':{
      const card=m.ledger.cards.find(c=>c.id===id);
      await persist(changeCard(m.ledger,id,'toggle'),card.archived?'已启用银行卡':'已停用，历史流水保留');break;
    }
    case 'deleteCard':
      ask('删除这张卡？','<p>只移除这张卡的登记信息，原始流水会保留。已绑定账单的卡可选择停用。</p>',
        '删除银行卡','confirmDeleteCard',`data-id="${id}"`,true);break;
    case 'confirmDeleteCard':await persist(changeCard(m.ledger,id,'remove'),'已删除银行卡');break;
    case 'incomeRows':toList({kind:'income'});break;
    case 'dayRows':toList({day:value,kind:'expense'});break;
    case 'filterCat':toList({category:a.cat,kind:'expense'});break;
    case 'filterSource':case 'sourceNet':
      toList(source==='cmb'?{source,kind:'expense'}:{source});break;
    case 'cardAll':toList({source:'cmb',kind:'expense'});break;
    case 'cardPart':toList({source:'cmb',kind:'expense',cardPart:m.filter.cardPart===value?'':value});break;
    case 'clearPart':m.filter.cardPart='';m.filter.page=1;render();break;
    case 'cardSweeps':toList({source:'cmb',kind:'transfer',cardPart:'sweeps'});break;
    case 'cardRefunds':toList({source:'cmb',kind:'refund'});break;
    case 'allRows':case 'clearFilter':toList();break;
    case 'clearDay':m.filter.day='';m.filter.page=1;render();break;
    case 'kind':m.filter.kind=value;m.filter.category='';m.filter.cardPart='';m.filter.page=1;render();break;
    case 'listPage':m.filter.page=Number(a.page);render(true);break;
    case 'reviewPage':m.reviewPage=Number(a.page);render(true);break;
    case 'reviewTab':openReview(tab);break;
    case 'onlyReturns':case 'onlyByCard':m.filterReview=!m.filterReview;m.reviewPage=1;render(true);break;
    case 'detail':detail(m,id);break;
    case 'repay':if(canEdit())selectReturn(m,id,show);break;
    case 'returnPage':drawReturnOptions(m,Number(a.page));break;
    case 'pickReturn':case 'changeReturn':returnForm(m,a,show);break;
    case 'removeReturn':{
      const link=m.book.reimbursements.find(x=>x.expense===a.expense&&x.receipt===a.receipt);
      if(!link)break;
      ask('解除垫付关联？',`<p>解除后，${money(link.cents,m)} 将恢复计入原消费支出和转入收入。两条原始流水都保留。</p>`,'解除关联','confirmRemoveReturn',
        `data-expense="${a.expense}" data-receipt="${a.receipt}"`,true);break;
    }
    case 'confirmRemoveReturn':await persist(removeReturn(m.ledger,a.expense,a.receipt),'已解除垫付关联');break;
    case 'checkout':if(canEdit())showCheckout(m,id,a.bank,show);break;
    case 'saveCheckout':{
      const result=confirmedCheckout(m);
      if(result)await persist(result.next,'已合并 1 笔银行扣款，保留 '+result.count+' 笔订单');
      break;
    }
    case 'findPair':findPair(m,id);break;
    case 'apartGroup':{
      const group=m.book.linkedById.get(id)?.group;
      if(!group)break;
      ask('撤销整组合并？',`<p>这组里的 ${group.wallets.length} 笔消费和 ${group.banks.length} 笔银行记录将分开计算。${group.combined?'各订单恢复原金额和付款方式，银行扣款将重新计入支出。':'可以在「已分开」中逐笔指定对应关系。'}</p>`,
        '撤销整组','confirmApartGroup',`data-id="${id}"`,true);break;
    }
    case 'confirmApartGroup':await persist(splitGroup(m.ledger,m.book.linkedById.get(id)?.group),'整组已分开计算');break;
    case 'join':case 'apart':case 'resetPair': {
      const next=decide(m.ledger,a.wallet,a.bank,action==='resetPair'?'reset':action);
      await persist(next,action==='join'?'已合并，按支付平台计算一次':action==='apart'?'已分开计算':'已按规则重新判断');break;
    }
    case 'check': await persist(setEdit(m.ledger,id,{...m.ledger.edits[id],checked:true}),'已确认归类');break;
    case 'resetEdit': await persist(setEdit(m.ledger,id,null),'已恢复自动归类');break;
    case 'new':if(canEdit()) manual(m);break;
    case 'deleteManual':confirmRemove(m.ledger.batches.find(b=>b.rows[0]?.id===id)?.id);break;
    case 'goRanges':
      navigate('import');
      $('rangeTitle')?.focus({preventScroll:true});
      $('rangeTitle')?.scrollIntoView({block:'start'});
      break;
    case 'importHistory':
      navigate('import');
      $('importHistory')?.focus({preventScroll:true});
      $('importHistory')?.scrollIntoView({block:'start'});
      break;
    case 'goImport':navigate('import');break;
    case 'folder':if(desktop&&!m.demo)await displayFolder(value);break;
    case 'copyInbox':
      if(mac&&!m.demo&&!m.failure&&await copyInboxPath())notify('已复制收件夹路径，在访达按 ⇧⌘G 后粘贴');
      break;
    case 'inbox':case 'refreshInbox':{
      if(!desktop||m.demo||m.failure||m.page!=='import'||m.preview||m.scan)break;
      lock(true,'正在列出收件夹里的账单…');
      try{openInbox(await listInbox());} finally{lock(false);}
      break;
    }
    case 'readInbox':{
      if(!desktop||m.demo||m.failure)break;
      const files=selectedFiles();if(!files.length)break;
      dismiss();await readFiles(files,mac?m.sourceMode:'');break;
    }
    case 'capture':case 'pasteImage':await beginPicture(action);break;
    case 'zoomPicture':if(m.scan)zoomPicture(m.scan);break;
    case 'discardPicture':m.scan=null;m.preview=null;render(true);break;
    case 'editPicture':m.preview=null;render(true);break;
    case 'addPictureRow':{
      if(!m.scan||m.scan.rows.length>=70)break;
      updateDraft(m.scan);
      m.scan.rows.push(blankPictureRow());
      render();
      const last=document.querySelector('.scanRow:last-of-type');
      last?.scrollIntoView({block:'center'});last?.querySelector('input')?.focus();
      break;
    }
    case 'delPictureRow':{
      if(!m.scan)break;
      updateDraft(m.scan);m.scan.rows.splice(Number(a.index),1);
      render();break;
    }
    case 'choose':openFiles(m.page==='import'?m.sourceMode:'');break;
    case 'chooseSource':openFiles(source);break;
    case 'cancelImport':m.preview=null;m.scan=null;render(true);break;
    case 'rangeDetails':rangeDetails(m.ledger,value,show);break;
    case 'editRange':if(!m.demo&&canEdit())editRange(m,a,show);break;
    case 'resetRange':if(m.preview)revisePeriod(+a.index,undefined);break;
    case 'quietRange':
      ask('确认这段时间没有流水？',`<p>${h(a.from)} 至 ${h(a.to)} 将不再提示遗漏。之后可以撤销确认，也可以照常补导这段时间的账单。</p>`,
        '确认无流水','commitQuiet',`data-value="${h(value)}" data-from="${h(a.from)}" data-to="${h(a.to)}"`);
      break;
    case 'commitQuiet':
      if(!m.demo&&!m.preview&&canEdit())await persist(confirmQuiet(m.ledger,value,a.from,a.to),'已确认这段时间没有流水');
      break;
    case 'removeRange':
      if(!m.demo&&!m.preview&&canEdit())await persist(removeExtraPeriod(m.ledger,id),'已撤销范围标记，原始流水不变');
      break;
    case 'dropFile':{
      const remaining=m.preview.originals.filter((_,j)=>j!==+a.index);
      if(!remaining.length&&!m.preview.errors.length){m.preview=null;render(true);}
      else updatePreview({originals:remaining});
      break;
    }
    case 'commitImport':{
      const added=m.preview?.supplemented||[];
      const extra=m.preview?.continuity?.supplemental||0;
      if((!m.preview?.batches.length&&!added.length&&!extra)||m.demo||m.preview.unresolved||previewNeedsCheck(m.preview)&&!$('acceptWarnings')?.checked) break;
      const target=m.preview.batches.length?latest(m.preview):added[0]?.day.slice(0,7);
      const n=m.preview.batches.reduce((a,b)=>a+b.rows.length,0);
      const msg=[n?'已导入 '+n+' 条流水':'',added.length?'已补全 '+added.length+' 笔付款卡':'',extra?'已补充 '+extra+' 个账单范围':''].filter(Boolean).join('，');
      await persist(m.preview.ledger,msg,target?{after:()=>{switchMonth(target);m.page='home';}}:{});
      if(!target)$('rangeTitle')?.scrollIntoView({block:'start'});
      break;
    }
    case 'removeBatch':confirmRemove(id);break;
    case 'commitRemove':await persist(withoutBatch(m.ledger,id),'记录已移除');break;
    case 'undo':if(undo) await persist(undo,'已撤回上次操作',{canUndo:false});break;
    case 'backup': if(desktop&&!m.demo) backupForm();break;
    case 'restore':if(desktop&&!m.demo){$('backupFile').value='';$('backupFile').click();}break;
    case 'previous':if(desktop&&!m.demo)showRestore(await loadLedger(true));break;
    case 'commitRestore':{
      if(!restoring||m.demo)break;
      const data=restoring;
      await persist(data,'已恢复备份',{canUndo:false,after:()=>{switchMonth(latest(data));m.page='home';document.documentElement.dataset.ready='desktop';}});
      restoring=null;break;
    }
    case 'exportCsv':{
      const list=filtered(m);
      if(!list.length||m.demo) break;
      ask('导出明文明细',`<p>将导出当前筛选的 ${list.length} 笔明细，含真实金额、商户和备注。合并付款按订单逐笔列出，同组共用一个合付组号。银行卡付款列供核对，不能与总账支出相加。</p>
        <p>将存到 exports 文件夹。CSV 是明文，不能用来恢复账本。</p>`,'导出到 exports','confirmCsv');break;
    }
    case 'confirmCsv':{
      if(!m.demo&&await writeCsv(filtered(m))){dismiss();notify('明细已导出到 exports 文件夹');}break;
    }
  }
}



async function submitForm(event) {
  const form=event.target;
  const f=Object.fromEntries(new FormData(form).entries());
  if(form.id==='periodForm'){
    if(m.demo||!canEdit())return;
    if(form.dataset.index!==undefined){
      const index=+form.dataset.index;
      revisePeriod(index,userPeriod(f.from,f.to,bounds(m.preview.originals[index].rows)));
    }else await persist(correctPeriod(m.ledger,form.dataset.anchor,f.from,f.to),'已更新账单范围，收支不变');
  }else if(form.id==='accountForm'){
    const id=form.dataset.id,group=form.dataset.group;
    const base=group?{...m.ledger,cards:m.preview.cards}:m.ledger;
    if(id&&!f.type)f.type=base.cards.find(c=>c.id===id).type;
    const next=saveCard(base,f,id);
    if(group){
      const current=m.preview;
      const bindings={...current.bindings,[group]:{id:next.cards.at(-1).id}};
      const prepared=rebuildPreview(m.ledger,current,{bindings,cards:next.cards});
      const target=prepared.results.flatMap(x=>x.file.groups).find(g=>g.key===group);
      if(!target?.card)throw Error('银行卡与这组账单的银行、卡种或尾号不符，请核对。');
      dismiss();m.preview=prepared;render();
    }else await persist(next,id?'已保存银行卡修改':'已添加银行卡');
  } else if(form.id==='bindForm'){
    await persist(bindBatch(m.ledger,form.dataset.id,f.cardId),'已指定银行卡，已重新核对历史付款');
  } else if(form.id==='returnForm'){
    const cents=amount(f.cost);
    const next=assignReturn(m.ledger,m.book,form.dataset.expense,form.dataset.receipt,cents);
    await persist(next,'已抵扣 '+money(cents,m)+'，可在「垫付记录」查看');
  } else if(form.id==='pictureForm'){
    if(!m.scan||m.demo||m.preview||!desktop||!$('scanConfirmed')?.checked)return;
    const file=pictureFile(readDraft(),m.ledger.cards);
    previewImport([file],[]);
  } else if(form.id==='editForm') {
    const id=form.dataset.id;
    const old=m.book.entries.find(e=>e.id===id);
    const prior=m.ledger.edits[id]||{};
    const changes={...prior,note:f.note.trim(),checked:true};
    if(f.cardId!==undefined){
      if(f.cardId)changes.cardId=f.cardId;
      else delete changes.cardId;
    }
    if(f.kind!==old.kind||prior.kind)changes.kind=f.kind;
    if(f.category!==old.category||prior.category||changes.kind)changes.category=f.category;
    await persist(setEdit(m.ledger,id,changes),'已保存归类');
  } else if(form.id==='manualForm'){
    const cents=amount(f.cost);
    if(!cents||cents<=0)throw Error('请输入大于零的金额，最多两位小数。');
    const date=dateTime(f.day),peer=f.peer.trim();
    if(!date||!peer)throw Error('请填写有效日期和交易对方或用途。');
    const existing=form.dataset.id||'';
    const old=existing?m.ledger.batches.find(b=>b.source==='manual'&&b.rows[0].id===existing):null;
    const next=addManual(m.ledger,{day:date.day,time:parseTime(f.clock),cents,peer,kind:f.kind,category:f.category,note:f.note.trim(),cardId:f.cardId||''},existing);
    await persist(next,old?'手工记录已更新':'已记一笔',{after:()=>{switchMonth(date.day.slice(0,7));if(m.page!=='list')m.page='home';}});
  } else if(form.id==='backupForm'){
    const restore=form.dataset.restore==='1';
    if(!restore&&f.pass!==f.again) throw Error('两次输入的口令不一致。');
    if(!restore&&f.pass.trim().length<10) throw Error('备份口令至少需要 10 个字符。');
    if(!desktop||m.demo)return;
    lock(true,'正在本机处理备份…');
    form.reset();
    try{
      if(restore) {
        const candidate=await decryptCopy(await backupFile.text(),f.pass);
        showRestore(candidate);backupFile=null;
      } else if(await writeBackup(m.ledger,f.pass)){dismiss();notify('加密备份已保存到 backups 文件夹');}
    } finally {lock(false);}
  }
}
document.addEventListener('click',event=>{
  if(busy)return;
  const el=event.target.closest('[data-action]');
  if(!el||el.disabled)return;
  command(el.dataset.action,el.dataset).catch(fail);
});
document.addEventListener('submit',event=>{
  event.preventDefault();
  if(!busy&&event.target.id!=='pdfPassForm') submitForm(event).catch(fail);
});
dialog.addEventListener('cancel',event=>{event.preventDefault();if(!busy)dismiss();});
dialog.addEventListener('click',event=>{
  if(event.target!==dialog||busy)return;
  const b=dialog.getBoundingClientRect();
  if(event.clientX<b.left||event.clientX>b.right||event.clientY<b.top||event.clientY>b.bottom)dismiss();
});
document.addEventListener('change',event=>{
  const el=event.target;
  if(busy)return;
  if(el.classList.contains('pickFile')||el.id==='allFiles'){inboxSelection(el.id==='allFiles');return;}
  if(el.id==='scanConfirmed'){updateDraft(m.scan,false);return;}
  if(el.closest('#pictureForm')) { updateDraft(m.scan);return; }
  if(m.preview&&(el.dataset.mapCard||el.dataset.mapSign)){
    try{
      if(el.dataset.mapCard)updateBinding(el.dataset.mapCard,el.value);
      else updateBinding(el.dataset.mapSign,undefined,el.value==='plus');
    }catch(error){fail(error);}
    return;
  }
  if(el.dataset.overlap&&m.preview){
    const p=m.preview;
    const top=document.querySelector('main').scrollTop;
    const choices={...p.decisions,[el.dataset.overlap]:el.value};
    updatePreview({decisions:choices});
    document.querySelector('main').scrollTop=top;
    return;
  }
  switch(el.id){
    case 'periodSelect':command('period',{value:el.value}).catch(fail);break;
    case 'editKind':{
      const cats=catChoices(el.value);
      $('editCat').innerHTML=options(cats,el.value==='expense'?'其他支出':cats[0]);break;
    }
    case 'incoming':{
      const files=[...el.files];el.value='';
      readFiles(files,chosenSource).catch(fail);break;
    }
    case 'backupFile':{
      backupFile=el.files?.[0];el.value='';
      if(backupFile){
        if(backupFile.size>60*1024*1024) fail(Error('备份文件太大。'));
        else backupForm(true);
      }
      break;
    }
    case 'filterSource':case 'filterCat':
      if(el.id==='filterSource')m.filter.cardPart='';
      m.filter[el.id==='filterSource'?'source':'category']=el.value;m.filter.page=1;render();break;
    case 'sourceMode':m.sourceMode=el.value;break;
    case 'acceptWarnings':{
      const confirm=document.querySelector('[data-action="commitImport"]');
      if(confirm)confirm.disabled=!el.checked||!!m.preview?.unresolved;break;
    }
  }
});
document.addEventListener('input',event=>{
  if(event.target.id==='returnSearch'){drawReturnOptions(m);return;}
  if(event.target.id==='returnAmount'){updateReturnEffect();return;}
  if(event.target.closest('#pictureForm')){updateDraft(m.scan);return;}
  if(event.target.id==='query'){
    m.filter.q=event.target.value;m.filter.page=1;
    $('rowPanel').innerHTML=rowsPanel(m);
  }
});
document.addEventListener('keydown',e=>{
  if(!(mac?e.metaKey&&!e.ctrlKey:e.ctrlKey&&!e.metaKey)||e.shiftKey||e.altKey||e.code!=='KeyV'||e.repeat||e.isComposing)return;
  if(!desktop||m.demo||m.page!=='import'||m.preview||m.scan||busy||dialog.open||m.failure)return;
  if(e.target.closest('input,textarea,select,[contenteditable]'))return;
  e.preventDefault();beginPicture('pasteImage').catch(fail);
});
document.addEventListener('paste',e=>{
  if(!desktop||m.demo||m.page!=='import'||m.preview||m.scan||busy||dialog.open||m.failure)return;
  if(e.target.closest?.('input,textarea,select,[contenteditable]'))return;
  if(![...(e.clipboardData?.items||[])].some(i=>i.type.startsWith('image/')))return;
  e.preventDefault();beginPicture('pasteImage').catch(fail);
});
const acceptsDrop=e=>!busy&&!dialog.open&&!m.failure&&!m.demo&&!m.scan&&!m.preview&&e.dataTransfer?.types.includes('Files');
document.addEventListener('dragover',e=>{
  e.preventDefault();
  if(acceptsDrop(e)){e.dataTransfer.dropEffect='copy';$('dropScreen').hidden=false;}
});
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)$('dropScreen').hidden=true;});
document.addEventListener('drop',e=>{
  e.preventDefault();$('dropScreen').hidden=true;
  if(acceptsDrop(e))readFiles([...e.dataTransfer.files],m.page==='import'?m.sourceMode:'').catch(fail);
});

// Only allow a fixed set of menu actions sent by the macOS app. A shortcut
// must never drop an import preview, abandon a form or navigate during a save.
if(mac)globalThis.hezhangMenu=key=>{
  if(busy||dialog.open||m.preview||m.scan||m.failure||!document.documentElement.dataset.ready)return false;
  switch(key){
    case 'new':command('new',{}).catch(fail);break;
    case 'find':
      if(m.page!=='list')toList();
      $('query')?.focus();$('query')?.select();break;
    case 'home':case 'list':case 'review':case 'accounts':case 'import':case 'data':
      command('nav',{to:key}).catch(fail);break;
    case 'inboxFolder':
      if(m.demo)return false;
      displayFolder('incoming').catch(fail);break;
    case 'privacy':command('privacy',{}).catch(fail);break;
    default:return false;
  }
  return true;
};

// Only a unique pending suggestion may open. Startup never submits a form.
function openRequestedCheckout(stamp){
  const candidates=m.book.entries.filter(e=>isBank(e)&&m.book.hints.has(e.id)&&
    m.book.hints.get(e.id).orders.every(part=>{
      const order=m.book.entryById.get(part.id);
      return order.day+'T'+order.time.slice(0,5)===stamp;
    }));
  if(candidates.length!==1)return;
  switchMonth(candidates[0].day.slice(0,7));
  openReview('pending');
  showCheckout(m,candidates[0].id,'',show);
}
async function start(){
  try {
    if(desktop)m.projectDir=await locationPath().catch(()=>'');
    personal=desktop?await loadLedger():emptyLedger();
    m.month=latest(personal);
    useLedger(personal);render();
    document.documentElement.dataset.ready=desktop?'desktop':'web';
    if(desktop&&window.initialCheckoutReview){
      try{openRequestedCheckout(window.initialCheckoutReview);}catch(error){fail(error);}
    }
  } catch(error){
    m.failure=errorMessage(error);
    document.documentElement.dataset.ready='failed';render();
  }
}
start();
