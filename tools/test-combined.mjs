import assert from 'node:assert/strict';
import path from 'node:path';
import {start,url,captures} from './test-context.mjs';
import {uuid} from '../ui/values.js';
import {emptyLedger,stageImports,validate} from '../ui/ledger.js';
function sample(){
  const day='2026-09-14',card='招商银行储蓄卡(1234)';
  const order=(id,peer,cents,extra={})=>({id,source:'ali',day,time:'19:28:30',flow:'out',cents,method:card,
    type:'日用购物',peer,desc:'商品订单',trade:uuid(),merchant:'',balance:null,status:'交易成功',memo:'',...extra});
  const bank=(id,cents,extra={})=>order(id,'杏林集市 · 合并付款',cents,{source:'cmb',time:'',method:'',desc:'快捷支付',type:'',trade:'',status:'',...extra});
  const rows=[
    order('a','松竹家居',1650,{method:card+'&余额宝'}),
    order('b','山屿百货',13820,{time:'19:28:25'}),
    order('c','桥边咖啡',4530,{time:'19:28:24',type:'餐饮美食'}),
    bank('charge',19400),bank('sweep',19400,{desc:'朝朝宝转出',flow:'in',peer:'投资'}),
    order('d','青叶书店',2300,{source:'wx',type:'学习办公',time:'10:12:00'}),
    order('e','风铃文具',3700,{source:'wx',type:'学习办公',time:'10:14:00'}),
    bank('other',6000,{peer:'山丘书城'}),
    order('f','小北书屋',1900,{day:'2026-09-13',time:'19:29:00'})
  ];
  return validate(stageImports(emptyLedger(),Array.from(Map.groupBy(rows,r=>r.source).values(),rows=>({source:rows[0].source,name:'示例账单.csv',rows,warnings:[],issues:[]}))).ledger);
}
const {browser,page,context,external,errors}=await start();
const one=s=>page.locator(s).first();
const click=s=>one(s).click();
const act=a=>click('[data-action="'+a+'"]');
const nav=p=>click('[data-to="'+p+'"]');
const open=id=>click('.record[data-id="'+id+'"]');
const label=s=>one(s).innerText();
const saved=()=>page.evaluate(()=>JSON.parse(window.fixture));
const checks=()=>page.locator('[data-order]:checked').count();
const snap=async key=>{
  await page.mouse.move(1,1);
  await page.screenshot({path:path.join(captures,'ui-combined-'+key+'.png'),animations:'disabled'});
};
const layout=async context=>{
  const over=await page.evaluate(()=>[...document.querySelectorAll('dialog[open],.modalBody,.modalFoot,#checkout,#checkoutList,.checkoutOrder,.checkoutMath,.checkoutEntry,.checkoutBank,.checkoutSummary,.checkoutFlag,.recordAmount,.cardFundingTop,.cardEvidence,.recordSource,.detailSummary')].filter(el=>el.scrollWidth>el.clientWidth+3).map(el=>[el.id||el.className,el.scrollWidth-el.clientWidth]));
  assert.deepEqual(over,[],context+' overflow: '+JSON.stringify(over));
};
const startApp=async()=>{
  await page.goto(url+'index.html');
  await page.waitForSelector('html[data-ready="desktop"]');
};
try{
  await context.addInitScript(fixture=>{
    let listener=null;
    window.chrome=window.chrome||{};
    window.fixture=localStorage.getItem('example')||fixture;
    window.chrome.webview={
      addEventListener:(_,cb)=>{listener=cb;},
      postMessage:({op,id,body})=>{
        if(!['read','location','appearance','save'].includes(op))throw Error('Unexpected bridge request '+op);
        if(op==='save'){window.fixture=body;localStorage.setItem('example',body);}
        setTimeout(()=>listener({data:{id,value:op==='read'?window.fixture:op==='location'?'':true,rev:1}}),1);
      }
    };
  },JSON.stringify(sample()));
  await startApp();
  await nav('list');await open('charge');
  assert.equal(await page.locator('.checkoutEntry').count(),1);
  assert.equal(await page.locator('.repayDetail').count(),1);
  await layout('entry');await snap('detail');
  await act('checkout');
  assert.equal(await checks(),3);
  assert.equal(await label('#checkoutTotal'),'¥200.00');
  assert.equal(await label('#checkoutOther'),'余额宝');
  assert.equal(await label('#checkoutBalance'),'¥6.00');
  assert.equal(await one('[data-share=a]').inputValue(),'10.50');
  await layout('suggestion');await snap('orders');
  for(const [width,height] of [[1024,680],[826,640],[610,720],[420,710]]){
    await page.setViewportSize({width,height});await layout('width '+width);
    if(width===420||width===1024)await snap('width'+width);
  }
  await page.setViewportSize({width:1312,height:842});
  await one('[data-share=a]').fill('10.51');
  assert.ok(await one('#checkoutSave').isDisabled());
  await one('[data-share=a]').fill('10.5');
  assert.ok(await one('#checkoutSave').isEnabled());
  await click('#checkoutExpand');
  await click('[data-order=b]');assert.equal(await checks(),2);
  assert.ok(await one('#checkoutSave').isDisabled());
  await click('#checkoutGuess');assert.equal(await checks(),3);
  await act('close');
  assert.equal((await saved()).combined.length,0);
  await nav('review');
  await layout('flag');await snap('pending');
  await click('.checkoutFlag [data-action=checkout]');
  await act('saveCheckout');
  await page.waitForSelector('dialog[open]',{state:'hidden'});
  const savedGroup=(await saved()).combined[0];
  assert.equal(savedGroup.bank,'charge');assert.equal(savedGroup.orders.length,3);
  assert.equal(savedGroup.orders.find(p=>p.id==='a').cents,1050);
  await act('undo');
  await page.waitForSelector('.checkoutFlag');assert.equal((await saved()).combined.length,0);
  await nav('list');await open('c');await act('checkout');
  assert.equal(await checks(),3);
  await act('saveCheckout');
  await page.waitForSelector('.record[data-id=charge]',{state:'detached'});
  await startApp();
  // The unrelated two-minute checkout has not been confirmed yet.
  assert.equal(await label('.net'),'¥339.00');
  await click('.cardShortcut');
  assert.ok((await label('.cardOriginal')).includes('333.00'));
  assert.equal(await label('.record[data-id=a] .amount'),'−¥10.50');
  await layout('card');await snap('card');
  await nav('review');await click('[data-action=reviewTab][data-tab=links]');
  assert.equal(await page.locator('.groupCard').count(),1);
  await layout('group');await snap('group');
  await click('.groupItem[data-id=b]');
  assert.match(await label('.modalBody .checkoutSummary'),/余额宝 ¥6.00/);
  await layout('receipt');
  await click('dialog [data-action=apartGroup]');await act('confirmApartGroup');
  await page.waitForSelector('.groupCard',{state:'detached'});
  assert.equal((await saved()).combined.length,0);
  await nav('list');await act('theme');await open('charge');await act('checkout');
  await layout('dark');await snap('dark');await act('close');
  await act('privacy');await open('charge');
  assert.doesNotMatch(await label('dialog'),/200\.00|194\.00|6\.00/);
  await act('checkout');
  assert.equal(await page.locator('[data-share]').count(),0);
  await act('close');await act('privacy');await act('theme');
  await open('d');await act('checkout');
  await click('[data-action=checkout][data-bank=other]');
  assert.equal(await checks(),1);
  await click('[data-order=e]');assert.equal(await checks(),2);
  await layout('manual');await snap('manual');
  await act('saveCheckout');
  assert.equal((await saved()).combined.length,0);
  await act('saveCheckout');await page.waitForSelector('dialog[open]',{state:'hidden'});
  assert.equal((await saved()).combined[0].bank,'other');
  await nav('home');assert.equal(await label('.net'),'¥473.00');await nav('list');
  await open('charge');await act('checkout');await click('#checkoutExpand');
  await one('#checkoutQuery').fill('小北');
  assert.equal(await page.locator('[data-order=f]').count(),0);
  await page.selectOption('#checkoutDate','week');assert.equal(await page.locator('[data-order=f]').count(),1);
  await act('saveCheckout');assert.equal(await checks(),3);
  assert.equal((await saved()).combined.length,1);
  await act('close');
  await context.addInitScript(()=>{window.initialCheckoutReview='2026-09-14T19:28';});
  const before=await saved();
  await startApp();
  assert.equal(await page.title(),'合账本 · 合并多笔订单');
  assert.equal(await checks(),3);
  assert.equal(await label('#checkoutOther'),'余额宝');
  assert.deepEqual(await saved(),before);
  await act('close');assert.equal(await page.title(),'合账本');
  await page.evaluate(()=>{localStorage.removeItem('example');});
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log('PASS • multi-order selection, exact and mixed shares, save/undo/reload/split, suggestions, privacy, date filter and five layouts.');
}catch(error){await snap('issue');throw error;}
finally{await browser.close();}
