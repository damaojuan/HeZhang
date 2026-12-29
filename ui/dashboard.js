import {money,tool,btn,cats,table,guideCards,sourceMark,sourceText,monthLabel,blank} from './components.js';
import {accountRank} from './accounts-view.js';
import {timeline} from './match.js';
import {sum,pad,escapeText as h,today,periodWord} from './values.js';
import {icon as i} from './icons.js';
import {personalAmount} from './reimburse.js';

export function welcome(m){
  const cards=(m.ledger?.cards||[]).filter(c=>!c.archived);
  const setup=cards.length
    ?btn('nav','已登记 '+cards.length+' 张卡','WalletCards','btn','data-to="accounts"')
    :btn('newCard','添加银行卡','CreditCard','btn');
  const receipt=(src,name,amt)=>`<div>${sourceMark(src,true)}<span>${name}</span><b>${amt}</b></div>`;
  return `<section class="welcome">
    <div class="heroCopy">
      <h2>一笔消费，<br>只算一次<span>。</span></h2>
      <p>把微信、支付宝和银行卡账单放在一起，<br>看清每个月自己花了多少。</p>
      <div class="actions">${btn('goImport','导入账单','Upload','btn primary')}${setup}</div>
      <div class="welcomeTip">${btn('demo','先看演示','Play','link')}<span>${cards.length?'导入时会按尾号匹配已登记的卡':'添加银行卡只需卡号后四位'}</span></div>
    </div>
    <div class="example" aria-label="示例，两条 68 元的流水合并为一笔消费">
      <div class="samplePaper">
        <div class="receiptTitle">${i('ReceiptText',19)} 合并示例 <span>2 → 1</span></div>
        ${receipt('wx','微信支付','¥68.00')}${receipt('cmb','招商银行','¥68.00')}
        <div class="receiptSum"><span>实际支出</span><strong>¥68.00</strong></div>
        <div class="receiptEnd" aria-hidden="true">${i('GitMerge',15)} 已合并 <span></span></div>
      </div>
    </div>
  </section>
  <div class="sectionTitle"><h2>如何获取账单</h2>${btn('rules','统计口径'+i('ChevronRight',14),'','link')}</div>
  ${guideCards()}
  <div class="tipLine">${i('ShieldCheck',16)}<span>文件在本机处理，可直接拖入账单或 ZIP 压缩包。</span></div>`;
}

