// Executed only from --check in a fresh, temporary profile. All inputs are fictional.
const one = q => document.querySelector(q);
const idle = () => !document.body.classList.contains('busy');
const button = action => one('[data-action="'+action+'"]');
const click = action => {
  const b=button(action);
  if(!b||b.disabled)throw Error('button '+action);
  b.click();
};
const until = async (name,fn) => {
  for(let n=0;n<180;n++){
    if(fn())return;
    await new Promise(r=>setTimeout(r,40));
  }
  throw Error(name);
};
const requireState = (what,x) => {if(!x)throw Error(what);};
try{
  await until('boot',()=>document.documentElement.dataset.ready);
  requireState('desktop bridge',document.documentElement.dataset.ready==='desktop');
  requireState('WebCrypto',isSecureContext&&crypto.subtle&&crypto.randomUUID);
  requireState('platform',document.body.innerText.includes('Mac 钥匙串保护')&&!document.body.innerText.includes('Windows'));
  requireState('theme',document.documentElement.dataset.theme==='dark');
  requireState('window',document.documentElement.scrollWidth<=innerWidth+1);
  click('demo');
  requireState('demo',one('.demoStrip')&&one('.record'));
  click('exitDemo');
  requireState('blank',!one('.demoStrip')&&!one('.record'));
  requireState('menu new',window.hezhangMenu('new'));
  const form=one('#manualForm');
  requireState('guard',!window.hezhangMenu('list'));
  form.elements.cost.value='26.80';
  form.elements.peer.value='合账本自检咖啡';
  form.requestSubmit();
  await until('first save',()=>idle()&&!one('dialog[open]')&&one('.record'));
  requireState('menu search',window.hezhangMenu('find')&&one('#query'));
  requireState('menu import',window.hezhangMenu('import'));
  requireState('native shortcut',one('.captureWay')?.innerText.includes('⌘'));
  requireState('inbox path',one('.macInboxPath')?.textContent==='~/Library/Application Support/HeZhang/incoming'&&button('copyInbox'));
  const inboxFile=async extension=>{
    click('inbox');
    await until('inbox',()=>idle()&&one('.pickFile'));
    const all=[...document.querySelectorAll('.pickFile')];
    for(const box of all){
      if(box.checked!==box.closest('label').textContent.includes(extension))box.click();
    }
    requireState('one inbox file '+extension,all.filter(box=>box.checked).length===1);
    click('readInbox');
  };
  if(typeof testPDF==='string'&&testPDF){
    requireState('stream iterator',typeof ReadableStream.prototype[Symbol.asyncIterator]==='function');
    const previewPdf=async route=>{
      await until('PDF preview '+route,()=>idle()&&one('.previewTop'));
      const error=one('.fileError p')?.textContent;
      requireState('PDF '+route+' '+error,!error);
      const sample=one('.sample')?.textContent||'';
      const range=one('.rangeFile')?.textContent||'';
      requireState('PDF period '+route,range.includes('2030-02-01')&&range.includes('2030-02-28')&&range.includes('账单标注'));
      requireState('PDF continuity '+route,one('.rangePanel')?.textContent.includes('2030-02-01'));
      requireState('PDF counts '+route,one('.previewNums b')?.textContent==='3');
      for(const word of ['26.38','20.00','12.38','2030-02-04','2030-02-06','花店']){
        requireState('PDF fields '+route+' '+word,sample.includes(word));
      }
      click('cancelImport');
    };
    const pick=new DataTransfer();
    pick.items.add(new File([Uint8Array.from(atob(testPDF),c=>c.charCodeAt(0))],'招商银行交易流水-自检.pdf',{type:'application/pdf'}));
    const incoming=one('#incoming');
    incoming.files=pick.files;
    incoming.dispatchEvent(new Event('change',{bubbles:true}));
    await previewPdf('selected');
    await inboxFile('.pdf');
    await previewPdf('inbox');
  }
  await inboxFile('.csv');
  await until('CSV preview',()=>idle()&&button('commitImport'));
  if(one('#acceptWarnings'))one('#acceptWarnings').click();
  requireState('CSV coverage',one('.rangePanel')?.textContent.includes('首次导入'));
  requireState('preview guard',!window.hezhangMenu('data'));
  click('commitImport');
  await until('second save',()=>idle()&&one('main[data-view=home]'));
  window.hezhangMenu('list');
  click('exportCsv');
  click('confirmCsv');
  await until('CSV export',()=>idle()&&!one('dialog[open]'));
  window.hezhangMenu('data');
  requireState('two rows',one('.dataStats b')?.textContent==='2');
  click('backup');
  const pass = crypto.randomUUID();
  const bf = one('#backupForm');
  bf.elements.pass.value=pass;bf.elements.again.value=pass;
  bf.requestSubmit();
  await until('backup',()=>idle()&&!one('dialog[open]'));
  click('previous');
  await until('previous',()=>idle()&&button('commitRestore'));
  requireState('restore confirmation',one('#dialog').innerText.includes('1 条'));
  click('close');
  if(typeof testArchive==='string'&&testArchive){
    // The same backup writer used on Windows produced this synthetic file.
    const {contents,password}=JSON.parse(testArchive);
    const transfer=new DataTransfer();
    transfer.items.add(new File([contents],'模拟备份.hzbook'));
    const file=one('#backupFile');
    file.files=transfer.files;
    file.dispatchEvent(new Event('change',{bubbles:true}));
    const restore=one('#backupForm');
    restore.elements.pass.value=password;
    restore.requestSubmit();
    await until('portable restore',()=>idle()&&button('commitRestore'));
    requireState('portable data',one('#dialog').innerText.includes('2030-01-03'));
    click('close');
    requireState('cancel restore',one('.dataStats b')?.textContent==='2');
  }
  if(typeof testPDF==='string'&&testPDF){
    requireState('import after backup',window.hezhangMenu('import'));
    await inboxFile('.pdf');
    await until('PDF confirmation',()=>idle()&&button('commitImport'));
    if(one('#acceptWarnings'))one('#acceptWarnings').click();
    click('commitImport');
    await until('PDF commit',()=>idle()&&one('main[data-view=home]'));
    window.hezhangMenu('data');
    requireState('PDF saved once',one('.dataStats b')?.textContent==='5');
    window.hezhangMenu('import');
    await inboxFile('.pdf');
    await until('repeat PDF',()=>idle()&&one('.previewTop'));
    const repeated=one('.rangePanel')?.textContent||'';
    requireState('PDF overlap',repeated.includes('重叠 28 天')&&repeated.includes('跳过 3 条重复流水'));
    requireState('PDF duplicate prevention',one('.previewNums b')?.textContent==='0'&&
      document.querySelectorAll('.previewNums b')[1]?.textContent==='3'&&!one('.fileError'));
    click('cancelImport');
    window.hezhangMenu('data');
  }
  click('theme');
  await until('light theme',()=>document.documentElement.dataset.theme==='light');
  await new Promise(r=>setTimeout(r,240));
  return 'ok';
}catch(e){return 'check: '+String(e.message).slice(0,120);}
