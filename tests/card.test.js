import test from 'node:test';
import assert from 'node:assert/strict';
import {uuid,sum} from '../ui/values.js';
import {emptyLedger,stageImports,validate,decide,withoutBatch} from '../ui/ledger.js';
import {reconcile,summarize} from '../ui/match.js';
import {assignReturn} from '../ui/reimburse.js';
import {cardSummary,cardEvidence,inCardAccount} from '../ui/card.js';
import {filtered,cleanFilter,rowsPanel,ledgerList} from '../ui/lists.js';
import {toCsv} from '../ui/storage.js';
import {home} from '../ui/dashboard.js';

const month='2026-12',day=month+'-11';
const wx=(extra={})=>({id:uuid(),source:'wx',day,time:'08:30:10',flow:'out',cents:10000,method:'招商银行储蓄卡(1234)',
  type:'商户消费',peer:'模拟早餐店',desc:'早餐',trade:uuid(),merchant:'',balance:null,status:'支付成功',memo:'',...extra});
const bank=(extra={})=>wx({source:'cmb',time:'',method:'',desc:'快捷支付',type:'',trade:'',status:'',...extra});
const sweep=(cents=10000,flow='in')=>bank({cents,flow,desc:flow==='in'?'朝朝宝转出':'朝朝宝转入',peer:'投资'});
const file=rows=>({name:'模拟账单.csv',source:rows[0].source,rows,warnings:[],issues:[]});
const create=(...rows)=>validate(stageImports(emptyLedger(),Array.from(Map.groupBy(rows,x=>x.source).values(),file)).ledger);
function view(state,period=month){
  const book=reconcile(state);
  return {book,page:'list',demo:false,ledger:state,month:period,totals:summarize(book,period),filter:{...cleanFilter(),source:'cmb',kind:'expense'}};
}
const select=(m,part='',kind='expense')=>filtered({...m,filter:{...m.filter,kind,cardPart:part}});
function check(m){
  const s=m.totals,c=s.card,rows=select(m);
  assert.equal(c.paid,c.statement.cents+c.platform.cents);
  assert.equal(sum(c.bySource),c.paid);
  assert.equal(c.count,rows.length);
  assert.equal(c.paid,sum(rows));
  assert.equal(c.net,c.paid-c.refund-c.recovered);
  assert.equal(c.statement.cents,sum(select(m,'statement')));
  assert.equal(c.platform.cents,sum(select(m,'platform')));
  assert.equal(c.sweeps,select(m,'sweeps','transfer').length);
  for(const item of c.bySource)assert.equal(sum(select(m,item.source)),item.cents);
  assert.equal(s.net,sum(s.counts,g=>g.net));
  assert.equal(new Set(rows.map(x=>x.id)).size,rows.length);
  assert.ok(rows.every(r=>inCardAccount(r)&&r.chaoBao!=='transfer'));
}
test('朝朝宝补足活期，招行扣款，微信付款，三条记录只产生一笔消费',()=>{
  for(const cents of [10000,6500,12000]){
    const state=create(sweep(cents),bank(),wx());
    const before=structuredClone(state),m=view(state),s=m.totals;
    check(m);
    assert.deepEqual([s.net,s.income,s.card.paid,s.card.sweeps,s.card.count],[10000,0,10000,1,1]);
    assert.deepEqual(s.card.statement,{count:1,cents:10000});
    assert.equal(s.counts.find(x=>x.source==='cmb').net,0);
    assert.equal(s.card.bySource[0].cents,10000);
    assert.equal(s.links.length,1);
    assert.equal(filtered(m)[0].source,'wx');
    assert.deepEqual(state,before);
  }
});
test('只有朝朝宝和用卡平台记录时保留实际消费，补导银行后只改变凭据',()=>{
  const wallet=wx({source:'ali'}),w=bank(),s=sweep();
  const first=view(create(s,wallet));check(first);
  assert.deepEqual([first.totals.net,first.totals.card.platform.cents,first.totals.card.statement.cents],[10000,10000,0]);
  const updated=validate(stageImports(first.ledger,[file([w])]).ledger);
  const second=view(updated);check(second);
  assert.deepEqual([second.totals.net,second.totals.card.platform.cents,second.totals.card.statement.cents],[10000,0,10000]);
  assert.equal(second.totals.card.bySource[1].cents,10000);
  const third=view(withoutBatch(updated,updated.batches.at(-1).id));
  assert.equal(third.totals.card.platform.cents,10000);
});
test('单独的朝朝宝赎回不能证明付款，银行卡未匹配的实际支出仍要算',()=>{
  const idle=view(create(sweep(),sweep(),sweep(20000,'out')));
  check(idle);assert.equal(idle.totals.card.paid,0);assert.equal(idle.totals.net,0);
  const m=view(create(sweep(),bank({desc:'刷卡消费'})));
  check(m);assert.equal(m.totals.card.bySource[2].cents,10000);
  assert.equal(m.totals.card.count,1);
});
test('同日同额成组核对，重复的朝朝宝取出不影响每一笔真实付款',()=>{
  const m=view(create(wx(),wx({time:'08:44:15'}),bank(),bank(),sweep(),sweep()));
  check(m);assert.equal(m.totals.links.length,2);
  assert.ok(m.totals.links.every(p=>p.group));
  assert.deepEqual([m.totals.net,m.totals.card.statement.cents,m.totals.card.count,m.totals.card.sweeps],[20000,20000,2,2]);
});
test('已匹配的零钱充值和普通收入均不计卡付款，单列的朝朝宝手续费仍计入',()=>{
  const m=view(create(wx({desc:'零钱充值',type:'零钱充值',peer:'零钱'}),bank({peer:'财付通-零钱'}),sweep(),sweep(4400,'out'),
    bank({cents:35,desc:'朝朝宝赎回手续费',peer:'投资'}),bank({cents:70,flow:'in',desc:'朝朝宝收益',peer:'投资'}),
    bank({cents:5000,flow:'in',desc:'工资'})));
  check(m);
  assert.deepEqual([m.totals.net,m.totals.card.paid,m.totals.income],[35,35,5070]);
  assert.equal(select(m,'','transfer').length,3);assert.equal(select(m,'','income').length,2);
});
test('未匹配时接受不同银行明确且独立的付款方式，不根据同额赎回猜测',()=>{
  for(const method of ['零钱','余额','支付宝余额','招商银行储蓄卡+余额','中国银行储蓄卡+零钱','银行卡','城市一卡通','招商银行与余额共同支付','']){
    assert.equal(cardEvidence({...wx({method,peer:'招行'}),kind:'expense'}),'',method);
  }
  for(const method of ['招商银行储蓄卡(1234)+优惠券','中国银行储蓄卡','建行信用卡','招行信用卡'])
    assert.equal(cardEvidence({...wx({method}),kind:'expense'}),'platform',method);
  const m=view(create(wx({method:'零钱'}),sweep(),wx({method:'招商银行储蓄卡',status:'支付失败'})));
  check(m);assert.equal(m.totals.card.paid,0);assert.equal(m.totals.net,10000);
});

