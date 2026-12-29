import test from 'node:test';
import assert from 'node:assert/strict';
import {pictureDraft,pictureFile,blankPictureRow,pictureLines} from '../ui/screen.js';
import {emptyLedger,stageImports,validate,withoutBatch} from '../ui/ledger.js';
import {reconcile,summarize} from '../ui/match.js';
import {uuid} from '../ui/values.js';
import {interpret} from '../ui/classify.js';
import {toCsv} from '../ui/storage.js';

function sample(...pairs){
  const left=[],right=[];
  for(const [j,fields] of pairs.entries()) {
    const [a,b]=Array.isArray(fields)?fields:[fields];
    if(a) left.push({x:30,y:40*j,w:a.length*12,h:20,t:a,line:j});
    if(b) right.push({x:560,y:40*j+2,w:b.length*12,h:18,t:b,line:j+pairs.length});
  }
  return {width:800,height:pairs.length*40,preview:'never-saved',words:left.concat(right)};
}
const read=(...p)=>pictureDraft(sample(...p),'2026-11');
const draft=(o={})=>({...blankPictureRow(),day:'2026-11-17',time:'12:08:00',cost:'68.50',peer:'西湖面馆',kind:'expense',method:'招商银行储蓄卡',...o});
const record=(o={})=>({id:uuid(),source:'wx',day:'2026-11-17',time:'12:08:19',cents:6850,peer:'西湖面馆',type:'商户消费',flow:'out',desc:'午餐',memo:'',trade:uuid(),method:'招商银行储蓄卡(1234)',status:'已支付',merchant:'',balance:null,...o});
const file=rows=>({source:rows[0].source,name:'测试.csv',rows,issues:[],warnings:[]});
const ledger=(...files)=>validate(stageImports(emptyLedger(),files).ledger);
const stats=book=>summarize(reconcile(validate(book)));
test('左右栏分别返回时，按视觉行配对并跳过月、日合计',()=>{
  const parsed=read('2026年12月',['本月支出 72.50','收入 800.00'],['12月24日 周四','支出72,50'],['零食店','-68.50'],['地铁乘车','-4.00'],['12月22日 周二','收入800.00'],['兼职收入','+800.00']);
  assert.equal(parsed.count,3);
  assert.deepEqual(parsed.rows.map(r=>[r.peer,r.cost,r.day]),[['零食店','68.50','2026-12-24'],['地铁乘车','4.00','2026-12-24'],['兼职收入','800.00','2026-12-22']]);
  const b=ledger(pictureFile(parsed.rows));
  assert.equal(stats(b).net,7250);assert.equal(stats(b).income,80000);
  assert.ok(!JSON.stringify(b).includes('never-saved'));
});
test('横向短线识别成圆点、金额识别成中文逗号，保留复核提示',()=>{
  const capture=sample('2026年11月',['西湖面馆','68，50'],'11月17日 12：08');
  capture.words.push({x:545,y:49,w:12,h:4,line:4,t:'·'});
  const d=pictureDraft(capture);
  assert.equal(pictureLines(capture)[1].fields[1],'-68,50');
  assert.equal(d.rows[0].cost,'68.50');assert.equal(d.rows[0].kind,'expense');
  assert.equal(d.rows[0].time,'12:08:00');assert.ok(d.rows[0].notes.some(n=>n.includes('小数点')));
});
test('单笔详情提取付款时间、金额与银行卡，排除原价、优惠和单号',()=>{
  const d=read('账单详情','江南小馆','-68·00',['当前状态','支付成功'],['支付时间','2026年12月19日18:25:14'],['付款方式','招商银行储蓄卡(1234)'],['优惠','￥4.50'],['订单金额','￥72.50'],['交易单号','1265678934567']);
  assert.equal(d.count,1);
  const r=d.rows[0];
  assert.deepEqual([r.day,r.time,r.peer,r.method,r.cost],['2026-12-19','18:25:14','江南小馆','招商银行储蓄卡','68.00']);
});
test('跨年明细和不同月份的退款使用画面中的年份',()=>{
  const d=read('2026年1月',['退款-日用超市','+22.05'],'1月02日20:09','2025年12月',['日用超市','-22.05'],'12月31日10:20');
  assert.equal(d.rows[0].kind,'refund');
  const book=reconcile(ledger(pictureFile(d.rows)));
  assert.equal(summarize(book,'2026-01').net,-2205);assert.equal(summarize(book,'2025-12').net,2205);
});
test('只识别到金额时不猜收支方向、日期或商户名，未补全不能记账',()=>{
  const d=read('4.00');
  assert.equal(d.rows[0].day,'');assert.equal(d.rows[0].kind,'');assert.equal(d.rows[0].peer,'');
  assert.throws(()=>pictureFile(d.rows),/日期/);
  assert.throws(()=>pictureFile([draft({kind:''})]),/收支方向/);
  assert.throws(()=>pictureFile([draft({peer:'   '})]),/交易对方/);
});
test('拒绝非法日期、金额、时间、付款方式和过大批次',()=>{
  for(const o of [{day:'2026-02-29'},{cost:'0'},{cost:'-15.30'},{cost:'11.001'},{cost:'1e2'},{time:'24:19'},{method:'未知'},{kind:'unknown'}])
    assert.throws(()=>pictureFile([draft(o)]));
  assert.throws(()=>pictureFile([]));
  assert.throws(()=>pictureFile(Array.from({length:71},()=>draft())));
});
test('交易来源仍属微信，可以正常分类和按渠道合并招行扣款',()=>{
  const b=ledger(pictureFile([draft()]),file([record({source:'cmb',peer:'财付通-西湖面馆',trade:'',time:'',type:'',method:'',desc:'快捷支付'})]));
  const report=stats(b);
  assert.equal(report.net,6850);assert.equal(report.links.length,1);
  assert.equal(report.entries[0].category,'餐饮美食');
  assert.equal(toCsv(report.entries).trim().split('\r\n').length,2);
});
test('无法确认付款卡时让用户对账，明确零钱付款时不并入招行',()=>{
  const bank=file([record({source:'cmb',peer:'财付通-西湖面馆',trade:'',time:'',method:''})]);
  const unknown=stats(ledger(pictureFile([draft({method:''})]),bank));
  assert.equal(unknown.links.length,0);assert.equal(unknown.pending.length,1);
  assert.equal(stats(ledger(pictureFile([draft({method:'零钱'})]),bank)).pending.length,0);
});
test('重复画面按出现次数处理，单张图里的两笔相同消费都保留',()=>{
  const b=ledger(pictureFile([draft(),draft()]));
  assert.equal(stats(b).net,13700);
  const next=stageImports(b,[pictureFile([draft(),draft()])]);
  assert.equal(next.batches.length,0);assert.equal(next.results[0].duplicateRows.length,2);
});
test('微信画面、微信月账单和招行流水相遇时，确认后只记一次',()=>{
  const base=ledger(pictureFile([draft()]));
  const prior=base.batches[0].rows[0],wx=record(),bank=record({source:'cmb',peer:'微信支付-西湖面馆',trade:'',method:'',time:''});
  const incoming=[file([wx]),file([bank])];
  const pending=stageImports(base,incoming);
  assert.equal(pending.unresolved,1);
  assert.equal(stageImports(base,incoming,{[wx.id]:'invalid'}).unresolved,1);
  const merged=stageImports(base,incoming,{[wx.id]:prior.id});
  assert.equal(merged.unresolved,0);assert.equal(merged.batches.length,1);
  assert.equal(stats(merged.ledger).net,6850);
  assert.equal(stats(withoutBatch(merged.ledger,merged.batches[0].id)).net,6850);
  assert.equal(stats(base).rows.length,1);
});
test('先导入表格，再记画面，允许保留同日同额的另一笔',()=>{
  const old=record();const b=ledger(file([old]));
  const img=pictureFile([draft({peer:'另一家店',time:'18:33:00'})]),r=img.rows[0];
  assert.equal(stageImports(b,[img]).unresolved,1);
  assert.equal(stats(stageImports(b,[img],{[r.id]:'keep'}).ledger).net,13700);
  assert.equal(stats(stageImports(b,[img],{[r.id]:old.id}).ledger).net,6850);
});
test('同一条画面记录不能抵消一张月账单里的两笔不同交易',()=>{
  const b=ledger(pictureFile([draft()]));
  const id=b.batches[0].rows[0].id;
  const a=record(),c=record({time:'20:09:31'});
  const preview=stageImports(b,[file([a,c])],{[a.id]:id,[c.id]:id});
  assert.equal(preview.results[0].duplicateRows.length,1);assert.equal(stats(preview.ledger).net,13700);
});
test('不混淆支付宝、其他日期、退款与原支付',()=>{
  const b=ledger(pictureFile([draft()]));
  assert.equal(stageImports(b,[file([record({source:'ali'})])]).unresolved,0);
  assert.equal(stageImports(b,[file([record({flow:'in',type:'退款'}),record({day:'2026-11-16'})])]).unresolved,0);
});
test('来源篡改、不支持的类型以及带预设订单号的截图记录无法通过校验',()=>{
  for(const change of [{preset:'something'},{trade:'1234567'},{capture:'yes'}]){
    const b=ledger(pictureFile([draft()]));
    Object.assign(b.batches[0].rows[0],change);
    assert.throws(()=>validate(b));
  }
});
test('微信退款、内部转账及不计收支可逐笔明确指定',()=>{
  const f=pictureFile([draft({kind:'refund'}),draft({kind:'transfer'}),draft({kind:'ignore'})]);
  assert.deepEqual(f.rows.map(r=>interpret(r).kind),['refund','transfer','ignore']);
  assert.equal(stats(ledger(f)).net,-6850);
});


