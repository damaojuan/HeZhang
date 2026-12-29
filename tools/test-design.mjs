import assert from 'node:assert/strict';
import path from 'node:path';
import {start,url,captures} from './test-context.mjs';
import {demoLedger} from '../ui/demo.js';

const {browser,page,context,external,errors}=await start();
const snap=async(label,park=true)=>{
  if(park)await page.mouse.move(5,4);
  await page.screenshot({path:path.join(captures,'ui-'+label+'.png'),animations:'disabled'});
};
const nav=async view=>page.locator('[data-to="'+view+'"]').click();
const btn=a=>page.locator('[data-action="'+a+'"]').first();
const mode=key=>page.locator('[data-action="trend"][data-value="'+key+'"]');
const label=selector=>page.locator(selector).first().innerText();
const size=(width,height)=>page.setViewportSize({width,height});
const layoutBad=[];
const measure=async(name)=>{
  const list=await page.evaluate(()=>{
    const overflow=[];
    const nodes=document.querySelectorAll('main,aside,.summaryGrid,.sideStats,.sideSummary,.numeric,.equation,.legend,.legendItem,.structure,.dateCell,.ringReadout,.record,.records,.rhead,.recordAmount,.filters,.flagBody,.pairBody,.tabs,.sources,.importChoices,.batchHead,.projectLocation,.guideCards,.actions,.way,.navItem,.demoStrip,.cardHeading,header,.titleGroup,.periodControls,.monthSwitch,.rankRow,.fundFocus,.managedRow,.fixedWay,dialog[open],.modalBody,.modalFoot');
    for(const el of nodes){
      if(el.scrollWidth>el.clientWidth+3)overflow.push([el.className||el.nodeName,el.scrollWidth-el.clientWidth]);
    }
    for(const el of document.querySelectorAll('.legendItem>span:nth-child(2),.dateCell b')){
      if(el.scrollWidth>el.clientWidth+2)overflow.push(['truncated '+el.parentElement.className,el.scrollWidth-el.clientWidth]);
    }
    return overflow;
  });
  if(list.length)layoutBad.push([name,list.slice(0,5)]);
};
const reload=async()=>{
  await page.goto(url+'index.html');
  await page.waitForSelector('html[data-ready="desktop"]');
};
try{
  await context.addInitScript(({fixture,project})=>{
    window.initialLedgerTheme=sessionStorage.getItem('design-theme')||'light';
    let listener=null;
    window.chrome=window.chrome||{};
    window.chrome.webview={
      addEventListener:(_,cb)=>{listener=cb;},
      postMessage:({op,body,id})=>{
        let value='',error;
        if(op==='read')value=fixture;
        else if(op==='location')value=project;
        else if(op==='appearance'){
          if(sessionStorage.getItem('fail-next')==='1'){
            sessionStorage.removeItem('fail-next');error='外观保存失败';
          }else{
            sessionStorage.setItem('design-theme',body);value=true;
          }
        }else throw new Error('Unexpected bridge write '+op);
        setTimeout(()=>listener({data:{id,value,error,rev:0}}),3);
      }
    };
  },{fixture:JSON.stringify(demoLedger()),project:'合账本演示'});
  await reload();
  assert.equal(await label('.net'),'¥6,046.30');
  assert.equal(await mode('cumulative').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('.dayHit').count(),30);
  assert.ok((await label('.chartFoot')).includes('6,174.30'));
  await snap('paper');
  const key=page.locator('.legendItem').first(),center=page.locator('.ringReadout b');
  const count=await center.innerText(),share=await key.getAttribute('data-percent');
  await key.hover();
  assert.equal(await center.innerText(),share);
  assert.equal(await page.locator('.donut circle.isFocus').count(),1);
  await page.mouse.move(3,4);
  assert.equal(await center.innerText(),count);
  await key.focus();
  assert.equal(await center.innerText(),share);
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#filterCat').inputValue(),await page.evaluate(()=>document.querySelector('.recordKind').innerText.trim()));
  await nav('home');
  await btn('incomeRows').click();
  assert.equal(await page.locator('.tabs .on').getAttribute('data-value'),'income');
  assert.match(await label('.detailSummary'),/实际收入\s*¥13,259\.50/);
  await nav('home');
  await page.locator('.dayHit').nth(16).hover();
  assert.ok(await page.locator('.dayHit').nth(16).locator('.graphTip').isVisible());
  await snap('hover',false);
  await mode('day').click();
  assert.equal(await page.locator('.bar').count(),30);
  await snap('day');
  await page.locator('[data-action="period"][data-value="6"]').click();
  assert.equal(await page.locator('.bar').count(),6);
  await page.locator('[data-action="period"][data-value="1"]').click();
  await mode('calendar').click();
  assert.equal(await page.locator('.dateCell').count(),30);
  await snap('calendar');
  const day=page.locator('.dateCell:enabled').first();
  const date=await day.getAttribute('data-value');
  await day.click();
  assert.equal(await label('.dayChip'),date);
  await nav('home');
  await mode('cumulative').click();
  await btn('privacy').click();
  assert.equal(await label('.net'),'¥ ••••');
  assert.ok(!/¥\s*\d/.test(await label('main')));
  for(const selector of ['.dayHit','.legendItem','.mergeLine']){
    const hints=await page.locator(selector).evaluateAll(a=>a.map(el=>el.title+' '+el.getAttribute('aria-label')));
    assert.ok(!/¥\s*\d/.test(hints.join(' ')));
  }
  await mode('calendar').click();
  assert.ok(!/¥\s*\d/.test(await label('main')));
  await btn('privacy').click();
  await btn('theme').click();
  await page.waitForFunction(()=>sessionStorage.getItem('design-theme')==='dark');
  await reload();
  assert.equal(await btn('theme').getAttribute('aria-checked'),'true');
  assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).colorScheme),'dark');
  assert.equal(await label('.net'),'¥6,046.30');
  await snap('dark');
  await btn('new').click();await snap('dark-entry');await btn('close').click();
  await nav('review');await snap('dark-review');
  await nav('import');await snap('dark-import');
  await nav('data');await snap('dark-data');
  await page.evaluate(()=>sessionStorage.setItem('fail-next','1'));
  await btn('theme').click();await page.waitForSelector('dialog[open]');
  assert.equal(await btn('theme').getAttribute('aria-checked'),'true');
  await btn('close').click();
  await btn('theme').click();
  await page.waitForFunction(()=>sessionStorage.getItem('design-theme')==='light');
  await page.emulateMedia({reducedMotion:'reduce'});
  for(const [w,h] of [[1600,950],[1312,842],[1100,714],[1024,650],[900,600],[800,540],[720,540],[580,470],[480,580]]){
    await size(w,h);
    for(const view of ['home','list','review','accounts','data','import']){
      await nav(view);
      await measure(w+' '+view);
      if([900,720,480].includes(w))await snap('compact-'+w+'-'+view);
      if(view==='home'){
        await mode('calendar').click();
        assert.equal(await page.evaluate(()=>document.getAnimations().length),0);
        await measure(w+' calendar');
        if(w===900)await snap('compact-calendar');
        await mode('cumulative').click();
        await btn('new').click();
        await measure(w+' manual');await btn('close').click();
      }
    }
  }
  console.log('Checks: net, income, category drill-down, calendar, hover, privacy, appearance, reload and reduced motion passed');
  if(layoutBad.length)console.log('Sizing issues:',JSON.stringify(layoutBad));
  assert.equal(layoutBad.length,0);
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log('Layout checks passed across 9 window sizes, no outside requests.');
}catch(e){await snap('design-issue');throw e;}
finally{await browser.close();}