function figure(value,m) {
  if(m.hide)return money(value,m);
  const [digits,decimal]=money(value,m).split('.');
  return `<span class="unit">${value<0?'−¥':'¥'}</span>${digits.replace(/[^0-9,]/g,'')}<span class="decimal">.${decimal}</span>`;
}
const sized=v=>Math.abs(v)>=1e11?'wide':Math.abs(v)>=1e8?'compact':'';
// Surface the same provisional criteria as the ledger, with a route to each check.
export function estimateReasons(m){
  const s=m.totals,items=[];
  if(s.reviewCount){
    const details=[s.pending.length?s.pending.length+' 对疑似重复暂按两笔计算':'',s.flags.length?s.flags.length+' 笔收支需要确认':''].filter(Boolean);
    items.push({title:s.reviewCount+' 项待核对',detail:details.join('，')+'。核对后金额可能变动。',action:'reviewTab',tab:'pending',link:'去核对',icon:'GitMerge'});
  }
  if(m.alertFiles>0)items.push({title:m.alertFiles+' 份账单有导入提示',detail:'请查看导入历史，检查是否有遗漏或无法识别的交易。',action:'importHistory',link:'看导入历史',icon:'FileSpreadsheet'});
  const names=s.counts.slice(0,3).filter(c=>!c.count).map(c=>({wx:'微信',ali:'支付宝',cmb:m.book.multi?'银行卡':'招行'})[c.source]);
  if(names.length)items.push({title:names.length===1?names[0]+'暂无流水':'部分来源暂无流水',detail:periodWord(m)+'未见'+names.join('、')+'的流水。如果没有使用这些方式，不需要补录。',action:'coverage',link:'看账单来源',icon:'Files'});
  return items;
}
function stats(m){
  const s=m.totals,reasons=estimateReasons(m);
  const hint=reasons.length?btn('explainEstimate','暂计 · '+h(reasons[0].title)+i('ChevronRight',13),'','estimateHint',
    `aria-label="了解暂计原因，${h(reasons.map(x=>x.title).join('，'))}"`):'';
  const surplus=s.balance>=0;
  const ratio=s.income>0&&!m.hide?Math.round(s.balance/s.income*1000)/10:null;
  const incomeInfo=s.returned?'已扣除垫付回款 '+money(s.returned,m):s.incomes.length+' 笔收入';
  const balanceInfo=ratio!==null&&ratio>=0&&ratio<=100?'结余率 '+ratio+'%':surplus?'收入减净支出':'净支出高于收入';
  return `<section class="summaryGrid" aria-label="${periodWord(m)}收支">
    <div class="mainSummary">
      <div class="summaryLabel">${periodWord(m)}净支出${tool('rules','净支出怎么算','CircleHelp')}${hint}</div>
      <div class="net numeric ${sized(s.net)}">${figure(s.net,m)}</div>
      <div class="equation"><span>支出 ${money(s.paid,m)}</span>${s.recovered?`<button class="paidExplain" data-action="reviewTab" data-tab="repaid">− 已收回 ${money(s.recovered,m)}</button>`:''}<span>− 退款 ${money(s.refund,m)}</span></div>
    </div>
    <div class="sideStats">
      <button class="sideSummary" data-action="incomeRows" title="查看${periodWord(m)}收入明细">
        <span class="metricLabel"><span class="inGlyph">${i('ArrowDownLeft',16)}</span>${periodWord(m)}收入${i('ChevronRight',14)}</span>
        <strong class="numeric ${sized(s.income)}">${figure(s.income,m)}</strong>
        <small>${incomeInfo}</small>
      </button>
      <div class="sideSummary">
        <span class="metricLabel">${i('Wallet',16)}${periodWord(m)}结余</span>
        <strong class="numeric ${sized(s.balance)} ${surplus?'':'deficit'}">${figure(s.balance,m)}</strong>
        <small>${balanceInfo}${ratio!==null&&ratio>=0&&ratio<=100?`<span class="savingTrack" aria-hidden="true"><span style="width:${ratio}%"></span></span>`:''}</small>
      </div>
    </div>
  </section>`;
}
function coverage(m){
  const s=m.totals, missing=s.counts.slice(0,3).filter(c=>!c.count);
  const warning=m.alertFiles?m.alertFiles+' 份账单有导入提示':missing.length?'部分来源没有记录':'';
  const pending=[s.pending.length?s.pending.length+' 对疑似重复暂按两笔算':'',s.flags.length?s.flags.length+' 笔收支待确认':''].filter(Boolean).join('，');
  const sourceButtons=s.counts.filter(c=>c.source!=='manual'||c.count).map(c=>
    c.source==='cmb'&&(c.count||s.card.count)?`<button data-action="filterSource" data-source="cmb" class="sourceLine cardShortcut" title="银行原始流水 ${c.count} 条，查看微信、支付宝及银行单列付款">
      <span class="sourceText">${sourceMark(m.book.multi?'bank':'cmb',true)}${m.book.multi?'银行卡付款':'招行卡付款'}</span><b>${s.card.provisional?'暂计 ':''}${money(s.card.paid,m)}</b>${i('ChevronRight',13)}</button>`:
    `<button data-action="filterSource" data-source="${c.source}" class="sourceLine ${c.count?'':'missing'}" title="${c.count?'查看该来源明细':periodWord(m)+'未见该来源流水'}">${sourceText(m.book.multi&&c.source==='cmb'?'bank':c.source,true)}<span>${c.count?c.count+' 条':'暂无'}</span></button>`).join('');
  return `<div class="coverage">
    <div class="sources">${sourceButtons}<button type="button" class="sourceMore" data-action="coverage" aria-label="核对账单来源" title="核对账单来源">${i('ListChecks',16)}<span>来源核对</span></button></div>
    <div class="checks">
      ${warning?btn(m.alertFiles?'importHistory':'coverage',warning,'CircleAlert','sourceWarn'):''}
      <button class="mergeLine" data-action="reviewTab" data-tab="links" title="${s.avoided?'排除重复支出 '+money(s.avoided,m):'查看已合并流水'}">${i('GitMerge',15)}<span>已合并 ${s.links.length} ${s.links.some(l=>l.group?.combined)?'笔扣款':'对'}</span>${s.avoided?`<span class="avoided"> · 去重 ${money(s.avoided,m)}</span>`:''}</button>
      ${s.reviewCount?`<button data-action="reviewTab" data-tab="pending" class="todoLink" title="${pending}">去核对${i('ArrowRight',15)}</button>`:`<span class="cleared">${i('CheckCheck',16)} 核对完成</span>`}
    </div>
  </div>`;
}
export function dailySeries(m) {
  const [year,mo]=m.month.split('-').map(Number);
  const days=new Date(year,mo,0).getDate();
  const now=today(),byDay=new Map();
  for(const row of m.totals.expenses)byDay.set(row.day,(byDay.get(row.day)||0)+personalAmount(row));
  let total=0;
  const through=m.demo||m.month<now.slice(0,7)?days:Math.max(0,m.month===now.slice(0,7)?Number(now.slice(-2)):0,
    ...[...byDay.keys()].map(x=>Number(x.slice(-2))));
  return Array.from({length:days},(_,j)=>{
    const key=m.month+'-'+pad(j+1),value=byDay.get(key)||0;
    total+=value;
    return {key,value,total,day:j+1,title:mo+' 月 '+(j+1)+' 日',label:!j||j+1===days||((j+1)%5===0&&j+3<days)?j+1:'',
      missing:j>=through,current:key===now&&!m.demo};
  });
}
function scaleMax(max){
  if(max<1)return 300;
  const base=10**Math.floor(Math.log10(max/3));
  return ([1,1.25,1.5,2,2.5,3,4,5,6,8,10].find(x=>x*base*3>=max)??10)*base*3;
}
const ticks=(max,m)=>[3,2,1,0].map(n=>{
  const v=max*n/300;
  const text=v>=1e8?+(v/1e8).toFixed(1)+'亿':v>=10000?+(v/10000).toFixed(1)+'万':v.toLocaleString('zh-CN',{maximumFractionDigits:2});
  return `<div><span>${m.hide?'••':text}</span><b></b></div>`;
}).join('');
const trendActions=[['cumulative','累计'],['day','按日'],['calendar','月历']];
function calendar(m,values,peak){
  const offset=(new Date(values[0].key+'T00:00:00Z').getUTCDay()+6)%7;
  const cells=values.map(v=>{
    const level=peak&&v.value?Math.round(10+28*Math.sqrt(v.value/peak)):0;
    const text=money(v.value,m);
    return `<button class="dateCell ${v.current?'todayCell':''}" data-action="dayRows" data-value="${v.key}" style="--density:${level}%"
      aria-label="${v.title} ${v.value?text:'无支出'}" title="${v.title}  ${v.value?text:'无支出'}" ${!v.value?'disabled':''}>
      <span>${v.day}</span>${v.value?`<b>${m.hide?'•••':text.slice(1).replace(/\.00$/,'')}</b>`:''}</button>`;
  }).join('');
  return `<div class="spendCalendar" aria-label="每日支出，单位元">${[...'一二三四五六日'].map(x=>'<small>'+x+'</small>').join('')}${'<span></span>'.repeat(offset)}${cells}</div>`;
}


