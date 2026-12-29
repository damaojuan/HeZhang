// All data is fictional. The browser context serves only the files under ui/.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
import {start,url,captures} from './test-context.mjs';
import {emptyLedger,validate,stageImports} from '../ui/ledger.js';
import {reconcile,summarize} from '../ui/match.js';
import {demoLedger} from '../ui/demo.js';
import {saveCard} from '../ui/accounts.js';
import {parseTable,readText} from '../ui/parse.js';

const JSZip=createRequire(import.meta.url)('jszip');
const csv=(name,text)=>({name:name+'.csv',mimeType:'text/csv',buffer:Buffer.from('\ufeff'+text)});
const xlsx=async(name,rows)=>{
  const zip=new JSZip();
  const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  zip.file('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>');
  zip.file('xl/workbook.xml','<workbook xmlns="'+ns+'"><sheets><sheet name="账单" sheetId="1"/></sheets></workbook>');
  zip.file('xl/worksheets/sheet1.xml','<worksheet xmlns="'+ns+'"><sheetData>'+rows.map((row,i)=>
    '<row r="'+(i+1)+'">'+row.map((v,j)=>'<c r="'+String.fromCharCode(65+j)+(i+1)+'" '+(typeof v==='number'?'t="n"><v>'+v+'</v>':'t="inlineStr"><is><t>'+v+'</t></is>')+'</c>').join('')+'</row>').join('')+'</sheetData></worksheet>');
  return {name:name+'.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:await zip.generateAsync({type:'nodebuffer'})};
};
const debit=await xlsx('日常账户交易明细',[
  ['交易日期','摘要','借方发生额','贷方发生额','对方名称','开户行','尾号'],
  ['2026-11-12','银联支付',600,'','星空影像','中国工商银行',42],
  ['2026-12-04','工资入账','',13600,'云上工作室','中国工商银行',42],
  ['2026-12-10','微信快捷支付',624.8,'','一禾家居','中国工商银行',42],
  ['2026-12-14','银联消费',75.2,'','山林书店','中国工商银行',42],
  ['2026-12-22','信用卡还款',640,'','还款','中国工商银行',42]
]);
const credit=csv('建设银行信用卡账单',[
  '交易日,记账日,交易说明,人民币金额,卡号末四位,交易对方',
  '2026-12-11,2026-12-12,支付宝快捷支付,888,9912,拾光户外',
  '2026-12-18,2026-12-20,商品退货,-248,9912,拾光户外',
  '2026-12-22,2026-12-23,自动还款入账,-640,9912,还款'
].join('\n'));
const wx=csv('微信支付',[
  '交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态,交易单号',
  '2026-12-10 11:07:23,商户消费,一禾家居,生活用品,支出,624.80,中国工商银行储蓄卡(0042),支付成功,synthetic1',
  '2026-12-24 16:35:43,商户消费,绿野花店,鲜花,支出,168.00,农业银行借记卡(0675),支付成功,synthetic2'
].join('\n'));
const ali=csv('支付宝交易明细',[
  '交易时间,交易分类,交易对方,商品说明,收/支,金额,收/付款方式,交易状态,交易订单号',
  '2026-12-11 09:18:00,日用购物,拾光户外,旅行用品,支出,888.00,建设银行信用卡(9912),交易成功,synthetic3'
].join('\n'));
const noTail=csv('银行个人明细','交易日期,交易金额,交易摘要,交易对方\n2026-12-27,-120,银联消费,图书馆');
const {browser,context,page,errors,external}=await start({viewport:{width:1366,height:920},reducedMotion:'reduce'});
const one=s=>page.locator(s).first();
const click=s=>one(s).click();
const by=a=>'[data-action="'+a+'"]';
const act=a=>click(by(a));
const nav=p=>click('aside [data-to="'+p+'"]');
const period=n=>click(by('period')+'[data-value="'+n+'"]');
const rank=metric=>click(by('rankMode')+'[data-value="'+metric+'"]');
const label=s=>one(s).innerText();
const val=s=>one(s).inputValue();
const saved=async()=>validate(await page.evaluate(()=>JSON.parse(window.fixture)));
const shot=async key=>{
  await page.mouse.move(3,4);
  await page.screenshot({path:path.join(captures,'ui-accounts-'+key+'.png'),animations:'disabled'});
};
const boot=async()=>{
  await page.goto(url+'index.html');await page.waitForSelector('html[data-ready="desktop"]');
};
const submit=async name=>{
  await click('button[form="'+name+'"]');
  await page.waitForSelector('dialog[open]',{state:'hidden'});
};
const layout=async name=>{
  const offenders=await page.evaluate(()=>Array.from(document.querySelectorAll('main,header,.periodControls,.segment,.monthTitle,.dashboardBottom,.cardHeading,.accountRank,.rankRow,.rankFoot,.record,.recordAmount,.fundMetrics,.fundMetric,.cardIdentity,.fixedWays,.fixedWay,.managedRow,.bindInputs,.importAccount,.preview,.fileBlock,.modalBody,.modalFoot,.chartFoot,.plot,.filters,.detailSummary,.bankImportTip,.fileError,.actions,.notice')).filter(el=>el.scrollWidth>el.clientWidth+3).map(el=>[el.className||el.nodeName,el.scrollWidth-el.clientWidth]));
  assert.deepEqual(offenders,[],name+' overflow '+JSON.stringify(offenders));
};
const pick=async(...files)=>{
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),act('choose')]);
  await chooser.setFiles(files);await page.waitForSelector('.previewTop');
  assert.equal(await page.locator('.fileError').count(),0,await page.locator('.fileError').allInnerTexts().then(a=>a.join()));
};
const confirm=async()=>{
  const check=page.locator('#acceptWarnings');
  if(await check.count())await check.check();
  await act('commitImport');await page.waitForSelector('main[data-view="home"]');
};
const controls=async(bank,tail,type,nick)=>{
  await one('#accountForm [name=bank]').fill(bank);
  await one('#accountForm [name=tail]').fill(tail);
  await one('#accountForm [name=type]').selectOption(type);
  await one('#accountForm [name=nick]').fill(nick);
};
try{
  await context.addInitScript(fixture=>{
    let listener=null;
    window.chrome=window.chrome||{};
    window.fixture=localStorage.getItem('synthetic')||fixture;
    window.chrome.webview={
      addEventListener:(_,cb)=>{listener=cb;},
      postMessage:({op,body,id})=>{
        if(op==='folder'&&body==='cardTemplate')window.openedTemplate=true;
        else if(!['read','save','location','appearance','csv'].includes(op))throw Error('Unexpected bridge request '+op);
        if(op==='save'){window.fixture=body;localStorage.setItem('synthetic',body);}
        if(op==='csv')window.testExport=body;
        setTimeout(()=>listener({data:{id,value:op==='read'?window.fixture:op==='location'?'':true,rev:1}}),2);
      }
    };
  },JSON.stringify(emptyLedger()));
  await boot();
  await nav('accounts');assert.equal(await page.locator('.fixedWay').count(),2);
  await act('newCard');await controls('中国工商银行','0042','debit','工资卡');
  await shot('add');await submit('accountForm');
  const first=(await saved()).cards[0];
  assert.equal(first.tail,'0042');
  await nav('import');
  await click('[data-action=guide][data-source=bank]');
  assert.match(await label('.formatSample'),/卡号后四位/);
  await click('.formatSample [data-action=folder][data-value=cardTemplate]');
  await page.waitForFunction(()=>window.openedTemplate);
  await act('close');
  await pick(debit,credit,wx,ali);
  assert.equal(await page.locator('.importAccount').count(),2);
  assert.equal(await val('[data-map-card]'),first.id);
  assert.equal(await page.locator('.needsCard').count(),1);
  assert.ok(await one(by('commitImport')).isDisabled());
  await click('.needsCard '+by('newCard'));
  assert.equal(await val('#accountForm [name=bank]'),'中国建设银行');
  assert.equal(await val('#accountForm [name=type]'),'credit');
  assert.equal(await val('#accountForm [name=tail]'),'9912');
  await one('#accountForm [name=nick]').fill('日常消费');await submit('accountForm');
  assert.equal((await saved()).cards.length,1,'preview must not persist');
  assert.equal(await page.locator('.needsCard').count(),0);
  assert.equal(await val('[data-map-sign]'),'plus');
  await one('[data-map-sign]').selectOption('minus');
  assert.match(await label('.importAccount:has([data-map-sign])'),/支出 ¥248\.00/);
  await one('[data-map-sign]').selectOption('plus');
  assert.match(await label('.importAccount:has([data-map-sign])'),/支出 ¥888\.00/);
  assert.deepEqual(await page.locator('.previewNums b').allInnerTexts().then(a=>a.slice(0,3)),['11','0','2']);
  await layout('preview');await shot('preview');await confirm();
  const original=await saved();
  assert.equal(original.cards.length,2);
  assert.equal(original.batches.length,4);
  const t=summarize(reconcile(original),'2026-12');
  assert.deepEqual([t.net,t.paid,t.income,t.refund,t.card.net,t.card.paid],[150800,175600,1360000,24800,150800,175600]);
  assert.equal(await label('.net'),'¥1,508.00');
  assert.equal(await label('.rankTitle strong'),'工资卡');
  assert.equal(await page.locator('.rankRow').count(),3);
  await rank('paid');assert.equal(await label('.rankTitle strong'),'日常消费');await click('.rankRow');
  assert.match(await label('.detailSummary'),/付款原额\s*¥888\.00/);
  assert.equal(await page.locator('.record').count(),1);
  await click('.fundMetric[data-metric="net"]');
  assert.match(await label('.detailSummary'),/个人净支出\s*¥640\.00/);
  assert.equal(await page.locator('.record').count(),2);
  await layout('detail');await shot('detail');
  await act('exportCsv');await act('confirmCsv');
  assert.ok(await page.evaluate(()=>window.testExport.includes('日常消费')&&window.testExport.includes('卡尾号')));
  await nav('home');await rank('net');await period(3);
  assert.equal(await label('.net'),'¥2,108.00');
  assert.equal(await page.locator('.bar').count(),3);
  await click('.rankRow');assert.match(await label('.detailSummary'),/¥1,300\.00/);
  assert.equal(await page.locator('.record').count(),3);
  await period(1);assert.match(await label('.detailSummary'),/¥700\.00/);
  await nav('accounts');await act('suggestCard');assert.equal(await val('#accountForm [name=tail]'),'0675');
  await one('#accountForm [name=nick]').fill('生活卡');await submit('accountForm');
  assert.equal((await saved()).cards.length,3);
  await act('editCard');assert.equal(await one('#accountForm [name=tail]').getAttribute('readonly'),'');
  await one('#accountForm [name=nick]').fill('主账户');await submit('accountForm');
  await act('toggleCard');await page.waitForSelector('.retired');
  await nav('home');assert.equal(await label('.net'),'¥1,508.00');
  await boot();assert.equal(await label('.rankTitle strong'),'主账户');
  await nav('accounts');await click('.retired summary');await click('.retired '+by('toggleCard'));
  await page.waitForSelector('.retired',{state:'detached'});
  await act('bankImport');assert.equal(await val('#sourceMode'),'card:'+first.id);
  await pick(noTail);assert.equal(await val('[data-map-card]'),first.id);
  await act('cancelImport');assert.deepEqual((await saved()).batches,original.batches);
  await nav('import');await pick(debit,credit,wx,ali);
  assert.deepEqual(await page.locator('.previewNums b').allInnerTexts().then(a=>a.slice(0,2)),['0','11']);
  await act('cancelImport');
  // Old CMB data and a collision of last-four digits in a platform file.
  const raw=parseTable(readText('交易日期,交易金额,交易摘要,交易对方\n2026-12-27,-120,银联消费,图书馆'),{source:'cmb'});
  const old=stageImports(emptyLedger(),[{name:'合账本旧账单.csv',...raw}]).ledger;
  const dual=saveCard(saveCard(old,{...first,bank:'招商银行'}),{bank:'工商银行',nick:'备用卡',type:'credit',tail:'0042'});
  await page.evaluate(l=>localStorage.setItem('synthetic',JSON.stringify(l)),dual);
  await boot();await nav('accounts');
  await act('bankImport');await pick(noTail);
  assert.equal(await page.locator('[data-overlap]').count(),1);
  assert.ok(await one(by('commitImport')).isDisabled());
  await one('[data-overlap]').selectOption('skip');
  assert.equal(await label('.previewNums b'),'0');await act('cancelImport');
  await nav('accounts');await act('bindBatch');
  assert.equal(await page.locator('#bindForm option').count(),2);
  await one('#bindForm [name=cardId]').selectOption(dual.cards[0].id);
  await submit('bindForm');assert.equal(await page.locator('.pendingBanks').count(),0);
  await nav('home');assert.equal(await label('.rankTitle strong'),'工资卡');
  await nav('import');await pick(csv('微信旧账单','交易时间,交易类型,交易对方,收/支,金额,支付方式,交易单号\n2026-12-28,商户消费,石桥,支出,22,银行卡(0042),fictional'));
  assert.match(await label('.detectedPayments'),/同尾号/);
  await confirm();await nav('review');
  await click('.flagCard '+by('detail'));
  const chosen=one('#editForm [name=cardId]');
  assert.equal(await chosen.getAttribute('required'),'');
  await chosen.selectOption(dual.cards[1].id);await submit('editForm');
  await nav('home');assert.equal(await page.locator('.rankRow').count(),2);
  await act('new');
  await one('#manualForm [name=peer]').fill('果蔬店');
  await one('#manualForm [name=cost]').fill('13.20');
  await one('#manualForm [name=day]').fill('2026-12-26');
  await one('#manualForm [name=cardId]').selectOption(dual.cards[1].id);
  await submit('manualForm');await boot();
  assert.equal(await label('.net'),'¥155.20');
  assert.match(await page.locator('.rankRow').nth(1).innerText(),/35\.20/);
  await click('.cardShortcut');assert.equal(await page.locator('.cardChannel').count(),4);
  await click('.cardChannel[data-value="manual"]');assert.match(await label('.detailSummary'),/13\.20/);
  // A separate, more populated synthetic ledger for year and breakpoint checks.
  await page.evaluate(ledger=>localStorage.setItem('synthetic',JSON.stringify(ledger)),demoLedger());
  await page.setViewportSize({width:1390,height:1080});
  await boot();await layout('home');await shot('home');
  await nav('accounts');await layout('cards');await page.setViewportSize({width:1320,height:720});await shot('cards');
  await page.setViewportSize({width:1390,height:1080});
  await nav('home');await period(12);
  assert.equal(await page.locator('.months .bar').count(),12);
  assert.match(await label('.monthTitle'),/2025.12.*2026.11/);
  await layout('year');await shot('year');
  await click('[data-action=rangeTrend][data-value=cumulative]');
  assert.equal(await page.locator('.dayHit').count(),12);
  await click('[data-action=rangeTrend][data-value=months]');
  await click('.months .bar[data-value="2026-11"]');
  assert.equal(await label('.net'),'¥6,046.30');
  await period(6);await act('theme');await shot('dark');
  await act('privacy');
  assert.doesNotMatch(await label('main'),/¥\s*\d/);
  await act('privacy');await act('theme');
  for(const width of [1720,1366,1220,1166,1100,1024,940,900,800,720,640,480]){
    await page.setViewportSize({width,height:790});
    await nav('home');
    if(width<1166)await one('#periodSelect').selectOption('12');
    else await period(12);
    assert.equal(await page.locator('.bar').count(),12);
    await layout('year '+width);
    if(width===900)await shot('compact');
    await click('.rankRow');await layout('fund '+width);
    await nav('accounts');await layout('methods '+width);
    await nav('import');await layout('import '+width);
  }
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log('PASS • cards, mixed CSV/XLSX, last four, confirmation, signs, attribution, privacy, drill-down/export, archive, reload, duplicate import and 12 sizes.');
}catch(e){
  await shot('issue');
  const error=await page.locator('dialog[open] .formError,.fileError,.notice').allInnerTexts();
  if(error.length)console.log(error.join('\\n').slice(0,260));
  throw e;
}finally{await browser.close();}
