import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePdfPages} from '../ui/bankpdf.js';
import {parseTable} from '../ui/parse.js';
import {buildPreview,prepareFile} from '../ui/bank-import.js';
import {emptyLedger,validate} from '../ui/ledger.js';
import {saveCard} from '../ui/accounts.js';
import {fileSources} from '../ui/accounts-view.js';
import {demoLedger,demoMonth} from '../ui/demo.js';
import {reconcile,summarize} from '../ui/match.js';
import {pictureMethods} from '../ui/screen.js';
import {guideCards} from '../ui/components.js';
import {toCsv} from '../ui/storage.js';

const cell=(str,x,y)=>({str,width:Math.min(88,str.length*8),height:10,transform:[1,0,0,1,x,y]});
const row=(y,...fields)=>fields.flatMap((s,i)=>s?[cell(s,20+i*107,y)]:[]);
const header=row(680,'记账日期','币种','交易金额','余额','交易摘要','对手信息');
const line=row(650,'2026-11-03','CNY','-36.00','334.00','快捷支付','财付通-苹果店');
const parse=(page,name='账单.pdf',more=[])=>parsePdfPages([page,...more],{name});
const card=(s,bank,type='debit',tail='0809')=>saveCard(s,{bank,type,tail,nick:'日常'});
const book=card(card(emptyLedger(),'工行'),'建行','credit');
const asFile=(p,name='账单.pdf')=>({...p,name});

test('同一版式可以来自不同银行，版式和收款方都不决定发卡行',()=>{
  const anonymous=parse([...row(700,'对方银行：招商银行'),...header,...line]);
  assert.equal(anonymous.source,'bank');
  assert.equal(anonymous.rows[0].issuer,'');
  assert.equal(prepareFile(anonymous,[]).groups[0].required,true);
  const b=parse([...row(720,'中国工商银行储蓄卡交易明细'),...row(705,'卡号：6222000000000809'),...header,...line]);
  assert.equal(b.source,'bank');assert.equal(b.rows[0].issuer,'中国工商银行');
  assert.equal(b.rows[0].cardTail,'0809');
  assert(!JSON.stringify(b).includes('6222000000000809'));
  const g=prepareFile(b,book.cards).groups[0];
  assert.equal(g.auto,true);assert.equal(g.card.id,book.cards[0].id);
  assert.equal(prepareFile({...b,presetCard:book.cards[1].id},book.cards).groups[0].mismatch,true);
});
test('同尾号不猜测银行，账户元数据明确时才匹配',()=>{
  const p=parse([...row(700,'卡号：****0809'),...header,...line]);
  const group=prepareFile(p,book.cards).groups[0];
  assert.equal(group.required,true);assert.equal(group.eligible.length,2);
  assert.equal(buildPreview(book,[asFile(p)]).openGroups,1);
});
test('保留原储蓄卡 PDF 的接续行和余额核对，不改变原账本格式',()=>{
  const p=parse([...row(718,'招商银行一卡通'),...header,...line,cell('（分店）',554,636)],
    '2026-11.pdf',[[cell('2026-11-04 CNY +10.00 344.00 退款',20,654)]]);
  assert.equal(p.source,'cmb');assert.equal(p.rows.length,2);
  assert.equal(p.rows[0].peer,'财付通-苹果店(分店)');
  assert.equal(p.rows[1].flow,'in');assert.equal(p.rows[1].balance,34400);
  assert.equal(prepareFile(p,[]).groups[0].required,false);
  const fileOnly=parse([...header,...line],'招商银行交易流水.pdf');
  assert.equal(fileOnly.source,'cmb');
});
test('人民币支出与收入分栏，多页延续表头。保留问题页提示',()=>{
  const p=parse([...row(740,'工商银行明细'),...row(713,'卡号尾号 0809'),
    ...row(680,'交易日期','账户余额','支出金额','收入金额','对方户名','交易摘要'),
    ...row(640,'2026-10-01','838.00','62.00','—','早餐店','刷卡消费'),
    ...row(615,'2026-10-03','853.00','','15.00','早餐店','退款')],'明细.pdf',
    [row(710,'2026-10-04','845.00','8.00','','便利店','刷卡消费'),[]]);
  assert.deepEqual(p.rows.map(r=>[r.flow,r.cents]),[['out',6200],['in',1500],['out',800]]);
  assert.equal(p.issues[0].place,'第 3 页');
  assert.equal(prepareFile(p,book.cards).groups[0].card.bank,'中国工商银行');
});
test('信用卡单列金额和两种日期使用交易日，导入预览可切换符号，退款单独核算',()=>{
  const p=parse([...row(720,'中国建设银行信用卡交易明细'),...row(700,'尾号 0809'),
    ...row(680,'交易日','入账日','交易摘要','记账金额','币种'),
    ...row(661,'2026-11-20','2026-11-21','超市消费','84.55','CNY'),
    ...row(630,'2026-11-21','2026-11-23','商户退款','-10.00','人民币')]);
  assert.equal(p.source,'bank');assert.equal(p.rows[0].day,'2026-11-20');
  const g=prepareFile(p,book.cards).groups[0];
  assert.equal(g.card.id,book.cards[1].id);assert.equal(g.signed,true);
  assert.equal(g.positive,true);assert.equal(g.payments,8455);assert.equal(g.refunds,1000);
  assert.equal(prepareFile(p,book.cards,{[g.key]:{positive:false}}).rows[0].flow,'in');
});
test('无法确定列、币种异常、多个账户抬头都不能猜着入账',()=>{
  assert.throws(()=>parse([...row(740,'卡号：****0001'),...row(723,'卡号：****0002'),...header,...line]),/尾号/);
  assert.throws(()=>parse([...row(715,'交易日期','商户名称','币种','交易金额'),...row(675,'2026-10-03','示例','USD','80.00')]),/币种|人民币/);
  assert.throws(()=>parse([...row(715,'交易日期','摘要','收支方向','交易金额'),...row(675,'2026-10-03','示例','','80.00')]),/文字版/);
  assert.throws(()=>parse([...row(715,'交易日期','摘要','交易金额'),...row(675,'2026-10-03','示例','18.00'),...row(641,'交易日期','币种','交易摘要','交易金额')]),/不一致/);
});
test('银行文件、微信付款和重复导入都只记一笔，已登记卡片仍可还原',()=>{
  const p=parse([...row(740,'工行储蓄卡交易明细'),...row(710,'卡号 0809'),...header,...line]);
  const wx=parseTable([['交易时间','商品','交易对方','支付方式','金额','收/支'],
    ['2026-11-03 17:00:00','商品','苹果店','工行储蓄卡(0809)','36','支出']],{source:'wx'});
  const preview=buildPreview(book,[asFile(p),asFile(wx,'微信.csv')]);
  const view=summarize(reconcile(validate(preview.ledger)),'2026-11');
  assert.equal(preview.unresolved,0);assert.equal(view.net,3600);assert.equal(view.links.length,1);
  assert.equal(view.card.ranking[0].id,book.cards[0].id);
  const again=buildPreview(preview.ledger,[asFile(p)]);
  assert.equal(again.results[0].batch.rows.length,0);
});
test('空白账本、示例、图标、来源选择和导出表头不预设银行',()=>{
  const sources=fileSources({ledger:emptyLedger()}),demo=demoLedger();
  const text=JSON.stringify([sources,guideCards(),pictureMethods(),toCsv([]),demo]);
  assert.doesNotMatch(text,/招商银行|招行|一卡通/);
  assert.equal(Object.hasOwn(sources,'cmb'),false);
  assert.match(text,/储蓄卡/);assert.match(text,/信用卡/);
  assert.match(text,/wechat\.png/);assert.match(text,/alipay\.png/);
  const m=summarize(reconcile(validate(demo)),demoMonth);
  assert.equal(m.card.ranking.length,3);assert.equal(m.net,604630);assert.equal(m.links.length,21);
});

