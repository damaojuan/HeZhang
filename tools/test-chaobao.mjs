import assert from 'node:assert/strict';
import {start,url} from './test-context.mjs';
const f=(name,rows)=>({name,mimeType:'text/csv',buffer:Buffer.from('\ufeff'+rows.join('\r\n')+'\r\n','utf8')});
const cmb=f('招商银行-测试.csv',[
  '记账日期,币种,交易金额,联机余额,交易摘要,对手信息',
  '2026-12-25,CNY,+3.00,103.00,朝朝宝转出,投资',
  '2026-12-25,CNY,-3.00,100.00,快捷支付,万木早餐',
  '2026-12-25,CNY,-6.00,94.00,朝朝宝转入,投资',
  '2026-12-25,CNY,+3.00,97.00,朝朝宝转出,投资',
  '2026-12-25,CNY,+0.60,97.60,朝朝宝收益转入,投资',
  '2026-12-25,CNY,-0.10,97.50,朝朝宝赎回手续费,投资'
]);
const wx=f('微信支付-测试.csv',[
  '交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态,交易单号,商户单号,备注',
  '2026-12-25 08:02:00,商户消费,万木早餐,双人早餐,支出,3.00,招商银行储蓄卡(1234),支付成功,400001,554433,/',
  '2026-12-25 08:12:00,转账,模拟朋友,早饭分摊,收入,1.50,零钱,已收钱,400002,554434,/'
]);
const {browser,context,page,external,errors}=await start({viewport:{width:1060,height:720}});
const loc=s=>page.locator(s).first();
const tap=s=>loc(s).click();
const act=a=>tap(`[data-action="${a}"]`);
const nav=key=>tap(`[data-to="${key}"]`);
const idle=()=>page.waitForSelector('body:not(.busy):not(:has(dialog[open]))');
const check=async (sel,expected)=>assert.equal((await loc(sel).innerText()).trim(),expected,sel);
const load=async()=>page.waitForSelector('html[data-ready=desktop] .net');
const state=()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('ledger')||'{}'));
try{
  await context.addInitScript(()=>{
    let listener,rev=0;
    window.chrome=window.chrome||{};
    window.chrome.webview={addEventListener:(_,fn)=>{listener=fn;},postMessage:({op,id,body,rev:expected})=>{
      let value,error;
      if(op==='read')value=sessionStorage.getItem('ledger')||'';
      else if(op==='save'&&rev===expected){sessionStorage.setItem('ledger',body);rev++;value=true;}
      else if(op==='csv'){sessionStorage.setItem('csv',body);value=true;}
      else if(op==='location')value='';
      else error='模拟测试未知操作';
      setTimeout(()=>listener({data:{id,value,error,rev}}),8);
    }};
  });
  await page.goto(url+'index.html');await page.waitForSelector('html[data-ready=desktop]');
  await nav('import');await page.locator('#incoming').setInputFiles([cmb,wx]);
  await page.waitForSelector('.previewTop');
  assert.deepEqual(await page.locator('.previewNums b').allInnerTexts(),['8','0','1','1']);
  await act('commitImport');await load();
  await check('.net','¥3.10');await check('.sideStats strong','¥2.10');
  await check('[data-to=review] b','1');
  const original=await state();
  assert.equal(original.batches.flatMap(b=>b.rows).length,8);
  await page.reload();await load();assert.deepEqual(await state(),original);
  assert.doesNotMatch(await loc('.latest').innerText(),/朝朝宝转出|朝朝宝转入/);
  await act('rules');assert.match(await loc('dialog').innerText(),/朝朝宝转入/);await act('close');
  await nav('list');await tap('[data-action=kind][data-value=transfer]');await loc('#query').fill('朝朝宝');
  await page.waitForFunction(()=>document.querySelectorAll('.record').length===3);
  assert.match(await loc('.detailSummary').innerText(),/净支出\s*¥0\.00/);
  await act('detail');assert.match(await loc('dialog').innerText(),/活期与朝朝宝之间的划转/);
  assert.equal(await page.locator('dialog [data-action=repay],dialog [data-action=findPair]').count(),0);
  await act('close');await act('exportCsv');await act('confirmCsv');await idle();
  const csv=await page.evaluate(()=>sessionStorage.getItem('csv'));
  assert.equal(csv.split('\r\n').filter(Boolean).length,4);
  assert.equal(csv.match(/"内部转账","内部转账"/g)?.length,3);
  await nav('review');await check('.returnTag','核对转入');assert.equal(await page.locator('.flagCard').count(),1);
  assert.doesNotMatch(await loc('.stack').innerText(),/朝朝宝/);
  await tap('[data-tab=links]');await check('.pairTitle .tag','自动合并');
  assert.equal(await page.locator('.pairCard').count(),1);assert.match(await loc('.pairCard').innerText(),/万木早餐/);
  await tap('[data-tab=pending]');await act('repay');
  assert.doesNotMatch(await loc('#returnOptions').innerText(),/朝朝宝转入|朝朝宝转出/);
  await loc('#returnSearch').fill('万木早餐');await act('pickReturn');
  await tap('button[form=returnForm]');await idle();await nav('home');
  await check('.net','¥1.60');await check('.sideStats strong','¥0.60');
  assert.equal(await page.locator('[data-to=review] b').count(),0);
  await page.reload();await load();await check('.net','¥1.60');assert.deepEqual((await state()).batches,original.batches);
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log('PASS • synthetic CMB & WeChat import, internal movements, review, totals, CSV, receipt allocation and reload');
}finally{await browser.close();}

