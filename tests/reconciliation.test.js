import test from 'node:test';
import assert from 'node:assert/strict';
import {uuid} from '../ui/values.js';
import {emptyLedger,stageImports,validate,decide,setEdit,withoutBatch,splitGroup,addManual} from '../ui/ledger.js';
import {interpret,walletFunding} from '../ui/classify.js';
import {reconcile,summarize,timeline} from '../ui/match.js';
import {looksLikeReturn,personalAmount,netAmount,assignReturn,removeReturn,returnOptions} from '../ui/reimburse.js';
import {toCsv,encryptCopy,decryptCopy} from '../ui/storage.js';

const card='招商银行储蓄卡(1234)';
const wx=(extra={})=>({id:uuid(),source:'wx',day:'2026-12-13',time:'15:20:36',flow:'out',cents:20000,method:card,
  type:'商户消费',peer:'小桥火锅',desc:'聚餐',trade:uuid(),merchant:'',balance:null,status:'支付成功',memo:'',...extra});
const bank=(extra={})=>wx({source:'cmb',time:'',method:'',desc:'快捷支付',type:'',trade:'',status:'',...extra});
const receipt=(extra={})=>wx({flow:'in',type:'转账',method:'零钱',status:'已收钱',peer:'朋友甲',desc:'晚餐 AA',time:'20:20:00',cents:8000,...extra});
const file=rows=>({name:'演示数据.csv',source:rows[0].source,rows,warnings:[],issues:[]});
const create=(...rows)=>validate(stageImports(emptyLedger(),Array.from(Map.groupBy(rows,x=>x.source).values(),file)).ledger);
const summary=(state,month='')=>summarize(reconcile(validate(state)),month);
const apply=(state,w,r,n)=>validate(assignReturn(state,reconcile(state),w.id,r.id,n));
const knownCard=()=>[wx({cents:4500}),bank({cents:4500}),wx({cents:3200}),bank({cents:3200})];

