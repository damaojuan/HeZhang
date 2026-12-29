import test from 'node:test';
import assert from 'node:assert/strict';
import {uuid} from '../ui/values.js';
import {emptyLedger,stageImports,validate,decide,setEdit,withoutBatch,addManual} from '../ui/ledger.js';
import {interpret,walletFunding} from '../ui/classify.js';
import {summarize,reconcile,alternatePairs,timeline} from '../ui/match.js';
import {encryptCopy,decryptCopy,toCsv} from '../ui/storage.js';

const card='招商银行储蓄卡(1234)';
const month='2026-11';
const wx=(o={})=>({id:uuid(),source:'wx',day:'2026-11-09',time:'12:00:18',flow:'out',cents:6800,method:card,type:'商户消费',peer:'示例餐厅',desc:'午餐',trade:uuid(),merchant:'',balance:null,status:'支付成功',memo:'',...o});
const ali=(o={})=>wx({source:'ali',type:'餐饮美食',...o});
const cmb=(o={})=>wx({source:'cmb',time:'',method:'',peer:'财付通-微信支付-示例餐厅',desc:'快捷支付',type:'',trade:'',status:'',...o});
const file=rows=>({source:rows[0].source,name:rows[0].source+'.csv',rows,issues:[],warnings:[]});
function ledger(...rows){
  const groups=Map.groupBy(rows,r=>r.source);
  return validate(stageImports(emptyLedger(),Array.from(groups.values(),file)).ledger);
}
const report=(source,period=month)=>summarize(reconcile(validate(source)),period);
test('微信绑定招行的 68 元付款只计一次，来源、银行凭据均在',()=>{
  const w=wx(),b=cmb();
  const s=report(ledger(w,b));
  assert.equal(s.net,6800);assert.equal(s.avoided,6800);assert.equal(s.links.length,1);
  assert.equal(s.entries[0].id,w.id);assert.equal(s.entries[0].other.id,b.id);
  assert.deepEqual(s.counts.map(r=>r.count),[1,0,1,0]);
});
test('支付宝与微信之间不合并，银行渠道不得串用',()=>{
  const w=wx(),a=ali(),b=cmb({peer:'支付宝-示例餐厅'});
  const s=report(ledger(w,a,b));
  assert.equal(s.net,13600);assert.equal(s.links[0].wallet.id,a.id);assert.equal(s.pending.length,0);
});
test('零钱、余额、其他银行、花呗和招行信用卡不自动匹配一卡通',()=>{
  for (const method of ['零钱','余额','余额宝','花呗','招商银行信用卡(1234)','中国银行储蓄卡(1234)','亲属卡','组合支付']){
    const s=report(ledger(wx({method}),cmb()));
    assert.equal(s.entries.length,2,method);assert.equal(s.pending.length,0,method);
  }
});
test('同日同额但无足够证据不自动合并',()=>{
  for(const [wallet,bank] of [[wx({method:'银行卡'}),cmb()],[wx(),cmb({peer:'财付通-其它商户'})],[wx(),cmb({peer:'陌生商户'})],[wx(),cmb({time:'18:15:12'})]]) {
    const s=report(ledger(wallet,bank));
    assert.equal(s.net,13600);assert.equal(s.links.length,0);
    assert.equal(s.pending.length,1);
  }
});
test('金额或方向不符时不匹配，时间相近不能取代金额',()=>{
  const s=report(ledger(wx(),cmb({cents:6801,time:'12:00:19'}),cmb({flow:'in'})));
  assert.equal(s.net,13601);assert.equal(s.links.length,0);assert.equal(s.pending.length,0);
});
test('同一天有多个相同金额时先保留每条，人工选择只允许一对一',()=>{
  const w=wx(),v=wx({time:'15:30:00'}),b=cmb();
  const state=ledger(w,v,b),s=report(state);
  assert.equal(s.links.length,0);assert.equal(s.pending.length,2);assert.equal(s.net,20400);
  const picked=decide(state,w.id,b.id,'join');
  const chosen=report(picked);assert.equal(chosen.net,13600);assert.equal(chosen.links[0].manual,true);
  assert.throws(()=>decide(picked,v.id,b.id,'join'));
  assert.equal(report(ledger(b,w,v)).pending.length,2);
});
test('自动匹配可以拆分，重新判断可以恢复',()=>{
  const w=wx(),b=cmb(),start=ledger(w,b),split=decide(start,w.id,b.id,'apart');
  assert.equal(report(split).net,13600);assert.equal(report(split).reviewCount,0);
  assert.equal(report(decide(split,w.id,b.id,'reset')).net,6800);
});
test('跨月入账先核对，合并后按付款日期计入',()=>{
  const w=wx({day:'2026-11-30',time:'23:59:50'}),b=cmb({day:'2026-12-01',time:'00:00:05'}),s=ledger(w,b);
  assert.equal(report(s).pending.length,1);assert.equal(report(s,'2026-12').pending.length,1);
  const joined=decide(s,w.id,b.id,'join');
  assert.equal(report(joined).net,6800);assert.equal(report(joined,'2026-12').net,0);
  assert.equal(report(joined,'').net,6800);
});
test('没有渠道提示的同额扣款支持人工关联，但不同币值不出现在候选',()=>{
  const w=wx(),b=cmb({day:'2026-11-12',peer:'商店',desc:'消费'}),far=cmb({day:'2026-11-19'}),c=cmb({cents:6799});
  const state=ledger(w,b,far,c);
  assert.deepEqual(alternatePairs(reconcile(state),w.id).map(r=>r.id),[b.id]);
  assert.equal(report(decide(state,w.id,b.id,'join')).links.length,1);
});
test('银行卡直接消费保留，工资和利息只计收入',()=>{
  const s=report(ledger(cmb({peer:'青禾公寓',desc:'房租',cents:220000}),cmb({peer:'示例公司',desc:'工资',flow:'in',cents:1200000}),cmb({peer:'银行',desc:'结息',flow:'in',cents:117})));
  assert.equal(s.net,220000);assert.equal(s.income,1200117);assert.equal(s.balance,980117);
  assert.equal(s.byCategory[0].category,'居家住房');
});
test('关闭、失败、撤销、未付款不计入支出',()=>{
  for(const status of ['已关闭','支付失败','交易关闭','未支付','已撤销','已取消','等待付款']) assert.equal(report(ledger(wx({status}))).net,0,status);
});
test('不把充值话费当作内部转账，单收手续费应计入',()=>{
  const s=report(ledger(ali({type:'通讯物流',desc:'话费充值',peer:'中国移动',cents:10000}),wx({type:'零钱提现手续费',peer:'财付通',desc:'提现手续费',cents:10})));
  assert.equal(s.net,10010);
  assert.equal(s.reviewCount,0);
});
test('零钱充值、提现、还款和理财本金排除，转给朋友默认保留并提示',()=>{
  for(const type of ['零钱充值','零钱提现','余额提现','信用卡还款','花呗还款','余额宝转入','基金赎回','本人账户转账']) {
    const s=report(ledger(wx({type})));
    assert.equal(s.net,0,type);assert.equal(s.internal.length,1,type);
  }
  const send=wx({type:'转账',peer:'朋友',desc:'周末费用'});
  const start=ledger(send);assert.equal(report(start).net,6800);assert.equal(report(start).flags.length,1);
  const end=setEdit(start,send.id,{kind:'transfer',category:'内部转账',checked:true});
  assert.equal(report(end).net,0);assert.equal(report(end).flags.length,0);
  assert.equal(report(setEdit(end,send.id,null)).net,6800);
});
test('全额、部分退款不算收入，不从原支付状态重复扣减',()=>{
  const w=wx({status:'已退款(¥15.00)',merchant:'order1'}),r=wx({type:'商户消费-退款',status:'退款成功',flow:'in',merchant:'order1',cents:1500,day:'2026-11-18'});
  const b=cmb({flow:'in',cents:1500,desc:'快捷退款',day:r.day});
  const s=report(ledger(w,r,b));assert.equal(s.gross,6800);assert.equal(s.refund,1500);assert.equal(s.net,5300);assert.equal(s.income,0);assert.equal(s.flags.length,0);
  assert.equal(report(ledger(w)).flags.length,1);
  const neutral=ali({flow:'neutral',type:'退款',status:'退款成功'});
  assert.equal(report(ledger(neutral)).refund,6800);
});
test('跨月退款冲减到账月，单月净支出允许为负',()=>{
  const state=ledger(wx(),wx({type:'退款',flow:'in',day:'2026-12-01',cents:1000}));
  assert.equal(report(state).net,6800);assert.equal(report(state,'2026-12').net,-1000);
  assert.equal(report(state,'').net,5800);assert.equal(timeline(reconcile(state),'2026-12').at(-1).refund,1000);
});
test('未出现在银行流水里的平台付款也保留，不同交易号不误消除',()=>{
  const first=wx(),second=wx(),third=wx();
  const result=stageImports(ledger(first),[file([second,third])]);
  assert.equal(result.batches[0].rows.length,2);
  assert.equal(report(result.ledger).net,20400);
});
test('重复导入、日期区间相交、同一文件无编号同额多笔按出现次数处理',()=>{
  const original=[cmb(),cmb(),cmb({day:'2026-11-10'})];
  const state=ledger(...original);
  assert.equal(report(state).rows.length,3);
  const repeated=stageImports(state,[file(original.map(r=>({...r,id:uuid()})))]);
  assert.equal(repeated.batches.length,0);
  const oneNew=stageImports(state,[file([cmb(),cmb(),cmb(),cmb({day:'2026-11-10'})])]);
  assert.equal(oneNew.batches[0].rows.length,1);assert.equal(oneNew.batches[0].skipped,3);
});
test('银行导入依据余额区分同一天同额的不同交易',()=>{
  const row=cmb({balance:1100}),diff=cmb({balance:2200}),same=cmb({balance:1100,time:'09:10:00',peer:'不同格式'});
  const state=stageImports(ledger(row),[file([diff,same])]).ledger;
  assert.equal(report(state).rows.length,2);
});
test('删除一批后清理对应决策和归类，不会删除另一来源',()=>{
  const w=wx(),b=cmb(),start=ledger(w,b);
  const edited=setEdit(decide(start,w.id,b.id,'apart'),w.id,{checked:true,note:'测试'});
  const end=validate(withoutBatch(edited,edited.batches[0].id));
  assert.equal(end.separate.length,0);assert.deepEqual(end.edits,{});assert.equal(report(end).net,6800);
});
test('手动补记和明文导出保留分值，避免表格公式执行',()=>{
  const state=addManual(ledger(wx(),cmb()),{day:'2026-11-20',time:'08:15:11',cents:25,peer:' =1+2',kind:'expense',category:'其他支出',note:'@value'});
  const s=report(state);
  assert.equal(s.net,6825);const csv=toCsv(s.entries);
  assert.ok(csv.includes("' =1+2"));assert.ok(csv.includes("'@value"));assert.ok(csv.includes(',0.25,'));
  assert.equal(csv.trim().split(/\r?\n/).length,3);
});
test('备份和还原保留人工决定，口令错误不接受',async()=>{
  const w=wx(),b=cmb(),state=decide(ledger(w,b),w.id,b.id,'apart');
  const blob=await encryptCopy(state,'负责任的模拟备份口令07');
  assert.ok(!blob.includes('示例餐厅'));
  assert.deepEqual(await decryptCopy(blob,'负责任的模拟备份口令07'),state);
  await assert.rejects(decryptCopy(blob,'不正确'),/口令/);
});
test('拒绝非整数分、坏日期、同一条银行记录重复关联的备份',()=>{
  const w=wx(),b=cmb(),v=ali();
  for(const patch of [{cents:3.5},{day:'2026-11-31'},{id:'x" onfocus="1'}])assert.throws(()=>ledger({...w,...patch}));
  const bad=ledger(w,v,b);
  bad.linked.push([w.id,b.id],[v.id,b.id]);assert.throws(()=>validate(bad));
});


