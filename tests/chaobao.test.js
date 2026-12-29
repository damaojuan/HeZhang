import test from 'node:test';
import assert from 'node:assert/strict';
import {uuid} from '../ui/values.js';
import {parseTable,readText} from '../ui/parse.js';
import {emptyLedger,validate,decide,stageImports,setEdit} from '../ui/ledger.js';
import {interpret} from '../ui/classify.js';
import {reconcile,summarize,timeline,alternatePairs} from '../ui/match.js';
import {looksLikeReturn,returnOptions,assignReturn,removeReturn} from '../ui/reimburse.js';
import {toCsv,encryptCopy,decryptCopy} from '../ui/storage.js';
import {home} from '../ui/dashboard.js';
import {filtered,cleanFilter} from '../ui/lists.js';

const month='2026-12';
const bank=(desc='朝朝宝转出',flow='in',extra={})=>({id:uuid(),source:'cmb',day:'2026-12-25',time:'',
  flow,cents:300,method:'',type:'',peer:'投资',desc,trade:'',merchant:'',balance:null,status:'',memo:'',...extra});
const wallet=(extra={})=>bank('早餐','out',{source:'wx',time:'08:13:17',type:'商户消费',method:'招商银行储蓄卡(1234)',peer:'万木早餐',trade:uuid(),status:'支付成功',...extra});
const file=rows=>({name:'模拟流水.csv',source:rows[0].source,rows,warnings:[],issues:[]});
const create=(...rows)=>validate(stageImports(emptyLedger(),Array.from(Map.groupBy(rows,r=>r.source).values(),file)).ledger);
const summary=(state,m=month)=>summarize(reconcile(validate(state)),m);