test('招行省略时间和支付渠道，名称一致或平台商户别称仍按消费各计一次',()=>{
  const state=create(wx({peer:'LakeBooks',cents:1750}),bank({peer:'LakeBooks',cents:1750}),
    wx({peer:'美团',cents:8260}),bank({peer:'美团平台商户',cents:8260}));
  const snapshot=structuredClone(state);
  const s=summary(state);
  assert.deepEqual([s.links.length,s.pending.length,s.reviewCount,s.net,s.avoided],[2,0,0,10010,10010]);
  assert.ok(s.links.every(p=>!p.manual&&p.proof.includes('交易对方相符')));
  assert.deepEqual(state,snapshot);
  assert.deepEqual(summary({...state,batches:state.batches.toReversed()}).net,10010);
});
test('支付宝和微信同日同额的不同消费，按商户互相对应，不靠导入顺序',()=>{
  const a=wx({source:'ali',peer:'南湾咖啡'}),w=wx(),b=bank(),c=bank({peer:'南湾咖啡'});
  const s=summary(create(c,b,w,a));
  assert.equal(s.net,40000);assert.equal(s.pending.length,0);
  for(const p of s.links)assert.equal(p.wallet.peer,p.bank.peer);
});
test('直接刷卡的非快捷交易、入账时间冲突、渠道冲突、卡尾号冲突不能按异名扣款合并',()=>{
  for(const extra of [{desc:'银联消费'},{desc:'ATM取款'},{time:'19:00:00'},{peer:'支付宝-其他'},{method:'一卡通(7654)'},
     {desc:'跨行汇款'},{day:'2026-12-14'},{cents:20001},{flow:'in'}]){
    assert.equal(summary(create(...knownCard(),wx(),bank({peer:'其他商家',...extra}))).links.length,2);
  }
  assert.equal(summary(create(wx(),bank({method:'招商银行储蓄卡(9876)'}))).links.length,0);
});
test('单独的异名快捷扣款先核对，形成同一卡的两笔独立证据后自动去重',()=>{
  const w=wx(),b=bank({peer:'演示餐饮管理公司'});
  assert.equal(summary(create(w,b)).links.length,0);
  assert.equal(summary(create(...knownCard().slice(0,2),w,b)).links.length,1);
  const full=summary(create(...knownCard(),w,b));
  assert.equal(full.links.length,3);assert.equal(full.pending.length,0);
  assert.equal(full.links.find(p=>p.wallet.id===w.id).viaCard,true);
  const secondCard=wx({cents:9900,method:'招商银行储蓄卡(9876)'});
  assert.equal(summary(create(...knownCard(),w,b,secondCard)).links.length,2);
});
test('本人手动关联的卡是凭据，分开计算或编辑扣款后不可重新自动合并',()=>{
  const a=wx({cents:3300}),c=bank({cents:3300}),w=wx(),b=bank({peer:'收单机构'});
  const state=decide(create(a,c,w,b),a.id,c.id,'join');
  assert.equal(summary(state).links.length,2);
  assert.equal(summary(decide(state,w.id,b.id,'apart')).links.length,1);
  assert.equal(summary(setEdit(state,b.id,{checked:true,note:'这是另一笔付款'})).links.length,1);
  const other=decide(state,w.id,b.id,'join');
  assert.ok(summary(other).links.every(p=>p.manual));
});
test('同额消费只能去掉银行镜像，不能把两个订单合成一个',()=>{
  const w=wx(),v=wx({time:'16:00:00'}),b=bank(),c=bank();
  const state=create(w,v,b,c);
  const s=summary(state);
  assert.deepEqual([s.rows.length,s.entries.length,s.links.length,s.net,s.pending.length],[4,2,2,40000,0]);
  assert.equal(s.links[0].group,s.links[1].group);
  assert.equal(s.entries[0].other,undefined);
  const ungrouped=splitGroup(state,s.links[0].group);
  assert.equal(summary(ungrouped).links.length,0);assert.equal(summary(ungrouped).pending.length,0);
  assert.equal(summary(ungrouped).net,80000);
  assert.equal(summary(decide(ungrouped,w.id,b.id,'join')).net,60000);
  assert.equal(summary(create(w,v,b)).links.length,0);
  assert.equal(summary(create(w,b,c)).links.length,0);
});
test('同尾号异名扣款在证据齐全、数量相等、同一支付平台时才可按组去重',()=>{
  const w=wx(),v=wx({peer:'儿童书店'}),b=bank({peer:'甲方餐饮公司'}),c=bank({peer:'乙方文化公司'});
  const full=summary(create(...knownCard(),w,v,b,c));
  const groups=full.links.filter(p=>p.group);
  assert.equal(groups.length,2);assert.equal(groups[0].group.banks.length,2);
  assert.equal(summary(create(...knownCard(),w,v,b)).links.length,2);
  assert.equal(summary(create(...knownCard(),w,{...v,source:'ali'},b,c)).links.length,2);
  assert.equal(summary(create(...knownCard(),w,v,b,{...c,time:'15:20:30'})).links.length,2);
});
test('优惠券不是第二个扣款账户，组合支付、信用卡与余额支付不推断招行借记卡',()=>{
  for(const method of [card+'+满减券',card+'&商户优惠','优惠红包＋'+card]){
    assert.equal(walletFunding({method}),'cmb');
    assert.equal(summary(create(wx({method}),bank())).links.length,1);
  }
  for(const method of [card+'+零钱',card+'&支付宝余额',card+'+储值卡','花呗','中国银行储蓄卡(1234)','招商银行信用卡(1234)','亲属卡']){
    assert.equal(walletFunding({method}),'other',method);
    assert.equal(summary(create(wx({method}),bank())).links.length,0);
  }
});
test('不同日期、方向、金额不自动合并，平台转入不自动视为还款',()=>{
  const w=wx(),b=bank(),r=receipt({cents:w.cents});
  const s=summary(create(w,b,r));
  assert.deepEqual([s.links.length,s.reimbursements.length,s.net,s.income,s.reviewCount],[1,0,20000,20000,1]);
  assert.equal(s.flags[0].returnCandidate,true);
  for(const extra of [{day:'2026-12-12'},{flow:'in'},{cents:20001}]){
    assert.equal(summary(create(w,{...b,...extra})).links.length,0);
  }
});
test('同一笔转入标为收入后不反复提示，工资、利息和真实退款不触发垫付建议',()=>{
  const r=receipt(),s=setEdit(create(r),r.id,{checked:true});
  assert.equal(summary(s).flags.length,0);
  for(const p of [receipt({desc:'工资'}),receipt({desc:'结息'}),receipt({desc:'商户退款'})]){
    assert.equal(looksLikeReturn({...p,...interpret(p)}),false);
  }
});


