import {protection} from './platform.js';
import {escapeText as h, sources, kinds, showMoney, today,periods,periodStart} from './values.js';
import {isBank,compactName,labelCard} from './accounts.js';
import {icon as i} from './icons.js';
import {personalAmount} from './reimburse.js';
import {cardEvidence,cardPaid,cardNet} from './card.js';

export const titles={home:'月度总览',list:'收支明细',review:'对账中心',accounts:'支付方式',import:'导入账单',data:'数据与备份'};
export const monthLabel=s=>s.slice(0,4)+' 年 '+Number(s.slice(5))+' 月';
export const money=(v,m)=>m?.hide?'¥ ••••':showMoney(v);
export const amountLabel=(r,m,original=false)=>{
  const byCard=m?.page==='list'&&m.filter?.cardPart==='net'&&m.filter?.source?.startsWith('fund:')&&r.kind==='expense';
  const v=byCard?cardNet(r):original?cardPaid(r):personalAmount(r);
  const sign=!v?'':r.kind==='income'||r.kind==='refund'?'+':r.kind==='expense'?'−':'';
  return `<span class="amount ${r.kind}">${sign}${money(v,m)}</span>`;
};
export const btn=(action,text,icon='',style='btn',extra='')=>`<button type="button" class="${style}" data-action="${action}" ${extra}>${icon?i(icon,17):''}${text}</button>`;
export const tool=(action,title,icon,extra='')=>`<button type="button" data-action="${action}" class="tool" aria-label="${h(title)}" title="${h(title)}" ${extra}>${i(icon)}</button>`;
export const options=(values,value='')=>(Array.isArray(values)?values.map(s=>[s,s]):Object.entries(values)).map(([key,title])=>`<option value="${h(key)}" ${key===value?'selected':''}>${h(title)}</option>`).join('');
export const blank=(icon,heading,line,cta='')=>`<div class="blank"><div class="blank-icon">${i(icon,26)}</div><h3>${heading}</h3><p>${line}</p>${cta}</div>`;
const platformIcon={wx:'wechat.png',ali:'alipay.png'};
export const sourceMark=(src,small=false)=>{
  const mark=platformIcon[src]?'<img src="'+platformIcon[src]+'" alt="" draggable="false">':i(({bank:'Landmark',cmb:'Landmark',credit:'CreditCard',manual:'PenLine'})[src]||'Wallet',small?14:22);
  return '<span aria-hidden="true" class="sourceMark '+src+(small?' small':'')+'">'+mark+'</span>';
};
export const sourceText=(src,tiny=false)=>`<span class="sourceText">${sourceMark(src,true)}${tiny?({wx:'微信',cmb:'银行卡',bank:'银行卡',ali:'支付宝',manual:'手记'})[src]:sources[src]}</span>`;
export const cats = {
  '餐饮美食':['Utensils','#ef733e'],'交通出行':['TrainFront','#668cc6'],'日用购物':['ShoppingBag','#E8AE48'],
  '居家住房':['House','#386F63'],'休闲娱乐':['Gamepad2','#9983BC'],'学习办公':['BookOpen','#b88954'],
  '医疗健康':['HeartPulse','#D67477'],'通讯缴费':['Smartphone','#5c9fbd'],'旅行住宿':['Plane','#5284b5'],
  '人情往来':['Gift','#c77996'],'其他支出':['Wallet','#758E90'],'工资薪金':['BriefcaseBusiness','#2d906a'],
  '其他收入':['Coins','#388e6b'],'退款':['Undo2','#528a7d'],'内部转账':['ArrowLeftRight','#75849a'],
  '不计收支':['Minus','#939b99']
};
export function catIcon(cat) {
  const [icon,color]=cats[cat]||cats['其他支出'];
  return `<span class="catIcon" style="--cat:${color}">${i(icon,18)}</span>`;
}

