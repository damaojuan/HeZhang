import assert from 'node:assert/strict';
import path from 'node:path';
import {start,url,captures} from './test-context.mjs';
import {uuid} from '../ui/values.js';
import {emptyLedger,stageImports,validate} from '../ui/ledger.js';
import {reconcile} from '../ui/match.js';
import {assignReturn} from '../ui/reimburse.js';
const day='2026-11-21';
function sample(){
  const wx=(extra={})=>({id:uuid(),source:'wx',day,time:'08:30:10',flow:'out',cents:20000,method:'招商银行储蓄卡(1234)',
    type:'商户消费',peer:'林间火锅',desc:'聚餐',trade:uuid(),merchant:'',balance:null,status:'支付成功',memo:'',...extra});
  const bank=(extra={})=>wx({source:'cmb',time:'',method:'',desc:'快捷支付',type:'',trade:'',status:'',...extra});
  const sweep=(cents)=>bank({flow:'in',cents,desc:'朝朝宝转出',peer:'投资'});
  const purchase=wx(),friend=wx({time:'10:35:00',flow:'in',cents:8000,method:'零钱',type:'转账',peer:'小夏',desc:'聚餐分摊',status:'已收钱'});
  const rows=[purchase,bank(),sweep(18000),friend,
    wx({source:'ali',time:'13:49:00',peer:'桥边书店',cents:3800,desc:'书籍'}),
    bank({peer:'支付宝-桥边书店',cents:3800}),sweep(3800),
    wx({time:'17:25:00',source:'ali',peer:'松林茶室',cents:1650,desc:'热饮'}),
    bank({peer:'青禾超市',cents:6500,desc:'银联消费'}),sweep(5000),
    wx({time:'18:18:10',method:'零钱',peer:'森野面馆',cents:2600,desc:'晚餐'}),
    wx({type:'退款',flow:'in',status:'退款成功',cents:1500,time:'19:23:46',desc:'部分退款'}),
    bank({flow:'in',cents:1500,desc:'消费退款'}),
    bank({cents:50000,desc:'朝朝宝转入',peer:'投资'}),
    bank({cents:1500,desc:'账户结息',peer:'存款利息',flow:'in'}),
    wx({type:'零钱充值',desc:'零钱充值',peer:'零钱',time:'20:17:20',cents:23000}),
    bank({peer:'财付通-零钱',cents:23000}),
    bank({day:'2026-10-28',peer:'晨曦咖啡',cents:1900,desc:'银联消费'})];
  const files=Array.from(Map.groupBy(rows,r=>r.source).values(),r=>({source:r[0].source,name:'模拟账单.csv',rows:r,warnings:[],issues:[]}));
  const state=validate(stageImports(emptyLedger(),files).ledger);
  return validate(assignReturn(state,reconcile(state),purchase.id,friend.id,8000));
}
const {browser,page,context,external,errors}=await start();
const loc=selector=>page.locator(selector).first();
const click=selector=>loc(selector).click();
const act=action=>click('[data-action="'+action+'"]');
const nav=page=>click('[data-to="'+page+'"]');
const label=s=>loc(s).innerText();
const part=name=>click('.cardFunding [data-action="cardPart"][data-value="'+name+'"]');
const rows=()=>page.locator('.record').count();
const snap=async key=>{
  await page.mouse.move(5,2);
  await page.screenshot({path:path.join(captures,'ui-card-'+key+'.png'),animations:'disabled'});
};
const hidden=async()=>{
  const text=await page.locator('main,dialog[open]').allTextContents();
  const titles=await page.locator('[title],[aria-label]').evaluateAll(list=>list.map(el=>el.title+' '+el.getAttribute('aria-label')).join(' '));
  assert.doesNotMatch(text.join(' ')+titles,/¥\s*\d|319\.50|303\.00|224\.50|250\.50/);
};
const layout=async state=>{
  const over=await page.evaluate(()=>[...document.querySelectorAll('main,.cardFunding,.cardFundingTop,.cardChannels,.cardEvidenceList,.cardEvidence,.cardChannel,.cardOffset,.cardOriginal,.cardFoot,.sources,.checks,.record,.recordAmount,.directNote,.detailSummary,.sourceStats,.sourceStats>div,.filter,.modalBody,dialog[open]')].filter(el=>el.scrollWidth>el.clientWidth+3).map(el=>[el.className,el.scrollWidth-el.clientWidth]));
  assert.deepEqual(over,[],state+' overflow: '+JSON.stringify(over));
};
try{
  await context.addInitScript(fixture=>{
    let listener=null;
    window.chrome=window.chrome||{};
    window.chrome.webview={
      addEventListener:(_,cb)=>{listener=cb;},
      postMessage:({op,id})=>{
        if(!['read','location','appearance'].includes(op))throw Error('Unexpected ledger write '+op);
        setTimeout(()=>listener({data:{id,value:op==='read'?fixture:op==='appearance'?true:'',rev:0}}),1);
      }
    };
  },JSON.stringify(sample()));
  await page.goto(url+'index.html');await page.waitForSelector('html[data-ready="desktop"]');
  assert.equal(await label('.net'),'¥250.50');
  assert.ok((await label('.cardShortcut')).includes('319.50'));
  await click('.cardShortcut');
  assert.equal(await loc('#filterSource').inputValue(),'cmb');
  assert.equal(await loc('.tabs .on').getAttribute('data-value'),'expense');
  assert.equal(await label('.cardOriginal'),'¥319.50');
  assert.equal(await rows(),4);
  assert.match(await label('.cardEvidenceList'),/有银行扣款 3 笔\s*¥303\.00\s*仅平台标注 1 笔\s*¥16\.50/);
  assert.match(await label('.cardOffset'),/¥15\.00[\s\S]*¥80\.00[\s\S]*¥224\.50/);
  assert.match(await label('.detailSummary'),/付款原额\s*¥319\.50/);
  assert.equal(await page.locator('.cardMarked').count(),1);
  assert.match(await label('.record:has(.repaidLine) .recordAmount'),/−¥200\.00\s*承担 ¥120\.00/);
  await snap('account');
  await part('platform');assert.equal(await rows(),1);assert.match(await label('.detailSummary'),/16\.50/);
  await part('statement');assert.equal(await rows(),3);assert.match(await label('.detailSummary'),/303\.00/);
  await part('wx');assert.equal(await rows(),1);assert.ok((await label('.record')).includes('林间火锅'));
  await part('ali');assert.equal(await rows(),2);assert.match(await label('.detailSummary'),/54\.50/);
  await loc('#query').fill('桥边');assert.equal(await rows(),1);
  await loc('#query').fill('');await part('cmb');assert.equal(await rows(),1);
  await act('clearPart');assert.equal(await rows(),4);
  await act('cardSweeps');assert.equal(await rows(),4);
  assert.equal(await loc('.tabs .on').getAttribute('data-value'),'transfer');
  assert.match(await label('.detailSummary'),/个人净支出\s*¥0\.00/);
  await act('clearPart');assert.equal(await rows(),5);
  await act('cardRefunds');assert.equal(await rows(),1);assert.match(await label('.detailSummary'),/15\.00/);
  await act('cardAll');await act('prevMonth');
  assert.equal(await label('.cardOriginal'),'¥19.00');assert.equal(await rows(),1);
  await act('nextMonth');assert.equal(await label('.cardOriginal'),'¥319.50');
  await page.selectOption('#filterSource','direct');assert.equal(await rows(),1);
  assert.match(await label('.directNote'),/未合并[\s\S]*319\.50/);
  await click('.directNote .link');assert.equal(await rows(),4);
  await act('privacy');await hidden();
  await nav('home');await hidden();await act('coverage');await hidden();await act('close');await act('privacy');
  await act('coverage');await snap('dialog');
  await click('[data-action=sourceNet][data-source=direct]');assert.equal(await loc('#filterSource').inputValue(),'direct');
  await act('sourceNet');assert.equal(await rows(),4);
  await act('theme');await snap('dark');
  for(const [width,height] of [[1550,920],[1180,720],[1024,650],[900,620],[740,540],[560,520],[480,580]]){
    await page.setViewportSize({width,height});
    await nav('home');await layout('home '+width);
    await act('coverage');await layout('dialog '+width);
    await click('[data-action=sourceNet][data-source=cmb]');await layout('card '+width);
    if(width===900||width===480)await snap('account'+width);
    await part('platform');await layout('filtered '+width);
    await page.selectOption('#filterSource','direct');await layout('direct '+width);
  }
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log('PASS • CMB card breakdown, cross-month navigation, channel and evidence filters, privacy, 7 sizes, no ledger writes.');
}catch(e){await snap('issue');throw e;}
finally{await browser.close();}
