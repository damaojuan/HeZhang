import test from 'node:test';
import assert from 'node:assert/strict';
import {uuid,sum} from '../ui/values.js';
import {emptyLedger,stageImports,validate,decide,withoutBatch,splitGroup,setEdit} from '../ui/ledger.js';
import {reconcile,summarize,alternatePairs} from '../ui/match.js';
import {assignReturn} from '../ui/reimburse.js';
import {cardPaid,cardRecovered,cardNet} from '../ui/card.js';
import {filtered,cleanFilter,rowsPanel,reviewItems} from '../ui/lists.js';
import {toCsv,encryptCopy,decryptCopy} from '../ui/storage.js';
import {combineOrders,removeCombined,proposedShares,otherMethod,canCombine} from '../ui/combined.js';

const month='2026-08',day=month+'-10',card='招商银行储蓄卡(1234)';
const order=(id,cents,extra={})=>({id,source:'ali',day,time:'20:18:24',flow:'out',cents,method:card,
  type:'日用购物',peer:'模拟订单'+id,desc:'商品',trade:uuid(),merchant:'',balance:null,status:'交易成功',memo:'',...extra});
const debit=(id,cents,extra={})=>order(id,cents,{source:'cmb',time:'',method:'',desc:'快捷支付',type:'',trade:'',status:'',...extra});
const file=rows=>({name:'模拟账单.csv',source:rows[0].source,rows,warnings:[],issues:[]});
const create=(...rows)=>validate(stageImports(emptyLedger(),Array.from(Map.groupBy(rows,x=>x.source).values(),file)).ledger);
const fixture=(...extra)=>create(order('a',1650,{method:card+'&余额宝'}),order('b',13820,{time:'20:18:22'}),
  order('c',4530,{time:'20:18:19',type:'餐饮美食'}),debit('bank',19400),...extra);
