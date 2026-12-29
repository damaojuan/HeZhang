import test from 'node:test';
import assert from 'node:assert/strict';
import {dailySeries,home,estimateReasons,welcome} from '../ui/dashboard.js';
import {rowsPanel,cleanFilter} from '../ui/lists.js';
import {reconcile,summarize} from '../ui/match.js';
import {demoLedger,demoMonth} from '../ui/demo.js';
import {showMoney} from '../ui/values.js';
import {personalAmount} from '../ui/reimburse.js';

function model(){
  const book=reconcile(demoLedger());
  return {month:demoMonth,demo:true,hide:false,book,filter:cleanFilter(),totals:summarize(book,demoMonth)};
}
test('累计曲线按分合计，同一天多笔付款先扣回垫付，不重复扣退款',()=>{
  const m={month:'2024-02',totals:{expenses:[
    {day:'2024-02-01',cents:2500,repaid:1199},
    {day:'2024-02-01',cents:11},{day:'2024-02-29',cents:769}],
    refunds:[{day:'2024-02-22',cents:1100}]}};
  const list=dailySeries(m);
  assert.equal(list.length,29);
  assert.equal(list[0].value,1312);
  assert.equal(list[27].value,0);
  assert.equal(list[27].total,1312);
  assert.equal(list[28].total,2081);
  assert.equal(list[28].label,29);
  assert.ok(list.every(v=>!v.missing));
});
test('未来日期留空，已出现的实际记账日仍可查看',()=>{
  const m={month:'2098-01',totals:{expenses:[]}};
  assert.ok(dailySeries(m).every(v=>v.missing));
  m.totals.expenses.push({day:'2098-01-13',cents:1});
  const list=dailySeries(m);
  assert.equal(list.length,31);
  assert.equal(list.filter(v=>!v.missing).length,13);
  assert.equal(list[12].total,1);
  assert.ok(list[13].missing);
});
test('演示账本的累计曲线与分类合计都等于退款前的实际支出',()=>{
  const m=model(),s=m.totals;
  assert.equal(dailySeries(m).at(-1).total,s.gross);
  assert.equal(s.byCategory.reduce((total,item)=>total+item.cents,0),s.gross);
  assert.equal(s.net,s.gross-s.refund);
  assert.ok(home(m).includes('累计 '+showMoney(s.gross)));
  assert.ok(!home(m).includes('NaN'));
});
test('月历从星期一开始，月份末天可定位到对应收支明细',()=>{
  const m=model();m.trend='calendar';
  const html=home(m);
  assert.equal((html.match(/class="dateCell /g)||[]).length,30);
  assert.ok(html.includes('<small>日</small>'+'<span></span>'.repeat(6)+'<button'));
  assert.match(html,/data-action="dayRows" data-value="2026-11-30"/);
});
test('隐藏金额覆盖分类、标题、图表标签、月历、最近收支和筛选结果',()=>{
  const m=model();m.hide=true;
  for(const trend of ['cumulative','day','months','calendar']){
    m.trend=trend;
    const view=home(m);
    assert.ok(view.includes('¥ ••••'));
    assert.doesNotMatch(view,/¥\s*\d|6,046\.30|6,174\.30/);
  }
  m.filter.kind='income';
  assert.doesNotMatch(rowsPanel(m),/¥\s*\d/);
});
test('收支筛选给出对应实际小计，内部转账保持零净支出',()=>{
  const m=model(),s=m.totals;
  for(const [kind,name,value] of [['income','实际收入',s.income],['expense','实际支出',s.gross],
    ['refund','退款合计',s.refund],['transfer','筛选后净支出',0],['','筛选后净支出',s.net]]){
    m.filter.kind=kind;
    assert.ok(rowsPanel(m).includes(name+' <b>'+showMoney(value)+'</b>'),kind);
  }
  const receipt=s.incomes[0];
  const previous=personalAmount(receipt);
  m.filter.kind='income';receipt.repaid=previous-1;
  assert.ok(rowsPanel(m).includes('实际收入 <b>'+showMoney(s.income-previous+1)+'</b>'));
});
test('没有支出或整月为净退款时总览保持有效，图表不产生无效比例',()=>{
  const m=model();m.totals={...m.totals,net:-3800,paid:0,refund:3800,expenses:[],gross:0,byCategory:[],income:0,balance:3800};
  for(const trend of ['cumulative','day','calendar']){
    m.trend=trend;const html=home(m);
    assert.doesNotMatch(html,/NaN|Infinity|undefined|结余率/);
    assert.match(html,/暂无支出/);
    assert.match(html,/−¥<\/span>38/);
  }
});

test('首次使用可直接添加银行卡，只展示正常使用的卡片数量',()=>{
  const empty=welcome({ledger:{cards:[]}});
  assert.match(empty,/data-action="newCard"/);
  assert.equal((empty.match(/class="card guideCard"/g)||[]).length,4);
  assert.match(empty,/data-source="bank"/);
  const ready=welcome({ledger:{cards:[{nick:'私密名称',tail:'0042'},{archived:true}]}});
  assert.match(ready,/已登记 1 张卡/);
  assert.doesNotMatch(ready,/私密名称|0042|data-action="newCard"/);
  assert.match(welcome({ledger:{cards:[{archived:true}]}}),/data-action="newCard"/);
});
test('暂计可同时解释待核对、导入提醒和缺失来源，不显示金额或交易对方',()=>{
  const m=model(),s=m.totals;
  m.hide=true;m.alertFiles=2;m.book.multi=true;
  s.pending=[{merchant:'私密商户'}];s.flags=[{cents:33441}];s.reviewCount=2;
  s.counts.forEach(c=>{c.count=['wx','ali'].includes(c.source)?1:0});
  const reasons=estimateReasons(m);
  assert.deepEqual(reasons.map(r=>r.action),['reviewTab','importHistory','coverage']);
  assert.equal(reasons[0].tab,'pending');
  assert.match(reasons[0].detail,/1 对疑似重复.*1 笔收支/);
  assert.match(reasons[1].title,/2 份账单/);
  assert.equal(reasons[2].title,'银行卡暂无流水');
  assert.match(reasons[2].detail,/不需要补录/);
  assert.doesNotMatch(JSON.stringify(reasons),/私密商户|33441|¥|手动/);
});
test('本期账单齐全且无待办时隐藏暂计提示，手记为空不影响判断',()=>{
  const m=model(),s=m.totals;
  s.reviewCount=0;s.pending=[];s.flags=[];m.alertFiles=0;
  s.counts.forEach(c=>{c.count=c.source==='manual'?0:1});
  assert.deepEqual(estimateReasons(m),[]);
  assert.doesNotMatch(home(m),/data-action="explainEstimate"/);
  s.counts.find(c=>c.source==='wx').count=0;
  assert.match(home(m),/暂计 · 微信暂无流水/);
  assert.match(home(m),/data-action="coverage".*部分来源没有记录/);
});