test('画面中的零钱充值和提现排除本金，独立提现手续费仍计支出',()=>{
  const p=read('2026年11月',['零钱充值','-300.00'],'11月11日 18:22',['零钱提现','-120.00'],'11月12日 09:15',['零钱提现手续费','-0.12'],'11月12日 09:15');
  const f=pictureFile(p.rows);
  assert.deepEqual(f.rows.map(r=>[r.preset,r.flow]),[['transfer','out'],['transfer','in'],['expense','out']]);
  assert.equal(stats(ledger(f)).net,12);
});
test('商户名中的银行名称不构成招行付款证据',()=>{
  const p=read('2026年11月',['招商银行积分商城','-38.50'],'11月11日 10:00');
  assert.equal(p.rows[0].method,'');
});
test('单笔详情的支付失败状态不会预记为消费',()=>{
  const p=read('账单详情','果茶小馆','-16.00',['当前状态','支付失败'],['支付时间','2026年11月25日 19:17:09']);
  assert.equal(p.rows[0].kind,'ignore');
  assert.equal(stats(ledger(pictureFile(p.rows))).net,0);
});

test('截图只写储蓄卡，确认同一笔后补全微信付款卡，无需再确认银行镜像',()=>{
  const base=ledger(pictureFile([draft({method:'储蓄卡'})])),before=structuredClone(base);
  const prior=base.batches[0].rows[0],wx=record({method:'中国工商银行储蓄卡(0123)'});
  const bank=record({source:'bank',issuer:'中国工商银行',cardType:'debit',cardTail:'0123',peer:'微信支付-西湖面馆',trade:'',method:'',time:''});
  const incoming=[file([wx]),file([bank])];
  const pending=stageImports(base,incoming);
  assert.deepEqual(pending.supplemented,[]);assert.equal(pending.unresolved,1);
  assert.equal(stageImports(base,incoming,{[wx.id]:'keep'}).supplemented.length,0);
  const merged=stageImports(base,incoming,{[wx.id]:prior.id});
  assert.equal(merged.supplemented.length,1);assert.equal(merged.batches.length,1);
  assert.deepEqual(before,base);
  assert.equal(merged.ledger.batches[0].rows[0].method,'储蓄卡');
  assert.equal(merged.ledger.batches[0].rows[0].statementMethod,'中国工商银行储蓄卡(0123)');
  const result=stats(validate(structuredClone(merged.ledger)));
  assert.equal(result.net,6850);assert.equal(result.links.length,1);assert.equal(result.pending.length,0);
  assert.equal(result.links[0].wallet.funding.tail,'0123');
  assert.equal(stats(withoutBatch(merged.ledger,merged.batches[0].id)).net,6850);
});
test('只有月账单补全付款卡时不需要新增交易，不改时间、金额、备注和截图去重键',()=>{
  const base=ledger(pictureFile([draft({method:''})]));
  const prior=base.batches[0].rows[0],wx=record({method:'建行信用卡(0046)'});
  base.edits[prior.id]={note:'旅行报销',checked:true};
  const res=stageImports(base,[file([wx])],{[wx.id]:prior.id});
  assert.equal(res.batches.length,0);assert.equal(res.supplemented.length,1);
  assert.equal(res.ledger.edits[prior.id].note,'旅行报销');
  assert.deepEqual(validate(res.ledger).batches[0].rows[0],{...prior,statementMethod:'中国建设银行信用卡(0046)'});
  assert.equal(stageImports(res.ledger,[pictureFile([draft({method:''})])]).batches.length,0);
  const again=stageImports(res.ledger,[file([wx])],{[wx.id]:prior.id});
  assert.equal(again.supplemented.length,0);assert.equal(stats(again.ledger).net,6850);
});
test('保留明确的画面付款方式，卡种冲突、混合付款和来源不一致时不补全',()=>{
  for(const [screen,method] of [['零钱','建行储蓄卡(0123)'],['信用卡','建行储蓄卡(0123)'],['储蓄卡','农业银行信用卡(0123)'],
    ['储蓄卡','建行储蓄卡(0123)+余额'],['','银行卡(0123)'],['招商银行储蓄卡','建行储蓄卡(1234)']]){
    const book=ledger(pictureFile([draft({method:screen})])),prior=book.batches[0].rows[0],w=record({method});
    const res=stageImports(book,[file([w])],{[w.id]:prior.id});
    assert.deepEqual(res.ledger,book);assert.equal(res.supplemented.length,0);
  }
  const book=ledger(pictureFile([draft({method:'储蓄卡'})])),prior=book.batches[0].rows[0];
  const a=record({method:'建行储蓄卡(0123)'}),b=record({method:'工行储蓄卡(0123)'});
  const res=stageImports(book,[file([a]),file([b])],{[a.id]:prior.id,[b.id]:prior.id});
  assert.deepEqual(res.ledger,book);assert.equal(res.supplemented.length,0);
  for(const bad of ['信用卡','备注冒充卡号','中国工商银行信用卡(0123)','中国工商银行储蓄卡(1234567890123456)']){
    const copy=structuredClone(book);copy.batches[0].rows[0].statementMethod=bad;
    assert.throws(()=>validate(copy));
  }
});