test('零钱提现和充值按银行侧方向核对，不互相冲为收入或支出',()=>{
  const withdrawal=wx({flow:'out',type:'零钱提现',peer:'零钱',desc:'零钱提现',status:'提现成功'});
  const bank=cmb({flow:'in',peer:'财付通-零钱提现',desc:'银联代付'});
  const recharge=wx({flow:'in',type:'零钱充值',peer:'零钱',desc:'零钱充值',status:'充值成功',cents:5000});
  const debit=cmb({cents:5000,peer:'微信支付-零钱充值'});
  const s=report(ledger(withdrawal,bank,recharge,debit));
  assert.equal(s.links.length,2);assert.equal(s.income,0);assert.equal(s.net,0);assert.equal(s.internal.length,2);
});
test('余额宝带分隔符的转入不记作消费或收入，转给他人银行卡仍需核实',()=>{
  const e=ali({desc:'余额宝-转入',type:'投资理财',flow:'neutral'});
  assert.equal(interpret(e).kind,'transfer');
  const a=ali({type:'转账到银行卡',flow:'out'});assert.equal(interpret(a).kind,'expense');assert.ok(interpret(a).attention);
});
test('没有到账的退款不当作收入或退款，混合支付需要核对',()=>{
  for(const status of ['退款中','退款失败','退款关闭','待入账']) {
    const s=report(ledger(ali({type:'退款',status,flow:'in'})));
    assert.equal(s.net,0);assert.equal(s.income,0);assert.equal(s.refund,0);
  }
  const s=report(ledger(wx({method:card+'+零钱'}),cmb()));assert.equal(s.links.length,0);assert.equal(s.flags.length,1);
});
test('通用摘要和具体商户分别处理，避免关键词掩盖名称冲突',()=>{
  assert.equal(report(ledger(wx(),cmb({peer:'财付通支付科技有限公司'}))).links.length,1);
  assert.equal(report(ledger(wx(),cmb({peer:'财付通-另一家快捷支付商户'}))).links.length,0);
  assert.equal(report(ledger(wx(),cmb({peer:'',desc:'财付通-另一家商户'}))).links.length,0);
});
test('分来源净支出只按合并后的主记录计算，合计等于本月净支出',()=>{
  const s=report(ledger(wx(),cmb(),ali({cents:800,method:'余额'}),cmb({cents:1400,peer:'直付超市'}),wx({type:'退款',flow:'in',cents:300,method:'零钱'})));
  assert.deepEqual(s.counts.map(c=>c.net),[6500,800,1400,0]);assert.equal(s.counts.reduce((v,c)=>v+c.net,0),s.net);
});