test('多家银行的同尾号账户相互独立，不能跨行借用商户匹配记录',()=>{
  const registry=card(card(emptyLedger(),'工行'),'建行');
  const input=(issuer,amounts)=>{
    const ledger=amounts.map(([v,n])=>['2026-11-03',-v,'快捷支付',n||'示例收单公司',issuer,'储蓄卡','0809']);
    const wallet=amounts.map(([v,n])=>['2026-11-03 10:00:00','商品',n||'早餐店',issuer+'储蓄卡(0809)',v,'支出']);
    const p=parseTable([['交易日期','交易金额','交易摘要','对方名称','银行','卡种','卡号尾号'],...ledger]);
    const w=parseTable([['交易时间','商品','交易对方','支付方式','金额','收/支'],...wallet],{source:'wx'});
    return [asFile(p,issuer+'.csv'),asFile(w,'微信'+issuer+'.csv')];
  };
  const a=input('工行',[[8,'牛奶店'],[26,'面馆'],[39]]);
  const b=input('建行',[[10,'鲜花店'],[17]]);
  const snapshot=files=>summarize(reconcile(validate(buildPreview(registry,files).ledger)),'2026-11');
  for(const s of [snapshot([...a,...b]),snapshot([...b,...a])]){
    assert.equal(s.links.length,4);
    assert.equal(s.links.filter(v=>v.viaCard).length,1);
    assert.equal(s.links.find(v=>v.viaCard).bank.issuer,'中国工商银行');
    assert.equal(s.pending.length,1);assert.equal(s.pending[0].bank.issuer,'中国建设银行');
  }
});
test('同一行的两组本人尾号、外币表头及多组金额列提示改用单卡人民币明细',()=>{
  assert.throws(()=>parse([...row(729,'卡号：****0809','卡号：****0810'),...header,...line]),/尾号/);
  assert.throws(()=>parse([...row(729,'外币交易明细（美元）'),...header,...line]),/外币/);
  assert.throws(()=>parse([...row(710,'交易日','交易摘要','交易金额','交易金额'),...row(680,'2026-11-03','消费','35.20','95.00')]),/金额列/);
});
test('表格和 PDF 中的普通“个人网上银行”字样不作为发卡行',()=>{
  const pdf=parse([...row(739,'个人网上银行交易明细'),...header,...line]);
  assert.equal(pdf.rows[0].issuer,'');
  assert.equal(prepareFile(pdf,book.cards).groups[0].required,true);
  const csv=parseTable([['手机银行明细'],['交易日期','金额','交易摘要'],['2026-11-03','-36.20','消费']],{source:'bank'});
  assert.equal(csv.rows[0].issuer,'');
});