test('朋友还款与商户退款分别列示，保留招行付款原额和个人净支出',()=>{
  const w=wx(),b=bank();
  const r=wx({type:'转账',peer:'模拟朋友',desc:'分摊',flow:'in',method:'零钱',status:'已收钱',cents:4000});
  const refund=wx({type:'退款',peer:'模拟早餐店',desc:'退款',flow:'in',status:'退款成功',cents:1000});
  const refBank=bank({flow:'in',cents:1000,desc:'消费退款'});
  const original=create(sweep(3500),w,b,r,refund,refBank);
  const state=validate(assignReturn(original,reconcile(original),w.id,r.id,4000));
  const m=view(state),s=m.totals,c=s.card;check(m);
  assert.deepEqual([s.net,s.income,c.paid,c.recovered,c.refund,c.net,c.afterRefund],[5000,0,10000,4000,1000,5000,9000]);
  assert.equal(c.refundCount,1);assert.equal(c.platformRefunds,0);
  assert.match(rowsPanel(m),/付款原额 <b>¥100\.00/);
  assert.match(rowsPanel(m),/个人承担（退款前） <b>¥60\.00/);
  assert.match(rowsPanel(m),/承担 ¥60\.00/);
  const csv=toCsv(s.entries);
  assert.match(csv,/,100\.00,0\.00,"银行有记录"/);
  assert.match(csv,/,0\.00,10\.00,"银行有记录"/);
});
test('银行卡扣款存在候选时先按银行侧列一笔，不覆盖总账的人工判断',()=>{
  const w=wx(),b=bank({peer:'另一个商户'});
  const state=create(w,b),m=view(state),c=m.totals.card;check(m);
  assert.equal(m.totals.pending.length,1);
  assert.deepEqual([m.totals.net,c.count,c.pending,c.statement.cents,c.platform.cents],[20000,1,1,10000,0]);
  const joined=view(decide(state,w.id,b.id,'join'));check(joined);
  assert.equal(joined.totals.net,10000);assert.equal(joined.totals.card.bySource[0].cents,10000);
  const split=view(decide(state,w.id,b.id,'apart'));check(split);
  assert.equal(split.totals.card.count,2);
  assert.equal(split.totals.card.platform.cents,10000);
  assert.equal(split.totals.net,20000);
});
test('跨月合并按消费月份记一笔，跨月到账的退款按到账月冲减',()=>{
  const w=wx({day:'2026-11-30'}),b=bank({day:'2026-12-01'});
  const refund=bank({desc:'退款到账',flow:'in',day:'2026-12-04',cents:2000});
  const state=decide(create(w,b,refund),w.id,b.id,'join');
  const november=view(state,'2026-11'),december=view(state);check(november);check(december);
  assert.equal(november.totals.card.statement.cents,10000);
  assert.equal(december.totals.card.paid,0);assert.equal(december.totals.card.net,-2000);
  assert.equal(december.totals.net,-2000);
});
test('卡付款按渠道与依据交叉核对，跨行合计，零钱和本人账户划转不计入',()=>{
  const m=view(create(sweep(),bank(),wx(),wx({source:'ali',cents:3000,peer:'模拟面馆'}),
    bank({peer:'模拟商店',cents:1600}),wx({method:'工商银行储蓄卡',cents:3600}),wx({method:'零钱',cents:400})));
  check(m);
  const c=m.totals.card;
  assert.equal(c.paid,18200);assert.equal(c.statement.cents,11600);
  assert.equal(c.platform.cents,6600);assert.equal(m.totals.net,18600);
  assert.deepEqual(c.bySource.map(x=>x.cents),[13600,3000,1600]);
  assert.match(ledgerList(m),/仅平台标注/);
  assert.equal(filtered({...m,filter:{...m.filter,source:'direct'}}).length,1);
  assert.equal(cardSummary([]).net,0);
  m.hide=true;
  for(const html of [home(m),ledgerList(m),ledgerList({...m,filter:{...m.filter,source:'direct'}})]){
    assert.doesNotMatch(html,/¥\s*\d|182\.00|116\.00/);
  }
});
test('极端情况，单靠朝朝宝不能把普通零钱付款变成银行卡扣款',()=>{
  const m=view(create(sweep(),wx({method:'零钱'}),bank({peer:'其他',desc:'自有账户互转',cents:1100})));
  check(m);
  assert.equal(m.totals.card.paid,0);
  assert.equal(m.totals.net,10000);
  assert.equal(select(m,'','transfer').length,2);
  assert.equal(select(m,'sweeps','transfer').length,1);
});
