
import assert from 'node:assert/strict';
import path from 'node:path';
import {demoLedger} from '../ui/demo.js';
import {start,url,captures} from './test-context.mjs';
const {browser,page,errors,external}=await start({viewport:{width:1376,height:960}});
const nav=key=>page.locator('aside [data-to="'+key+'"]').first().click();
const shot=async key=>{
 await page.mouse.move(3,3);
 await page.screenshot({animations:'disabled',path:path.join(captures,'ui-accounts-'+key+'.png')});
};
try{
 await page.addInitScript(()=>{
  window.chrome=window.chrome||{};
  let signal;
  window.proof=[];
  window.chrome.webview={
   addEventListener:(_,cb)=>{signal=cb;},
   postMessage:({id,op})=>{
    window.proof.push(op);
    if(!['read','location'].includes(op))throw Error('Unexpected request '+op);
    const value=op==='read'?sessionStorage.getItem('mock')||'':'';
    setTimeout(()=>signal({data:{id,value,rev:0}}),3);
   }
  };
 });
 await page.goto(url+'index.html');
 await page.waitForSelector('html[data-ready="desktop"]');
 assert.equal(await page.locator('.demoStrip').count(),0);
 assert.equal(await page.locator('aside [data-action="demo"]').count(),1);
 assert.equal(await page.locator('.record').count(),0);
 await shot('empty');
 const main=page.locator('main');
 assert.equal(await main.locator('.guideCard').count(),4);
 await main.locator('[data-action=newCard]').click();
 assert.match(await page.locator('#modalTitle').innerText(),/添加银行卡/);
 await page.keyboard.press('Escape');
 await main.locator('[data-action=guide][data-source=bank]').click();
 assert.equal(await page.locator('.formatSample').count(),1);
 assert.equal(await page.locator('#modalTitle').innerText(),'银行卡账单格式');
 assert.doesNotMatch(await page.locator('body').innerText(),/招商银行|招行|一卡通/);
 await page.keyboard.press('Escape');
 const checkFit=async width=>{
  await page.setViewportSize({width,height:830});
  const fail=await page.evaluate(()=>Array.from(document.querySelectorAll('html,main,.heroCopy,.guideCard,.guideCard>div,.welcomeTip,.reasonRow,.reasonRow p')).filter(x=>x.scrollWidth>x.clientWidth+1).map(x=>x.className||x.tagName));
  assert.deepEqual(fail,[],'水平溢出 '+width+' '+fail.join(','));
 };
 for(const width of [1850,1376,1210,1166,1164,1024,960,860,760,640,540,415])await checkFit(width);
 await page.setViewportSize({width:1376,height:960});
 await nav('accounts');
 assert.equal(await page.locator('.fixedWay').count(),2);
 assert.equal(await page.locator('.managedRow').count(),0);
 assert.ok((await page.locator('main').innerText()).includes('添加第一张银行卡'));
 await shot('fresh');
 await nav('import');
 assert.ok((await page.locator('main').innerText()).includes('还没有导入记录'));
 await shot('files');
 await main.locator('[data-action=guide][data-source=credit]').click();
 assert.equal(await page.locator('#modalTitle').innerText(),'信用卡账单格式');
 assert.match(await page.locator('dialog[open]').innerText(),/逐笔交易/);
 await page.keyboard.press('Escape');
 await nav('home');
 await main.locator('.welcomeTip [data-action=demo]').click();
 await page.locator('.demoStrip').waitFor();
 await page.locator('.estimateHint').click();
 assert.match(await page.locator('#modalTitle').innerText(),/暂计/);
 await shot('reasons');
 await checkFit(1050);
 await checkFit(640);
 await page.setViewportSize({width:1376,height:960});
 await page.locator('.reasonRow [data-action=reviewTab]').click();
 assert.equal(await page.locator('dialog[open]').count(),0);
 assert.match(await page.locator('main').innerText(),/待核对/);
 await page.locator('aside [data-action=exitDemo]').click();
 await page.locator('.demoStrip').waitFor({state:'hidden'});
 await nav('accounts');
 assert.equal(await page.locator('.managedRow').count(),0);
 const ops=await page.evaluate(()=>window.proof);
 assert.ok(ops.includes('read'));
 assert.equal(ops.includes('save'),false);
 // An incomplete synthetic import exercises both shortcuts. No user files are opened.
 const sample=demoLedger();
 sample.batches=sample.batches.filter(b=>b.source==='wx');
 sample.batches[0].warnings=['模拟提示，检查日期范围'];
 await page.evaluate(value=>sessionStorage.setItem('mock',JSON.stringify(value)),sample);
 await page.reload();
 await page.waitForSelector('html[data-ready="desktop"]');
 await page.locator('.estimateHint').click();
 assert.match(await page.locator('.reasonList').innerText(),/支付宝.*银行卡.*不需要补录/);
 await page.locator('.reasonRow [data-action=coverage]').click();
 assert.match(await page.locator('#modalTitle').innerText(),/账单来源/);
 await page.keyboard.press('Escape');
 await page.locator('.estimateHint').click();
 await page.locator('.reasonRow [data-action=importHistory]').click();
 assert.equal(await page.evaluate(()=>document.activeElement.id),'importHistory');
 assert.ok(await page.locator('#importHistory').evaluate(el=>el.getBoundingClientRect().top<innerHeight));
 assert.match(await page.locator('.batchHistory').innerText(),/模拟提示/);
 assert.equal(external.length,0);
 assert.equal(errors.length,0);
 console.log('Passed: fresh start, 0 transactions, 0 cards, 0 imports, 2 default channels, demo off and isolated. Onboarding, bank guide, 12 widths and all three estimate routes. No save or network requests.');
}finally{await browser.close()}