const parts=[{id:'a',cents:1050},{id:'b',cents:13820},{id:'c',cents:4530}];
const merge=(state,orders=parts)=>validate(combineOrders(state,reconcile(state),'bank',orders));
const view=(state,period=month)=>{
  const book=reconcile(state);
  return {book,ledger:state,page:'list',month:period,totals:summarize(book,period),filter:{...cleanFilter(),source:'cmb',kind:'expense'}};
};
test('同分钟混合支付只给一次建议，不自动改账，卡估计不叠加平台订单',()=>{
  const state=fixture(),before=structuredClone(state),m=view(state),s=m.totals;
  assert.deepEqual(m.book.hints.get('bank'),{bank:'bank',orders:parts});
  assert.equal(m.book.hints.size,4);
  assert.deepEqual([s.paid,s.card.paid,s.links.length,s.reviewCount],[39400,19400,0,1]);
  assert.equal(reviewItems(m,'pending')[0].id,'bank');
  assert.deepEqual(state,before);
  assert.equal(view(setEdit(state,'bank',{checked:true})).book.hints.size,0);
});
test('一张付款凭据保留三笔订单、不同分类和付款来源，朝朝宝不参与',()=>{
  const state=fixture(debit('in',19400,{desc:'朝朝宝转出',flow:'in'})),before=structuredClone(state);
  const m=view(merge(state)),s=m.totals;
  assert.deepEqual([s.paid,s.net,s.avoided,s.income,s.reviewCount,s.card.paid,s.card.debits,s.card.count,s.card.sweeps],
    [20000,20000,19400,0,0,19400,1,3,1]);
  assert.deepEqual([s.entries.length,s.rows.length,s.links.length,s.card.platform.count],[4,5,1,0]);
  assert.deepEqual(s.byCategory,[{category:'日用购物',cents:15470},{category:'餐饮美食',cents:4530}]);
  assert.equal(s.card.bySource.find(c=>c.source==='ali').cents,19400);
  assert.equal(m.book.linkedById.size,4);
  assert.equal(m.book.entryById.has('bank'),false);
  for(const part of parts){
    const e=m.book.entryById.get(part.id);
    assert.equal(e.pair.wallet.id,part.id);assert.equal(e.pair.bank.id,'bank');
    assert.equal(cardPaid(e),part.cents);assert.equal(e.cents,e.primary.cents);
    assert.equal(alternatePairs(m.book,e.id).length,0);
  }
  assert.equal(reviewItems(m,'links').length,1);
  assert.deepEqual(state,before);
});
test('混合订单在招行筛选显示用卡部分，在总账保留原额，CSV 每个订单只导出一次',()=>{
  const m=view(merge(fixture()));
  assert.equal(sum(filtered(m),cardPaid),19400);
  assert.match(rowsPanel(m),/付款原额 <b>¥194\.00/);
  m.filter.kind='';assert.match(rowsPanel(m),/个人净支出 <b>¥194\.00/);
  m.filter.q='194.00';assert.equal(filtered(m).length,3);
  m.filter.q='10.50';assert.equal(filtered(m).length,1);
  m.filter={...cleanFilter(),kind:'expense'};
  assert.match(rowsPanel(m),/实际支出 <b>¥200\.00/);
  const csv=toCsv(filtered(m)).trim().split('\r\n');
  assert.equal(csv.length,4);assert.match(csv[0],/合付其他金额/);
  assert.match(csv[1],/16\.50,16\.50.*10\.50,0\.00,"银行有记录","合付 1","余额宝",6\.00/);
  assert.ok(csv.slice(1).every(row=>row.includes('"合付 1"')));
});
test('整组撤销、重做、重导、撤回任一来源都不丢原始流水或留下孤立引用',()=>{
  const state=fixture(),merged=merge(state),book=reconcile(merged);
  const undo=validate(splitGroup(merged,book.linkedById.get('c').group));
  assert.deepEqual(undo,state);assert.deepEqual(merge(undo),merged);
  const reimport=stageImports(merged,state.batches.map(b=>file(b.rows)));
  assert.equal(reimport.batches.length,0);
  assert.equal(view(validate(reimport.ledger)).totals.paid,20000);
  for(const batch of state.batches){
    const remaining=validate(withoutBatch(merged,batch.id));
    assert.equal(remaining.combined.length,0);
    assert.equal(view(remaining).totals.paid,batch.source==='cmb'?20000:19400);
  }
  assert.throws(()=>removeCombined(merged,'missing'));
});
test('旧账本兼容、金额保持整数分、加密备份可完整还原组合付款',async()=>{
  const state=fixture();delete state.combined;validate(state);
  const merged=merge(state);
  const copy=validate(await decryptCopy(await encryptCopy(merged,'fixture-only-test-1234'),'fixture-only-test-1234'));
  assert.deepEqual(copy,merged);
  assert.equal(view(copy).totals.card.paid,19400);
});
test('同额同一分钟微信订单可合并，单笔自动匹配不抢占已确认的多笔订单',()=>{
  const x=order('x',999,{source:'wx'}),y=order('y',999,{source:'wx'});
  const state=create(x,y,debit('sum',1998,{peer:'财付通'}));
  const book=reconcile(state);
  assert.ok(book.hints.has('sum'));
  const next=combineOrders(state,book,'sum',book.hints.get('sum').orders);
  const later=validate(stageImports(next,[file([debit('exact',999,{peer:'财付通'})])]).ledger);
  const m=view(later);
  assert.equal(m.totals.links.length,1);
  assert.equal(m.totals.card.debits,2);
  assert.equal(m.totals.net,2997);
  assert.equal(m.book.entryById.get('x').pair.bank.id,'sum');
  assert.throws(()=>decide(later,'x','exact','join'),/撤销/);
});
test('一笔订单多笔垫付不会冲掉其他订单或重复扣款，退款按到账记录处理',()=>{
  const original=fixture(order('friend',1400,{flow:'in',type:'转账',method:'余额'}),
    order('refund',1000,{flow:'in',type:'退款',method:card,status:'退款成功'}));
  const paid=assignReturn(original,reconcile(original),'a','friend',1400);
  const m=view(merge(paid)),a=m.book.entryById.get('a');
  assert.deepEqual([m.totals.paid,m.totals.recovered,m.totals.refund,m.totals.net,m.totals.income],[20000,1400,1000,17600,0]);
  assert.deepEqual([cardPaid(a),cardRecovered(a),cardNet(a),m.totals.card.net],[1050,1050,0,17350]);
  assert.deepEqual(view(removeCombined(m.ledger,'bank')).ledger,paid);
  const bankPaid=assignReturn(original,reconcile(original),'bank','friend',500);
  assert.throws(()=>merge(bankPaid),/垫付/);
  assert.throws(()=>validate({...m.ledger,reimbursements:bankPaid.reimbursements}),/垫付/);
});
test('手工选择可跨日期，同月按原支付日，跨月每个月仅纳入本月订单份额',()=>{
  const state=create(order('x',1200,{day:'2026-08-31'}),order('y',2200,{day:'2026-09-01'}),
    debit('bank',3400,{day:'2026-09-02'}));
  const m=merge(state,[{id:'x',cents:1200},{id:'y',cents:2200}]);
  for(const [period,value] of [['2026-08',1200],['2026-09',2200],['',3400]]){
    const s=view(m,period).totals;
    assert.deepEqual([s.paid,s.avoided,s.card.paid,s.links.length],[value,value,value,1]);
  }
  const out=create(order('x',1200,{day:'2026-08-01'}),order('y',2200),debit('bank',3400));
  assert.throws(()=>merge(out,[{id:'x',cents:1200},{id:'y',cents:2200}]),/7 天/);
});
test('同一分钟无组合付款证据的差额、多个候选、仅优惠及未知方式不自动指定差额',()=>{
  for(const method of [card,card+'&消费券','银行卡','信用卡','零钱','余额宝']){
    const a=order('a',2000,{method}),b=order('b',3000),bank=debit('bank',4800);
    assert.equal(proposedShares(bank,[a,b]),null);
    assert.equal(view(create(a,b,bank)).book.hints.size,0);
  }
  const a=order('a',2000,{method:card+'&零钱'}),b=order('b',3000,{method:card+'&余额宝'}),bank=debit('bank',4800);
  assert.equal(proposedShares(bank,[a,b]),null);
  assert.equal(view(create(a,b,bank)).book.hints.size,0);
  const same=fixture(debit('second',19400));
  assert.equal(view(same).book.hints.size,0);
  assert.equal(otherMethod(order('o',2500,{method:'余额宝'})),'');
  const mixed=merge(create(a,b,bank),[{id:'a',cents:1950},{id:'b',cents:2850}]);
  assert.equal(view(mixed).totals.card.paid,4800);
});
test('银行卡和平台方向、交易状态、付款渠道与尾号不一致时拒绝合并',()=>{
  const x=order('x',900),y=order('y',700),b=debit('bank',1600);
  const parts=[{id:'x',cents:900},{id:'y',cents:700}];
  for(const change of [{flow:'in'},{source:'wx'},{method:'招商银行信用卡'},{method:'零钱'},{status:'交易关闭'},
                        {method:'招行储蓄卡(5678)'},{type:'余额充值'}]){
    const state=create({...x,...change},y,b);
    assert.equal(view(state).book.hints.size,0);
    assert.throws(()=>merge(state,parts));
    assert.throws(()=>validate({...state,combined:[{bank:'bank',orders:parts}]}));
  }
  for(const change of [{flow:'in'},{desc:'朝朝宝转入'},{method:'卡尾号5678'},{desc:'微信支付'},{status:'交易失败'}]){
    const state=create(x,y,{...b,...change});
    assert.equal(view(state).book.hints.size,0);
    assert.throws(()=>merge(state,parts));
  }
});
test('组内外不允许重复、超额、非法精度或借用其他扣款',()=>{
  const state=fixture(debit('second',19400));
  for(const invalid of [null,{},[null],[{bank:'bank',orders:parts.slice(0,1)}],
      ...[parts.concat(parts[0]),parts.slice(0,2),[{id:'missing',cents:1050},...parts.slice(1)],
          ...[0,1049,1051,-1,1050.01,'1050',Infinity,NaN,1651].map(cents=>[{id:'a',cents},...parts.slice(1)])]
        .map(orders=>[{bank:'bank',orders}]),[{bank:'bank',orders:parts},{bank:'second',orders:parts}]]){
    assert.throws(()=>validate({...state,combined:invalid}));
  }
  const state2=merge(state);
  assert.throws(()=>merge(state2));
  assert.throws(()=>combineOrders(state2,reconcile(state2),'second',parts));
  assert.equal(canCombine(reconcile(state2).entryById.get('b')),false);
  assert.equal(view(state2).totals.net,39400);
});
test('合并后可改分类和备注，拒绝把合并中的订单改成转账及冒用已关联的单笔',()=>{
  const state=merge(fixture());
  const edit={kind:'expense',category:'学习办公',checked:true,note:'更正用途'};
  const edited=validate(setEdit(state,'b',edit));
  assert.equal(view(edited).totals.byCategory[0].category,'学习办公');
  assert.equal(view(edited).totals.net,20000);
  assert.throws(()=>setEdit(edited,'b',{...edit,kind:'transfer'}),/撤销整组/);
  assert.throws(()=>validate({...edited,edits:{a:{...edit,kind:'ignore'}}}));
  const old=fixture(debit('old',13820));
  const linked=validate(decide(old,'b','old','join'));
  assert.throws(()=>merge(linked));
  assert.throws(()=>validate({...linked,combined:state.combined}));
});
test('原始账单批次顺序不影响建议与汇总，单笔误匹配不得挤掉已确认的组',()=>{
  const state=fixture();
  for(const reverse of [true,false]){
    const batches=structuredClone(state.batches);
    if(reverse)batches.reverse();
    const reordered=validate({...state,batches});
    assert.deepEqual(view(reordered).book.hints.get('a').orders,parts);
    assert.equal(view(merge(reordered)).totals.card.paid,19400);
  }
});
