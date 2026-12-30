// Exercise the actual offline WebKit bundle with synthetic files only. Native
// window, keychain, OCR and persistence checks are in macos/Diagnostics.swift.
import assert from 'node:assert/strict';
import path from 'node:path';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {validate} from '../ui/ledger.js';
import {reconcile,summarize} from '../ui/match.js';
import {demoLedger} from '../ui/demo.js';
import {backupFixture,cmbPdfFixture} from '../macos/fixture.mjs';
import {start as edge} from './test-context.mjs';
const require=createRequire(import.meta.url);
const {webkit}=require('playwright');
const JSZip=require('jszip');
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const storage=await import(pathToFileURL(path.join(process.env.HEZHANG_BASELINE_UI||path.join(root,'ui'),'storage.js')));
const bundle=path.join(root,'work','macos','ui');
const captures=path.join(root,'work','screenshots');
await mkdir(captures,{recursive:true});
const pdf=async()=>{
  const {page,browser}=await edge();
  try{
    await page.setContent('<!doctype html><meta charset="UTF-8"><style>body{font:16px "Microsoft YaHei";margin:24px}table{table-layout:fixed;width:100%;border-collapse:collapse;font-size:14px}td{padding:6px;border:1px solid}</style><h2>中国工商银行储蓄卡交易明细</h2><p>卡号 ****0809</p><table>'+
    [['交易日期','支出金额','收入金额','账户余额','交易摘要','交易对方'],['2026-11-02','125.36','—','333.20','快捷支付','花店'],['2026-11-05','','27.00','360.20','商户退款','花店']].map(r=>'<tr>'+r.map(t=>'<td>'+t+'</td>').join('')+'</tr>').join('')+'</table>');
    return await page.pdf({format:'A4',printBackground:true});
  }finally{await browser.close()}
};
const browser=await webkit.launch({headless:true});
try {
  const context=await browser.newContext({viewport:{width:1230,height:800},timezoneId:'Asia/Shanghai',locale:'zh-CN',reducedMotion:'reduce'});
  const errors=[],outside=[];
  context.on('request',request=>{if(!request.url().startsWith('file:')&&!request.url().startsWith('data:'))outside.push(request.url().split(':')[0])});
  await context.route(/^https?:/,route=>route.abort());
  const page=await context.newPage();
  page.setDefaultTimeout(6000);
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  page.on('console',m=>{if(m.type()==='error'||m.type()==='warning')console.log(m.type(),m.text().slice(0,140))});
  await page.addInitScript(()=>{
    // Reproduce WKWebView builds with streams but no async iterator.
    delete ReadableStream.prototype[Symbol.asyncIterator];
    const db=window.fixture={text:'',old:'',csv:'',backup:'',rev:0,ops:[],capture:0};
    const content=new TextEncoder().encode('\ufeff交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态,交易单号\n2026-12-10 11:07:23,商户消费,云间咖啡,咖啡,支出,23.45,零钱,支付成功,fixtureMac1');
    const folder='/Users/demo/Library/Application Support/HeZhang';
    window.initialLedgerTheme='dark';
    window.webkit={messageHandlers:{hezhang:{postMessage:async ({op,id,body,rev})=>{
      let value=true;
      db.ops.push(op);
      if(op==='read')value=db.text;
      else if(op==='save'){
        if(rev!==db.rev)return {id,error:'测试版本冲突'};
        db.old=db.text;db.text=body;db.rev++;
      }else if(op==='location')value=folder;
      else if(op==='previous')value=db.old;
      else if(op==='csv')db.csv=body;
      else if(op==='backup')db.backup=body;
      else if(op==='inbox')value={folder,files:[{ticket:'t',name:'微信支付.csv',size:content.byteLength,modified:'2026-12-15 09:00:00'},
        {ticket:'p',name:'招商银行交易流水-自检.pdf',size:atob(window.testPDF).length,modified:'2026-12-15 09:00:01'}]};
      else if(op==='inboxRead'&&body==='p')value=window.testPDF;
      else if(op==='inboxRead'&&body==='t')value=btoa(String.fromCharCode(...content));
      else if(op==='folder'&&body==='incoming')db.reveals=(db.reveals||0)+1;
      else if(op==='copyInbox')db.copied=true;
      else if(op==='appearance')db.theme=body;
      else if(op==='capture'||op==='pasteImage'){db.capture++;value=null}
      else throw Error('Unexpected operation '+op);
      return {id,value,rev:db.rev};
    }}}};
  });
  await page.goto(pathToFileURL(path.join(bundle,'index.html')).href);
  await page.waitForSelector('html[data-ready=desktop]');
  assert.deepEqual(await page.evaluate(async()=>{
    const full=new ReadableStream({start(c){c.enqueue('a');c.enqueue('b');c.close();}});
    let text='',cancelled=false,failed=false;
    for await (const part of full)text+=part;
    const stopped=new ReadableStream({start(c){c.enqueue('first');},cancel(){cancelled=true;}});
    for await(const part of stopped){if(part)break;}
    const problem=new ReadableStream({start(c){c.error(Error('synthetic'));}});
    try{for await (const part of problem)text+=part;}catch(e){failed=e.message==='synthetic';}
    return [text,cancelled,failed,full.locked,stopped.locked,problem.locked];
  }),['ab',true,true,false,false,false]);
  const menu=k=>page.evaluate(k=>window.hezhangMenu(k),k);
  const click=action=>page.locator('[data-action="'+action+'"]').first().click();
  const shot=async name=>page.screenshot({path:path.join(captures,'mac-'+name+'.png'),animations:'disabled'});
  const idle=()=>page.waitForFunction(()=>!document.body.classList.contains('busy'));
  const source=await readFile(path.join(root,'macos/SelfCheck.js'),'utf8');
  await page.evaluate(value=>{window.testArchive=value;},await backupFixture(storage.encryptCopy));
  await page.evaluate(value=>{window.testPDF=value;},cmbPdfFixture().toString('base64'));
  const state=await page.evaluate('(async()=>{'+source+'})()');
  if(state!=='ok')console.error((await page.locator('body').innerText()).slice(-530));
  assert.equal(state,'ok');
  const result=await page.evaluate(()=>window.fixture);
  assert.equal(result.rev,3);assert.equal(result.theme,'light');
  const bankRows=JSON.parse(result.text).batches.find(b=>b.source==='cmb')?.rows;
  const period=JSON.parse(result.text).statementRanges.find(p=>p.anchor===bankRows[0].id);
  assert.deepEqual([period.from,period.to,period.basis],['2030-02-01','2030-02-28','header']);
  assert.deepEqual(bankRows.map(r=>[r.day,r.flow,r.cents,r.balance]),[
    ['2030-02-04','out',2638,10000],['2030-02-05','in',2000,12000],['2030-02-06','in',1238,13238]]);
  assert.match(result.csv,/云间咖啡/);assert.doesNotMatch(result.backup,/云间咖啡/);
  console.log('Native diagnostic flow and two-page CMB PDF via file picker and inbox passed in WebKit');
  const password=crypto.randomUUID();
  await click('backup');
  await page.locator('#backupForm [name=pass]').fill(password);
  await page.locator('#backupForm [name=again]').fill(password);
  await page.locator('[form=backupForm]').click();await idle();
  const backup=await page.evaluate(()=>window.fixture.backup);
  assert.deepEqual(await storage.decryptCopy(backup,password),validate(JSON.parse(result.text)));
  const original=demoLedger();
  const originalState=JSON.stringify(original);
  const content=await storage.encryptCopy(original,password);
  await page.locator('#backupFile').setInputFiles({name:'test.hzbook',buffer:Buffer.from(content),mimeType:'application/octet-stream'});
  await page.locator('#backupForm [name=pass]').fill(password+'-bad');
  await page.locator('[form=backupForm]').click();await idle();
  assert.match(await page.locator('#dialogError').innerText(),/口令/);
  assert.equal(await page.evaluate(()=>window.fixture.rev),3);
  await page.locator('#backupForm [name=pass]').fill(password);
  await page.locator('[form=backupForm]').click();await idle();
  await click('commitRestore');await idle();
  const restored=validate(JSON.parse(await page.evaluate(()=>window.fixture.text)));
  assert.deepEqual(restored,validate(JSON.parse(originalState)));
  const stats=l=>{
    const t=summarize(reconcile(l),'');
    assert(t.rows.length>0&&t.links.length>0&&t.paid>0);
    return [t.paid,t.income,t.net,t.recovered,t.refund,t.rows.length,t.links.length,t.avoided,t.card];
  };
  assert.deepEqual(stats(restored),stats(original));
  console.log('Two-way encrypted backup transfer verified, wrong password left prior book intact');
  await page.mouse.move(4,4);
  await page.waitForFunction(()=>!document.body.innerText.includes("已恢复备份"));
  for(const width of [900,1024,1280,1512]){
    await page.setViewportSize({width,height:width<1000?650:852});
    for(const tab of ['home','list','review','accounts','data','import']){
      assert(await menu(tab));
      const out=await page.evaluate(()=>[...document.querySelectorAll('html,main,header,.wrap,#content')].filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>n.tagName+' '+n.className+' '+n.scrollWidth+'/'+n.clientWidth));
      assert.deepEqual(out,[],width+' '+tab+': '+out.join());
      const main=await page.locator('body').innerText();
      assert.doesNotMatch(main,/Windows 账户|合账本\.exe|Ctrl|原 Windows 用户/);
      if(tab==='import'){
        assert.equal(await page.locator('.macInboxPath').innerText(),'~/Library/Application Support/HeZhang/incoming');
        assert.equal(await page.locator('.macInboxPath').evaluate(n=>n.scrollWidth<=n.clientWidth+1),true);
      }
      if(width===1280&&['home','accounts','data','import'].includes(tab))await shot(tab);
    }
  }
  assert(await menu('inboxFolder'));
  await click('copyInbox');
  await page.locator('[data-action=folder][data-value=incoming]').click();
  assert.deepEqual(await page.evaluate(()=>[window.fixture.reveals,window.fixture.copied]),[2,true]);
  await page.keyboard.press('Meta+v');await idle();
  assert.equal(await page.evaluate(()=>window.fixture.capture),1);
  await page.locator('#incoming').setInputFiles({name:'测试.pdf',mimeType:'application/pdf',buffer:await pdf()});
  await idle();await page.waitForSelector('.previewTop');
  const inspect=async()=>page.locator('.preview').innerText();
  assert.match(await inspect(),/2\s*新增流水/);
  await click('cancelImport');
  const zip=new JSZip();
  zip.file('支付宝交易明细.csv','\ufeff交易时间,交易分类,交易对方,商品说明,收/支,金额,收/付款方式,交易状态,交易订单号\n2026-12-11 09:18:00,日用购物,示例商店,文具,支出,88.00,账户余额,交易成功,offline-import-789');
  const x=new JSZip();
  const xml=e=>'<t>'+e+'</t>';
  const rows=[['起始日期','2026-12-01'],['截止日期','2026-12-26'],['交易日期','交易金额','交易摘要','交易对方'],['2026-12-08','-15.50','消费','测试店铺']];
  x.file('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
  x.file('xl/workbook.xml','<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="银行卡"/></sheets></workbook>');
  x.file('xl/worksheets/sheet1.xml','<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'+rows.map((cells,i)=>'<row r="'+(i+1)+'">'+cells.map((t,c)=>'<c r="'+String.fromCharCode(65+c)+(i+1)+'" t="inlineStr"><is>'+xml(t)+'</is></c>').join('')+'</row>').join('')+'</sheetData></worksheet>');
  zip.file('银行卡流水.xlsx',await x.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));
  await page.locator('#incoming').setInputFiles({name:'原始账单.zip',mimeType:'application/zip',buffer:await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'})});
  await idle();await page.waitForSelector('.previewTop');
  assert.match(await inspect(),/2\s*新增流水/);
  assert.equal(await page.locator('.fileError').count(),0);
  assert.match(await inspect(),/账单完整性检查/);
  assert.match(await page.locator('.rangeFile').allInnerTexts().then(a=>a.join(' ')),/2026-12-01 至 2026-12-26/);
  assert.equal(await page.evaluate(()=>window.fixture.rev),4);
  assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);
  console.log('24 layouts, menu and ⌘V, 3 platforms, PDF + ZIP + CSV + XLSX; zero external requests.');
}finally{await browser.close()}