test('一笔 200 元消费收到 80 元，明细、来源、分类、趋势和 CSV 只计个人承担的 120 元',()=>{
  const w=wx(),b=bank(),r=receipt(),state=apply(create(w,b,r),w,r,8000);
  const book=reconcile(state),s=summarize(book,'2026-12');
  assert.deepEqual([s.paid,s.recovered,s.returned,s.net,s.income,s.balance],[20000,8000,8000,12000,0,-12000]);
  assert.deepEqual(s.byCategory,[{category:'餐饮美食',cents:12000}]);
  assert.equal(s.counts[0].net,12000);assert.equal(s.counts[2].net,0);
  assert.equal(timeline(book,'2026-12').at(-1).net,12000);
  assert.equal(personalAmount(book.entryById.get(r.id)),0);assert.equal(netAmount(book.entryById.get(w.id)),12000);
  assert.equal(s.reviewCount,0);
  assert.equal(w.cents,20000);assert.equal(b.cents,20000);assert.equal(r.cents,8000);
  assert.match(toCsv(book.entries),/,200\.00,120\.00,0\.00,0\.00,120\.00,80\.00,0\.00,/);
  assert.match(toCsv(book.entries),/,80\.00,0\.00,0\.00,0\.00,0\.00,0\.00,80\.00,/);
});
test('跨月转回抵扣原消费月，转入月只记剩余收入，退款只扣一次',()=>{
  const w=wx(),b=bank(),r=receipt({day:'2027-01-03'}),
        refund=receipt({type:'商户退款',cents:1800,day:'2027-01-04'});
  const state=apply(create(w,b,r,refund),w,r,5000);
  const a=summary(state,'2026-12'),d=summary(state,'2027-01');
  assert.deepEqual([a.net,a.income,a.recovered,a.reimbursements.length],[15000,0,5000,1]);
  assert.deepEqual([d.net,d.income,d.recovered,d.returned,d.reimbursements.length],[-1800,3000,0,5000,1]);
  assert.equal(summary(state).net,a.net+d.net);
  assert.equal(summary(state).balance,a.balance+d.balance);
  assert.throws(()=>apply(state,w,refund,100));
});
test('多人分摊一餐、同笔转入分给两餐、重复提交、修改及解除均可逆',()=>{
  const a=wx(),b=wx({cents:3000}),r1=receipt(),r2=receipt({cents:15000,peer:'朋友乙'});
  const original=create(a,b,r1,r2);
  const first=apply(original,a,r1,8000);
  const second=apply(apply(first,a,r2,12000),b,r2,3000);
  const same=apply(second,b,r2,3000);
  assert.deepEqual([summary(same).net,summary(same).income,same.reimbursements.length],[0,0,3]);
  assert.equal(summary(same).byCategory.length,0);
  const modified=apply(same,b,r2,1000);
  assert.deepEqual([summary(modified).net,summary(modified).income],[2000,2000]);
  const undone=removeReturn(removeReturn(modified,b.id,r2.id),a.id,r2.id);
  assert.deepEqual(summary(undone).net,summary(first).net);
  const back=removeReturn(undone,a.id,r1.id);
  assert.deepEqual(back,original);
  assert.equal(summary(back).reviewCount,2);
});
test('抵扣不可超过任一方可用余额，损坏的备份、错误类型和重复关系会被拒绝',()=>{
  const a=wx(),b=wx({cents:3000}),r1=receipt(),r2=receipt({cents:18000});
  const first=apply(create(a,b,r1,r2),a,r1,6500);
  for(const n of [0,-1,0.3,NaN,Infinity,8001])assert.throws(()=>apply(first,a,r1,n));
  assert.throws(()=>apply(first,b,r1,1501));assert.throws(()=>apply(first,a,r2,13501));
  assert.throws(()=>apply(first,r1,a,100));
  assert.throws(()=>validate(setEdit(first,a.id,{kind:'transfer',checked:true})),/已有垫付/);
  assert.throws(()=>validate(setEdit(first,r1.id,{kind:'ignore',checked:true})),/已有垫付/);
  const x=first.reimbursements[0];
  for(const reimbursements of [null,{},[x,x],[{...x,cents:8001}],[{...x,receipt:'absent'}],[{...x,cents:-100}]]){
    assert.throws(()=>validate({...first,reimbursements}));
  }
});
test('已有垫付关联的银行支出不被之后导入的平台账单悄悄隐藏',()=>{
  const w=wx(),b=bank(),r=receipt();
  const first=apply(create(b,r),b,r,8000);
  const both=validate(stageImports(first,[file([w])]).ledger);
  assert.equal(summary(both).links.length,0);
  assert.equal(summary(both).pending.length,1);
  assert.throws(()=>decide(both,w.id,b.id,'join'),/已有垫付/);
  assert.equal(summary(removeReturn(both,b.id,r.id)).links.length,1);
});
test('手动账目编辑保留已有关系，删除来源批次会解除关系并恢复净支出',()=>{
  const w=wx(),manual={day:w.day,time:'22:01:03',cents:8000,peer:'朋友甲',kind:'income',category:'其他收入',note:''};
  const first=addManual(create(w),manual),r=first.batches.at(-1).rows[0];
  const next=apply(first,w,r,8000);
  const updated=validate(addManual(next,{...manual,note:'分摊餐费'},r.id));
  assert.equal(summary(updated).net,12000);
  assert.throws(()=>validate(addManual(updated,{...manual,cents:1000},r.id)),/转入金额/);
  const cleared=withoutBatch(updated,updated.batches.at(-1).id);
  assert.equal(summary(cleared).net,20000);assert.equal(cleared.reimbursements.length,0);
});
test('候选优先显示相近的同额和对半分，不猜测自动关联，排除已关联记录和收入互配',()=>{
  const r=receipt({cents:10000}),w=wx(),a=wx({day:'2026-10-23',peer:'境外餐厅',cents:9500});
  const state=create(w,a,r,receipt());
  const options=returnOptions(reconcile(state),r.id);
  assert.equal(options.length,2);assert.equal(options[0].entry.id,w.id);assert.equal(options[0].hint,'恰好一半');
  assert.equal(returnOptions(reconcile(state),r.id,'境外')[0].entry.id,a.id);
  const paid=apply(state,w,r,5000);
  assert.equal(returnOptions(reconcile(paid),r.id).length,1);
  assert.equal(state.reimbursements.length,0);
});
test('旧版文件无垫付字段也能打开，新版加密备份往返后抵扣金额不变',async()=>{
  const w=wx(),b=bank(),r=receipt(),old=create(w,b,r);
  delete old.reimbursements;
  assert.equal(summary(old).net,20000);
  const current=apply(old,w,r,8000),pass='这是一份模拟账单-112';
  const back=validate(await decryptCopy(await encryptCopy(current,pass),pass));
  assert.deepEqual(back,current);assert.equal(summary(back).net,12000);
});

test('同额转入即使标有招行和渠道也不能用消费规则自动配对',()=>{
  const r=receipt({method:card}),b=bank({flow:'in',desc:'微信转账',peer:'财付通-朋友甲',cents:r.cents});
  const s=summary(create(r,b));assert.equal(s.links.length,0);
  assert.equal(s.income,16000);assert.equal(s.reimbursements.length,0);
});
test('用户确认收入后，仍可在详情主动使用它抵扣，解除后仍保持确认状态',()=>{
  const w=wx(),r=receipt();
  const checked=setEdit(create(w,r),r.id,{checked:true});
  const state=apply(checked,w,r,3500);
  assert.equal(summary(state).net,16500);assert.equal(summary(state).income,4500);
  assert.equal(summary(removeReturn(state,w.id,r.id)).reviewCount,0);
});
test('待抵扣候选支持三人均摊，不能仅凭比例自动抵扣',()=>{
  const w=wx({cents:24000}),r=receipt();
  const book=reconcile(create(w,r));
  assert.equal(returnOptions(book,r.id)[0].hint,'恰好 1/3');
  assert.equal(book.reimbursements.length,0);
});