function dailyLine(m,values,limit,monthly=false){
  const recorded=values.filter(v=>!v.missing);
  const n=values.length;
  const points=recorded.map((v,j)=>[(j+.5)*600/n,(1-v.total/limit)*168]);
  const path='M0,168 '+points.map(([x,y])=>`L${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
  const last=points.at(-1);
  if(!last)return '';
  const hover=values.map((v,j)=>{
    const tip=v.title+' · 累计 '+money(v.total,m)+ (monthly?' · 当月 ':' · 当日 ')+money(v.value,m);
    const x=(j+.5)*100/n;
    return `<button class="dayHit ${j===recorded.length-1?'lastPoint':''} ${x>50?'tipBefore':''}"
      data-action="${monthly?'focusMonth':'dayRows'}" data-value="${v.key}" style="--height:${v.total/limit*100}%"
      aria-label="${v.missing?v.title+' 暂无记录':tip}" ${!monthly&&!v.value?'disabled':''}>
      ${v.missing?'':`<span class="cursorDot"></span><span class="graphTip"><span>${v.title}</span>累计 ${money(v.total,m)}<br>${monthly?'当月':'当日'} ${money(v.value,m)}</span>`}<small>${v.label}</small></button>`;
  }).join('');
  return `<div class="curve">
    <svg class="linePlot" viewBox="0 0 600 168" preserveAspectRatio="none" aria-hidden="true">
      <defs><pattern id="hatch" width="5" height="7" patternUnits="userSpaceOnUse"><path d="M1 0V7" stroke="currentColor" opacity=".18"/></pattern></defs>
      <path class="area" d="${path} L${last[0]},168Z" fill="url(#hatch)"/>
      <path class="stroke" pathLength="1" d="${path}" fill="none" stroke="currentColor" stroke-width="2.7" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
    </svg>
    <div class="curveHits">${hover}</div>
  </div>`;
}
function bars(m,values,peak,max,months){
  return `<div class="bars ${months?'months':''}">${values.map((v,j)=>{
    const tip=v.title+'  '+(v.missing&&!v.value?'暂无记录':money(v.value,m));
    return `<button data-action="${months?'focusMonth':'dayRows'}" data-value="${v.key}" aria-label="${tip}"
      class="bar ${v.value&&v.value===peak?'peak':''} ${!v.value?'noSpend':''} ${months&&v.missing?'unreported':''} ${(j+.5)/values.length<.34?'leftEnd':(j+.5)/values.length>.66?'rightEnd':''}" ${!v.value&&!months?'disabled':''}>
      <b style="height:${v.value?Math.max(1,100*v.value/max):0}%;--index:${j}"></b><small>${v.label}</small><span class="graphTip">${tip}</span></button>`;
  }).join('')}</div>`;
}
function trend(m){
  const months=m.span>1,mode=months?m.longTrend||'months':m.trend||'cumulative';
  const cumulative=mode==='cumulative',dates=mode==='calendar';
  let run=0;
  const values=months?timeline(m.book,m.month,m.span).map(t=>({key:t.month,value:t.gross,total:run+=t.gross,title:monthLabel(t.month),
    label:Number(t.month.slice(5))+'月',missing:!t.count&&!cumulative})):dailySeries(m);
  const peak=Math.max(...values.map(v=>v.value)),max=scaleMax(cumulative?m.totals.gross:peak);
  const highest=values.find(v=>v.value===peak);
  const summary=peak?cumulative?'累计 '+money(m.totals.gross,m):months?'最高 '+highest.title+' · '+money(peak,m):
    '单日最高 '+highest.title+' · '+money(peak,m):'这段时间暂无支出';
  const modes=(months?[['months','按月'],['cumulative','累计']]:trendActions).map(([id,label])=>btn(months?'rangeTrend':'trend',label,'',mode===id?'chosen':'',`data-value="${id}" aria-pressed="${mode===id}"`)).join('');
  return `<section class="graph trendCard ${dates?'calendarView':''}" data-mode="${mode}">
    <div class="cardHeading"><h2>支出趋势</h2><div class="segment" role="group" aria-label="支出趋势视图">${modes}</div></div>
    ${dates?calendar(m,values,peak):`<div class="plot${months&&m.span===12?' yearPlot':''}"><div class="ticks">${ticks(max,m)}</div>${cumulative?dailyLine(m,values,max,months):bars(m,values,peak,max,months)}</div>`}
    <div class="chartFoot"><span>${summary}</span>${months&&m.totals.monthsWithData<m.span?`<span class="coverageGap">仅 ${m.totals.monthsWithData}/${m.span} 个月有流水</span>`:''}<span title="已扣除收回的垫付，未扣除退款">退款前 · 元</span></div>
  </section>`;
}
function structure(m){
  const {byCategory:g,gross,expenses}=m.totals;
  const groups=g.length<=5?g:g.slice(0,4).concat([{category:'其余分类',cents:sum(g.slice(4))}]);
  let pos=0;
  const key=groups.map(group=>{
    const name=group.category,weight=group.cents/gross*100,start=pos;
    pos+=weight;
    const color=cats[name]?.[1]||'#a9afa8';
    const pct=weight>0&&weight<.1?'<0.1%':Number(weight.toFixed(1))+'%';
    return {...group,name,color,start,weight,pct,extra:name==='其余分类'};
  });
  const attrs=g=>`data-action="${g.extra?'categories':'filterCat'}" data-cat="${h(g.name)}" data-percent="${h(g.pct)}"`;
  const ring=key.map(g=>{
    const gap=key.length>1?Math.min(g.weight*.18,.85):0;
    return `<circle ${attrs(g)} cx="60" cy="60" r="48" pathLength="100" stroke="${g.color}" style="--slice:${g.color}"
       stroke-dasharray="${Math.max(.001,g.weight-gap)} 100" stroke-dashoffset="${-g.start-gap/2}"/>`;
  }).join('');
  const lines=key.map(g=>`<button ${attrs(g)} class="legendItem${!m.hide&&g.cents>=1e7?' longMoney':''}" aria-label="${h(g.name)} ${money(g.cents,m)}，占 ${h(g.pct)}">
    <span class="swatch" style="--slice:${g.color}"></span><span>${h(g.name)}</span><span class="legendShare numeric" aria-hidden="true">${h(g.pct)}</span><b>${money(g.cents,m)}</b></button>`).join('');
  return `<section class="graph categoriesGraph">
    <div class="cardHeading"><h2>支出构成</h2>${btn('categories','全部分类'+i('ChevronRight',14),'','link')}</div>
    ${gross?`<div class="structure">
       <div class="donut">
         <svg viewBox="0 0 120 120" fill="none" stroke-width="18" aria-hidden="true">${ring}</svg>
         <button class="ringReadout" data-action="categories" aria-label="查看全部支出分类" data-count="${expenses.length}">
           <b>${expenses.length}</b><small>笔支出</small></button>
       </div>
       <div class="legend">${lines}</div>
    </div>`:blank('ChartPie','暂无支出','有支出时会在这里显示分类。')}
  </section>`;
}
export function home(m){
  if(!m.book.raw.length)return welcome(m);
  const s=m.totals;
  if(!s.entries.length&&!s.rows.length)return `<section class="card emptyMonth">${blank('CalendarDays',(m.span>1?monthLabel(s.start)+' 至 '+monthLabel(m.month):monthLabel(m.month))+' 没有流水','选择其他时段，或导入对应账单。',`<div class="actions">${btn('jumpMonth','查看最近记录','Calendar','btn','data-value="'+m.book.entries[0].day.slice(0,7)+'"')}${btn('goImport','导入账单','Upload','btn primary')}</div>`)}</section>`;
  const recent=s.entries.filter(e=>e.kind!=='ignore'&&!(e.chaoBao==='transfer'&&e.kind==='transfer')).slice(0,5);
  return stats(m)+coverage(m)+`<div class="charts">${trend(m)}${structure(m)}</div>
    <div class="dashboardBottom">${accountRank(m)}
    <section class="latest card">
      <div class="cardHeading"><h2>最近收支</h2>${btn('allRows','查看全部'+i('ChevronRight',14),'','link')}</div>
      ${recent.length?table(recent,m,false):blank('Rows3','暂无收支','不计收支的记录可在明细中查看。')}
    </section></div>`;
}