export function row(e,m) {
  const fundView=m.page==='list'&&(m.filter?.source==='cmb'||m.filter?.source?.startsWith('fund:'))&&e.kind==='expense';
  const cardMode=fundView&&m.filter?.cardPart!=='net';
  const multi=m.book?.multi;
  const card=e.funding;
  const tag=card?.tail?'••'+card.tail:card?.bank||'银行卡';
  const suffix=card?.tail?' '+card.tail:'';
  const kind=card?.type==='credit'?'信用卡':'银行卡';
  const marked=cardEvidence(e)==='platform';
  const split=cardPaid(e)!==e.cents;
  const share=split?'<small class="repaidLine">'+(fundView?'订单 '+money(e.cents,m):'用卡 '+money(cardPaid(e),m))+'</small>':'';
  const note=e.note||[e.desc!==e.peer?e.desc:'',e.method].filter(Boolean).join(' · ')||e.type||kinds[e.kind];
  const source=multi&&isBank(e)&&card?
    `<span class="rowBank clip" title="${h(labelCard(card))}"><strong>${h(card.nick||card.bank||kind)}</strong><small>${kind==='信用卡'?kind:'储蓄卡'}${h(suffix)}</small></span>`:sourceText(e.source,true);
  const badge=multi&&card&&(e.pair||marked||e.source==='manual')&&!isBank(e)?
    `<span class="tied fundTag ${marked?'cardMarked':''}" title="${h(labelCard(card))} · ${e.pair?'银行已核对':marked?'仅平台标注':'手动指定'}">${e.pair?i('Link2',13):''}${h(tag)}</span>`:
    e.pair?`<span class="tied" title="${e.pair.group?'按组与银行流水合并':'已与银行流水合并'}">${i('Link2',13)}${e.pair.group?.combined?'多单合付':'银行卡'}</span>`:marked?'<span class="tied cardMarked" title="平台标注银行卡，未匹配到银行流水">用卡待验</span>':'';
  return `<button class="record" type="button" data-action="detail" data-id="${e.id}">
    <span class="recordName">${catIcon(e.category)}<span class="clip"><strong title="${h(e.peer)}">${h(e.peer)}</strong><small>${h(note)}</small></span></span>
    <span class="recordDate" title="${e.day} ${e.time||''}">${Number(e.day.slice(5,7))} 月 ${Number(e.day.slice(8))} 日${e.time?'<small>'+e.time.slice(0,5)+'</small>':''}</span>
    <span class="recordSource">${source}${badge}</span>
    <span class="recordKind">${e.repaid&&e.kind==='income'&&!personalAmount(e)?'收回垫付':h(e.category)}${e.kind==='refund'&&e.category!=='退款'?'<small>退款</small>':''}</span>
    <span class="right recordAmount">${amountLabel(e,m,cardMode)}${share}${e.repaid?'<small class="repaidLine">'+(cardMode?'承担 ':e.kind==='expense'?'原付 ':'原收 ')+money(cardMode?cardNet(e):fundView?cardPaid(e):e.cents,m)+'</small>':''}${e.possible||e.attention?'<small class="warn-text">待核对</small>':['ignore','transfer'].includes(e.kind)?'<small>未计入</small>':''}</span>
    ${i('ChevronRight',15)}</button>`;
}
export function table(rows,m,head=true){
  return `<div class="records">${head?'<div class="rhead"><span>交易对方 / 说明</span><span>交易时间</span><span>账单来源</span><span>分类</span><span class="right">金额</span><span></span></div>':''}${rows.map(e=>row(e,m)).join('')}</div>`;
}
export function monthSwitch(m) {
  const span=m.span||1,from=periodStart(m.month,span);
  const title=span===1?monthLabel(m.month):from.replace('-','.')+' – '+m.month.replace('-','.');
  const tabs=Object.entries(periods).map(([n,label])=>btn('period',label,'',+n===span?'chosen':'',`data-value="${n}" aria-pressed="${+n===span}"`)).join('');
  return `<div class="periodControls"><div class="monthSwitch">${tool('prevMonth','上个月','ChevronLeft')}${btn('pickMonth',title+i('ChevronDown',14),'','monthTitle',span>1?'title="选择截止月份"':'')}${tool('nextMonth','下个月','ChevronRight')}</div>
    <div class="segment periodTabs" role="group" aria-label="统计范围">${tabs}</div>
    <select id="periodSelect" aria-label="统计范围">${options(periods,String(span))}</select></div>`;
}
export function themeControl(){
  const dark=globalThis.document?.documentElement?.dataset.theme==='dark';
  const glyph=`<svg class="ico dayNight" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
    <circle cx="12" cy="12" r="4.2"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>
    <path class="moonPath" d="M20.9 14a9.1 9.1 0 1 1-11-11 7.65 7.65 0 0 0 11 11Z"/></svg>`;
  return `<button class="navItem themeSwitch" type="button" data-action="theme" role="switch" aria-checked="${dark}" aria-label="深色模式" title="切换浅色与深色外观">${glyph}<span>深色模式</span><span class="track" aria-hidden="true"></span></button>`;
}
export function shell(m,body){
  const active=m.page;
  const pageLabel=key=>key==='home'&&m.span>1?'收支总览':titles[key];
  const nav=(key,icon)=>`<button class="navItem ${active===key?'active':''}" data-action="nav" data-to="${key}" title="${pageLabel(key)}" aria-label="${pageLabel(key)}" ${active===key?'aria-current="page"':''}>${i(icon,18)}<span>${pageLabel(key)}</span>${key==='review'&&m.all.reviewCount?'<b title="所有月份待核对">'+m.all.reviewCount+'</b>':''}</button>`;
  const activeMonth=['home','list','review'].includes(active);
  const noData=!m.book.raw.length&&active==='home';
  return `<aside>
    <div class="brand" title="合账本 1.8.0"><img src="mark.svg" alt="" width="35" height="35"><span>合账本</span></div>
    <nav aria-label="主导航">${nav('home','LayoutDashboard')}${nav('list','Rows3')}${nav('review','GitMerge')}${nav('accounts','WalletCards')}${nav('import','FolderInput')}</nav>
    <div class="navBase">
      ${m.demo?btn('exitDemo',m.desktop?'回到我的账本':'退出演示','ArrowLeft','navItem backDemo','title="退出演示" aria-label="退出演示"'):btn('demo','演示账本','Play','navItem','title="演示账本" aria-label="演示账本"')}
      ${nav('data','DatabaseBackup')}
      ${themeControl()}
      <div class="secure">${i(m.demo?'FlaskConical':'ShieldCheck',17)}<span>${m.demo?'演示模式':m.desktop?'仅保存在本机':'浏览器预览'}<small>${m.demo?'退出时清空演示改动':m.desktop?protection:'请用桌面程序记账'}</small></span></div>
    </div>
  </aside>
  <main data-view="${active}" tabindex="-1"><div class="wrap">
  ${m.demo?`<div class="demoStrip">${i('FlaskConical',15)}<b>演示账本</b><span>虚构数据，操作不会影响你的账本。</span>${btn('exitDemo','退出演示','ArrowRight','link')}</div>`:''}
  <header>
    <div class="titleGroup"><h1>${pageLabel(active)}</h1>${activeMonth&&!noData?monthSwitch(m):''}</div>
    <div class="actions">
      ${!noData&&activeMonth?tool('privacy',m.hide?'显示金额':'隐藏金额',m.hide?'EyeOff':'Eye',`aria-pressed="${m.hide}"`):''}
      ${activeMonth?btn('new','记一笔','Plus','btn'):''}
      ${activeMonth&&!noData?btn('goImport','导入账单','Upload','btn primary'):''}
      ${active==='accounts'?btn('newCard','添加银行卡','Plus','btn primary'):''}
      ${active==='data'?btn('rules','统计口径','CircleHelp','btn'):''}
      ${active==='import'?btn('rules','核对规则','CircleHelp','btn'):''}
    </div>
  </header>
  <div id="content">${body}</div>
  </div></main>`;
}
export const guidance = {
  bank:{name:'银行卡',kind:'表格 / 文字版 PDF',short:'在银行 App 搜索「交易明细」或「流水打印」。',steps:[
    '在「支付方式」中添加常用储蓄卡和信用卡，也可在导入预览时添加。在银行 App 或网银里选择人民币明细，保留表头。',
    '请保留交易日期、交易金额和摘要，建议再保留收支方向、对方名称、卡号后四位、发卡行及卡种。支出和收入分两列也能读取。',
    '同一张表有多张卡时，每行都应写明尾号。银行或尾号无法判断时，请在预览里指定。不要把对方的账号作为本人的卡号。',
    '缺少收支方向时，储蓄卡默认负数为支出，信用卡默认正数为支出。请与原账单核对，必要时切换金额规则。'
  ],note:'只需要本人卡号后四位。支持 CSV、XLSX、分隔文本和可识别列的文字版银行 PDF。扫描件、版式不兼容的 PDF 请改用表格。'},

  wx:{name:'微信支付',kind:'XLSX / CSV',short:'在钱包账单中下载个人对账单。',steps:['打开微信，进入「我 → 服务 → 钱包 → 账单」。','在「常见问题」或右上角菜单内找「下载账单」，选「用于个人对账」。','选择时间段和全部交易。按微信提示接收 ZIP 压缩包，可直接导入或解压后选择 XLSX、CSV。'],note:'请选对账表格。用作证明材料的 PDF 不是此处的微信导入格式。'},
  ali:{name:'支付宝',kind:'CSV / XLSX',short:'在账单中选择「开具交易流水」。',steps:['打开支付宝，进入「我的 → 账单」。','在右上角菜单里找「开具交易流水证明」或「下载账单」，选「用于个人对账」。','选择全部交易和相同时间段，按提示取回文件。可以直接导入 ZIP，或选择解压后的 CSV、XLSX。'],note:'支持 UTF-8 和 GB18030 等常见中文编码。直接读取原文件，可避免用 Excel 打开时丢失长订单号。'},
  credit:{name:'信用卡',kind:'表格 / 文字版 PDF',short:'导出消费明细，确认卡尾号和还款记录。',steps:[
    '在发卡行的 App 或网银中选择信用卡，下载包含逐笔交易的人民币明细。只有应还总额的账单无法核对消费。',
    '保留交易日期、消费摘要、记账金额和卡号后四位。多张卡共用一份账单时，每行都需要能识别对应的卡。',
    '在预览里选择对应的信用卡。没有明确收支方向时，默认正数为消费，请对照原账单核对金额规则。'
  ],note:'消费按交易日期入账。明确的信用卡还款按内部转账处理，手续费、利息和年费单独计算。PDF 需有可复制的文字和可识别的列，版式不兼容时请用 CSV 或 XLSX。'}
};
export function guideCards() {
  return `<div class="guideCards">${['wx','ali','bank','credit'].map(key=>[key,guidance[key]]).map(([key,g])=>`<button data-action="guide" data-source="${key}" class="card guideCard">
    <div>${sourceMark(key)}<div><h3>${key==='bank'?'储蓄卡':g.name}</h3><small>${g.kind}</small></div>${i('ChevronRight')}</div><p>${g.short}</p></button>`).join('')}</div>`;
}
export function paged(list,p,draw,action='listPage',size=24){
  const n=Math.max(1,Math.ceil(list.length/size)),current=Math.max(1,Math.min(n,p));
  const rows=list.slice((current-1)*size,current*size);
  return draw(rows)+(n===1?'':`<div class="pager"><span>共 ${list.length} 条</span><div class="actions">${tool(action,'上一页','ChevronLeft',`data-page="${current-1}" ${current===1?'disabled':''}`)}<span>${current} / ${n}</span>${tool(action,'下一页','ChevronRight',`data-page="${current+1}" ${current===n?'disabled':''}`)}</div></div>`);
}
export const currentClock=()=>new Date().toTimeString().slice(0,5);
export const defaultDay=month=>today().startsWith(month)?today():month+'-01';

