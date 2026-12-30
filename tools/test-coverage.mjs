// Simulated desktop, documents and dates only. No financial data is needed.
import assert from 'node:assert/strict';
import path from 'node:path';
import {start,url,captures} from './test-context.mjs';
import {saveCard} from '../ui/accounts.js';
import {emptyLedger,validate} from '../ui/ledger.js';
import {coverageHistory} from '../ui/coverage.js';

const {browser,context,page,errors,external}=await start({reducedMotion:'reduce'});
const d=n=>new Date(Date.UTC(2026,11,n)).toISOString().slice(0,10);
const headers={
  wx:'交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态,交易单号',
  ali:'交易时间,交易分类,交易对方,商品说明,收/支,金额,收/付款方式,交易状态,交易订单号',
  bank:'交易日期,交易金额,交易摘要,交易对方,发卡行,卡号后四位,卡种'
};
const titles={wx:'微信支付',ali:'支付宝',bank:'银行卡'};
function statement(source,lo,hi,from=lo,to=hi){
  const data=[];
  if(from)data.push('起始时间：['+d(from)+' 00:00:00] 终止时间：['+d(to)+' 23:59:59]');
  data.push(headers[source]);
  for(let i=lo;i<=hi;i++)data.push(d(i)+(source==='bank'?',-10.00,银联支付,公园书店,中国工商银行,0001,储蓄卡':
    ' 14:08:39,商户消费,面包店,长棍面包,支出,9.90,'+(source==='wx'?'零钱':'余额')+',支付成功,sim-'+source+i));
  return {name:titles[source]+'账单.csv',mimeType:'text/csv',buffer:Buffer.from('\ufeff'+data.join('\r\n'))};
}
const initial=saveCard(emptyLedger(),{bank:'中国工商银行',tail:'0001',type:'debit',nick:'日常卡'});
const action=a=>page.locator('button[data-action="'+a+'"]').first();
const act=a=>action(a).click();
const nav=()=>page.locator('aside [data-to="import"]').click();
const shown=async()=>page.locator('.rangePanel').innerText();
const stored=async()=>validate(await page.evaluate(()=>JSON.parse(window.fixture)));
const bank=async()=>coverageHistory(await stored()).list.find(a=>a.source==='bank');
const pick=async(...files)=>{
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),act('choose')]);
  await chooser.setFiles(files);
  await page.waitForSelector('.previewTop');
  assert.deepEqual(await page.locator('.fileError').allInnerTexts(),[]);
};
const apply=async(dates=false)=>{
  const box=page.locator('#acceptWarnings');
  if(await box.count())await box.check();
  await act('commitImport');
  await page.waitForSelector('.previewTop',{state:'hidden'});
  if(!dates)await nav();
};
const details=async()=>page.locator('.rangeTable tbody tr').filter({hasText:'0001'}).locator('button').click();
const form=async()=>{
  await page.locator('[form=periodForm]').click();
  await page.waitForSelector('dialog[open]',{state:'hidden'});
};
async function shot(name,width=1312){
  await page.setViewportSize({width,height:860});
  await page.locator('.rangePanel').scrollIntoViewIfNeeded();
  await page.mouse.move(1,1);
  const overflow=await page.evaluate(()=>[...document.querySelectorAll('main,.rangePanel,.rangeTable,td,th,.modalBody,.rangeItem,.previewBottom,.rangeFile')].filter(n=>!n.closest('thead')&&n.scrollWidth-n.clientWidth>3).map(n=>[n.className||n.tagName,n.scrollWidth,n.clientWidth]));
  assert.deepEqual(overflow,[],name);
  await page.locator('.rangePanel').screenshot({path:path.join(captures,'coverage-'+name+'.png'),animations:'disabled'});
}
try{
  await context.addInitScript(initial=>{
    let callback;
    window.chrome=window.chrome||{};
    window.fixture=localStorage.getItem('test')||initial;
    window.chrome.webview={
      addEventListener:(_,fn)=>{callback=fn;},
      postMessage:({op,id,body})=>{
        if(!['read','save','location','appearance'].includes(op))throw Error('Unexpected bridge request '+op);
        if(op==='save'){window.fixture=body;localStorage.setItem('test',body);}
        setTimeout(()=>callback({data:{id,value:op==='read'?window.fixture:op==='location'?'':true,rev:1}}),2);
      }
    };
  },JSON.stringify(initial));
  const boot=async()=>{await page.goto(url+'index.html');await page.waitForSelector('html[data-ready="desktop"]');await nav();};
  await boot();
  assert.match(await shown(),/账单完整性检查/);
  await pick(...Object.keys(headers).map(s=>statement(s,1,25)));
  assert.equal((await shown()).match(/首次导入/g)?.length,3);
  await apply();
  const first=await stored();
  assert.equal(first.statementRanges.length,3);
  assert.equal((await bank()).next,d(26));
  const files=[statement('wx',20,35),statement('ali',26,35),statement('bank',30,35)];
  await pick(...files);
  assert.match(await shown(),/重叠 6 天/);
  assert.match(await shown(),/跳过 6 条重复流水/);
  assert.match(await shown(),/日期连续/);
  assert.match(await shown(),/可能遗漏 4 天/);
  assert.match(await shown(),/2026-12-26 至 2026-12-29/);
  await shot('preview');
  await shot('preview-compact',960);
  await shot('preview-small',790);
  await page.setViewportSize({width:1312,height:860});
  await page.locator('.fileBlock').last().locator('[data-action=editRange]').click();
  await page.locator('#periodForm [name=from]').fill(d(26));
  await form();
  assert.doesNotMatch(await shown(),/可能遗漏/);
  await page.locator('.fileBlock').last().locator('[data-action=editRange]').click();
  await act('resetRange');
  assert.match(await shown(),/可能遗漏 4 天/);
  await act('cancelImport');
  assert.deepEqual(await stored(),first);
  await pick(...files);await apply();await boot();
  assert.match(await shown(),/可能遗漏 4 天/);
  assert.equal((await bank()).days,4);
  await shot('history');
  await act('theme');
  await shot('history-dark',995);
  await act('theme');
  await details();
  await page.locator('dialog').screenshot({path:path.join(captures,'coverage-details.png')});
  await act('quietRange');await act('commitQuiet');
  await page.waitForSelector('dialog[open]',{state:'hidden'});
  assert.equal((await bank()).days,0);
  await details();await act('removeRange');
  await page.waitForSelector('dialog[open]',{state:'hidden'});
  assert.equal((await bank()).days,4);
  await details();await act('editRange');
  await page.locator('#periodForm [name=from]').fill(d(26));
  await form();
  assert.equal((await bank()).days,0);
  await act('undo');
  await page.waitForSelector('.rangeBadge.warn');
  assert.equal((await bank()).days,4);
  await pick(statement('bank',26,29));
  assert.match(await shown(),/本次补齐 4 天/);
  await apply();
  const complete=await stored();
  assert.equal((await bank()).days,0);
  await pick(statement('bank',30,35,30,40));
  assert.match(await action('commitImport').innerText(),/仅保存账单范围/);
  await apply(true);
  assert.equal((await bank()).next,d(41));
  assert.deepEqual((await stored()).batches,complete.batches);
  await pick(statement('bank',30,35,30,40));
  assert.equal(await action('commitImport').count(),0);
  await act('cancelImport');
  await pick(statement('ali',37,39,0));
  assert.match(await shown(),/估算/);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log('PASS date coverage, duplicate-only updates, corrections, undo and gap repair. No outside requests.');
}finally{await browser.close();}