test('两笔朝朝宝转出保留两个原件，连同转入本金都不进收支、垫付和待核对',()=>{
  const ledger=create(bank(),bank(),bank('朝朝宝转入','out',{cents:600}));
  const original=structuredClone(ledger);
  const book=reconcile(ledger),s=summarize(book,month);
  assert.deepEqual([s.rows.length,s.entries.length,s.internal.length,s.reviewCount],[3,3,3,0]);
  assert.deepEqual([s.net,s.income,s.balance,s.gross,s.refund,s.counts[2].net],[0,0,0,0,0,0]);
  assert.deepEqual(s.byCategory,[]);
  for(const e of s.entries){
    assert.equal(e.kind,'transfer');assert.equal(e.category,'内部转账');
    assert.equal(e.returnCandidate,false);assert.equal(e.attention,'');assert.equal(looksLikeReturn(e),false);
    assert.match(e.why,/朝朝宝/);assert.equal(e.possible,false);assert.equal(e.flow,e.primary.flow);
  }
  assert.equal(timeline(book,month).at(-1).net,0);
  assert.equal(timeline(book,month).at(-1).income,0);
  const csv=toCsv(s.entries);
  assert.equal(csv.match(/"内部转账","内部转账"/g)?.length,3);
  assert.equal(csv.match(/,3.00,0.00,0.00,0.00,0.00,/g)?.length,2);
  assert.deepEqual(ledger,original);
});
test('招行交易摘要、类型、分列和换行都能识别，保留原来的入账方向',()=>{
  for(const [label,flow,extra] of [
    ['朝朝宝转出','in',{}],['朝朝宝转入','out',{}],['朝 朝 宝\n自 动 转 出','in',{}],
    ['朝朝宝-快速赎回','in',{}],['朝朝宝（自动申购）','out',{}],['朝朝宝存入','out',{}],
    ['招行朝朝宝取出','in',{}],['现金管理','out',{type:'朝朝宝购买'}],
    ['朝朝宝','in',{type:'转出'}],['转入','out',{peer:'朝朝宝'}],['赎回','in',{peer:'招商银行朝朝宝'}],
    ['投资','in',{memo:'朝朝宝转出'}],['朝朝宝转出（微信支付）','in',{}],['朝朝宝转出（信用卡还款）','in',{}],
    ['朝朝宝','out',{memo:'自动转入'}],['朝朝宝转出','in',{status:'处理中'}]
  ]){
    const result=interpret(bank(label,flow,extra));
    assert.equal(result.kind,'transfer',label);assert.equal(result.flow,flow);assert.equal(result.attention,'',label);
  }
});
test('从真实格式的模拟招行流水导入，余额校验、跨月汇总和重复导入保持正确',()=>{
  const rows=readText(['记账日期,币种,交易金额,联机余额,交易摘要,对手信息',
    '2026-11-30,CNY,-30.00,90.00,朝朝宝转入,投资',
    '2026-12-25,CNY,+3.00,93.00,朝朝宝转出,投资',
    '2026-12-25,CNY,-3.00,90.00,快捷支付,万木早餐',
    '2026-12-25,CNY,+3.00,93.00,朝朝宝转出,投资',
    '2026-12-25,CNY,-3.00,90.00,快捷支付,万木早餐'].join('\r\n'));
  const parsed=parseTable(rows,{name:'招商银行流水.csv'});
  assert.equal(parsed.rows.length,5);assert.equal(parsed.issues.length,0);
  const l=validate(stageImports(emptyLedger(),[parsed]).ledger);
  assert.deepEqual([summary(l,'2026-11').net,summary(l).net,summary(l,'').income,summary(l,'').reviewCount],[0,600,0,0]);
  assert.equal(stageImports(l,[parsed]).batches.length,0);
});
test('同额的实际微信或支付宝付款照常合并，本金转出不能与收入、退款或消费配对',()=>{
  for(const source of ['wx','ali']){
    const d=wallet({source}),b=bank('快捷支付','out',{peer:d.peer}),w=bank(),a=bank('朝朝宝转入','out');
    const state=create(d,b,w,a),book=reconcile(state),s=summarize(book,month);
    assert.deepEqual([s.rows.length,s.links.length,s.internal.length,s.reviewCount,s.net,s.income],[4,1,2,0,300,0]);
    assert.equal(s.links[0].bank.id,b.id);
    const income=wallet({source,peer:'投资',type:'转账',flow:'in'});
    const refund=wallet({source,peer:'投资',type:'退款',flow:'in',status:'退款成功'});
    const separate=reconcile(create(d,w,a,income,refund));
    assert.equal(separate.pending.length,0);assert.equal(separate.links.length,0);
    for(const row of separate.entries)assert.deepEqual(alternatePairs(separate,row.id),[]);
    assert.deepEqual(returnOptions(separate,d.id).map(o=>o.entry.id),[income.id]);
    assert.deepEqual(returnOptions(separate,income.id).map(o=>o.entry.id),[d.id]);
    assert.throws(()=>assignReturn(state,book,d.id,w.id,300));
  }
});
test('朝朝宝小额划转再多也不阻塞正常日常消费的匹配',()=>{
  const state=create(wallet(),bank('快捷支付','out',{peer:'万木早餐'}),...Array.from({length:110},()=>bank('朝朝宝转入','out')));
  const s=summary(state);assert.deepEqual([s.links.length,s.reviewCount,s.net,s.internal.length],[1,0,300,110]);
});
test('收益与手续费单独计入，普通转账、零钱消费、商户同名和退款不被误排除',()=>{
  const s=summary(create(bank('朝朝宝收益转入','in',{cents:100}),bank('朝朝宝分红','in',{cents:200}),
    bank('朝朝宝赎回手续费','out',{cents:20}),bank('朝朝宝转出服务费','out',{cents:10})));
  assert.deepEqual([s.income,s.net,s.reviewCount,s.internal.length],[300,30,0,0]);
  for(const [r,k] of [
    [bank('快捷支付','out',{peer:'朝朝宝便利店',memo:'朝朝宝自动转出'}),'expense'],
    [bank('微信支付','out',{peer:'美食店',memo:'朝朝宝'}),'expense'],
    [bank('他行转入','in',{peer:'好友甲',memo:'朝朝宝转出'}),'income'],
    [bank('快捷退款','in',{peer:'朝朝宝'}),'refund'],
    [wallet({peer:'朝朝宝',desc:'朝朝宝转出',method:'零钱'}),'expense'],
    [wallet({source:'ali',desc:'朝朝宝转入',flow:'in'}),'income'],
    [bank('收益入账','in',{peer:'投资'}),'income'],
    [bank('朝朝宝转出','in',{status:'交易失败'}),'ignore']
  ])assert.equal(interpret(r).kind,k,r.desc);
});
test('真正的亲友转入仍需确认，朝朝宝本金只在明细中保留',()=>{
  const r=wallet({type:'转账',peer:'好友甲',flow:'in',method:'零钱',desc:'早餐AA'}),a=bank(),b=bank('朝朝宝转入','out');
  const state=create(a,b,r),book=reconcile(state),totals=summarize(book,month);
  assert.deepEqual(totals.flags.map(x=>x.id),[r.id]);assert.equal(totals.flags[0].returnCandidate,true);
  const m={book,totals,month,trend:'day',alertFiles:0,filter:{...cleanFilter(),kind:'transfer',source:'cmb',q:'朝朝宝'}};
  assert.equal(filtered(m).length,2);
  const recent=home(m).split('最近收支').at(-1);
  assert.match(recent,/好友甲/);assert.doesNotMatch(recent,/朝朝宝/);
});
test('旧账本无需重导，保留手动归类、拆分和垫付关联，解除后恢复内部转账',async()=>{
  const d=wallet(),w=bank(),a=bank('朝朝宝转入','out');
  const state=create(d,w,a);
  const changed=setEdit(state,w.id,{kind:'income',category:'其他收入',checked:true,note:'本人指定'});
  assert.equal(summary(changed).income,300);
  assert.equal(summary(setEdit(changed,w.id,null)).income,0);
  assert.equal(summary(decide(state,d.id,a.id,'apart')).pending.length,0);
  const legacy={...state,reimbursements:[{expense:d.id,receipt:w.id,cents:100}]};
  const restored=await decryptCopy(await encryptCopy(validate(legacy),'假账单回归测试-v121'),'假账单回归测试-v121');
  assert.deepEqual(restored,legacy);assert.equal(summary(restored).income,200);
  const after=summary(removeReturn(restored,d.id,w.id));
  assert.deepEqual([after.income,after.net,after.reviewCount,after.internal.length],[0,300,0,2]);
});
