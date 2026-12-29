import {test} from 'node:test';
import assert from 'node:assert/strict';
import {saveCard,changeCard,bindBatch,readTail,readBank,resolveCard,cardKey} from '../ui/accounts.js';
import {readText,parseTable} from '../ui/parse.js';
import {prepareFile,buildPreview,rebuildPreview} from '../ui/bank-import.js';
import {emptyLedger,addManual,setEdit,validate,decide,stageImports} from '../ui/ledger.js';
import {reconcile,summarize,timeline} from '../ui/match.js';
import {assignReturn} from '../ui/reimburse.js';
import {combineOrders} from '../ui/combined.js';
import {filtered,cleanFilter,rowsPanel} from '../ui/lists.js';
import {accountRank,focusFund} from '../ui/accounts-view.js';
import {toCsv} from '../ui/storage.js';
import {periodStart,within} from '../ui/values.js';

const debit={bank:'招商银行',nick:'工资卡',tail:'0042',type:'debit'};
const credit={bank:'建设银行',nick:'日常消费',tail:'9912',type:'credit'};
const sameTail={bank:'工商银行',nick:'交通卡',tail:'0042',type:'credit'};
const add=(...cs)=>cs.reduce((l,c)=>saveCard(l,c),emptyLedger());
const file=(text,name='账单.csv',source='')=>({name,...parseTable(readText(text),{name,source})});
const cardHead='交易日期,交易金额,交易摘要,交易对方,发卡行,卡号后四位,卡种';
const bank=(...lines)=>file([cardHead,...lines].join('\n'));
const wx=(...lines)=>file(['交易时间,收/支,金额(元),交易对方,支付方式,交易单号,交易类型',...lines].join('\n'),'微信.csv');
const ali=(...lines)=>file(['交易时间,收/支,金额,交易对方,收/付款方式,交易订单号,交易分类',...lines].join('\n'),'支付宝.csv');
const importAll=(l,...files)=>{
  const p=buildPreview(l,files);
  assert.equal(p.unresolved,0);
  return validate(p.ledger);
};
const model=(ledger,month='2026-12',span=1,filter={})=>{
  const book=reconcile(ledger);
  return {ledger,book,month,span,rank:'net',page:'list',filter:{...cleanFilter(),...filter},totals:summarize(book,month,span),all:summarize(book,'')};
};

test('registered cards and aliases survive serialization, old books need no migration',()=>{
  const original=emptyLedger();delete original.cards;
  assert.equal(validate(original),original);
  const book=saveCard(saveCard(original,debit),credit);
  assert.equal(book.cards[1].bank,'中国建设银行');
  assert.equal(book.cards[0].tail,'0042');
  assert.deepEqual(validate(JSON.parse(JSON.stringify(book))),book);
  assert.throws(()=>saveCard(book,{...credit,bank:'建行',nick:'另一个名字'}),/已.*存在/);
  for(const value of [{tail:'124'},{tail:'6222020012345678'},{nick:'6222020012345678'},{bank:''},{type:'other'}])
    assert.throws(()=>saveCard(book,{...debit,...value}));
  assert.equal(changeCard(book,book.cards[0].id,'remove').cards.length,1);
  assert.equal(original.cards,undefined);
});
test('tail parsing respects masked numbers and ignores unrelated references or card prefixes',()=>{
  for(const s of ['招商银行储蓄卡（0042）','建行信用卡尾号0042','银行卡(0042)','卡号：6222 **** **** 0042','卡号末四位：0042'])
    assert.equal(readTail(s),'0042',s);
  for(const s of ['0042','622201******0042','6222020012340042','="0042"','**** 0042'])assert.equal(readTail(s,true),'0042',s);
  for(const s of ['交易编号202611020042','订单(0042)','2026','6222********','6222************','6.22201234E+16'])assert.equal(readTail(s),'',s);
  assert.equal(readBank('中国建设银行股份有限公司信用卡(9912)'),'中国建设银行');
  const {cards}=add(debit,credit);
  assert.equal(resolveCard({source:'wx',method:'零钱',peer:'建行信用卡(9912)',memo:'卡号后四位0042'},cards),null);
  assert.equal(resolveCard({source:'ali',method:'建行贷记卡(9912)'},cards).id,cards[1].id);
  assert.equal(resolveCard({source:'wx',method:'工行信用卡(9912)'},cards).id,undefined);
});
test('generic multi-card CSV groups the owner columns, never the payee account, and masks full PANs',()=>{
  const l=add(debit,credit);
  const f=file('交易日期,借方发生额,贷方发生额,对方户名,对方账号,卡号,开户行\n2026-12-06,106,,咖啡馆,9912,6222020012340042,招行\n2026-12-07,,19.95,商店退货,0042,6222****9912,建行');
  const p=buildPreview(l,[f]);
  const groups=p.results[0].file.groups;
  assert.equal(p.unresolved,0);
  assert.deepEqual(groups.map(g=>[g.auto,g.card.id,g.signed,g.payments,g.refunds]),[[true,l.cards[0].id,false,10600,0],[true,l.cards[1].id,false,0,1995]]);
  assert.ok(!JSON.stringify(validate(p.ledger)).includes('6222020012340042'));
  const p2=buildPreview(p.ledger,[f]);
  assert.equal(p2.batches.length,0);assert.equal(p2.results[0].duplicateRows.length,2);
});
test('name, preamble and delimited text identify the account, preserving a leading zero',()=>{
  const l=add(debit,credit);
  for(const [header,name] of [['招商银行一卡通\n卡号：6222 **** **** 0042\n','明细.txt'],['','招商银行_尾号0042.txt']]){
    const f=file(header+'交易日期\t交易摘要\t交易金额\n2026/12/22\t便利店\t-12.05',name,'bank');
    const g=prepareFile(f,l.cards).groups[0];
    assert.equal(g.card?.id,l.cards[0].id);
    assert.equal(g.payments,1205);
  }
});
test('same tail on multiple cards requires evidence or manual selection and never forces a conflicting preset',()=>{
  const l=add(debit,sameTail);
  const f=bank('2026-12-05,-85,购物,商店,,0042,');
  const p=buildPreview(l,[f]);
  assert.equal(p.unresolved,1);assert.equal(p.openGroups,1);
  const key=f.rows[0].id;
  const chosen=rebuildPreview(l,p,{bindings:{[key]:{id:l.cards[0].id}}});
  assert.equal(chosen.unresolved,0);
  assert.equal(chosen.batches[0].rows[0].cardId,l.cards[0].id);
  assert.equal(f.rows[0].cardId,undefined);
  const other=bank('2026-12-05,20,购物,商店,工行,0042,信用卡');
  const conflict=prepareFile({...other,presetCard:l.cards[0].id},l.cards).groups[0];
  assert.ok(conflict.mismatch&&conflict.required&&!conflict.card);
  assert.equal(prepareFile(other,l.cards).groups[0].card.id,l.cards[1].id);
  assert.equal(buildPreview(l,[bank('2026-12-05,-5,消费,商店,,,')]).unresolved,1);
});
test('sign rules recalculate from the source without reversing explicit directions or losing an account',()=>{
  const l=add(credit);
  const f=file('入账日期,入账金额,交易描述,卡号末四位,收支标识\n2026-12-11,-120,商户消费,9912,\n2026-12-13,25,消费冲正,9912,\n2026-12-14,2,手续费,9912,支出');
  const p=buildPreview(l,[f]);
  const g=p.results[0].file.groups[0];
  assert.ok(g.auto&&g.positive&&g.signed);
  assert.match(g.confirmSign,/正负号/);
  const next=rebuildPreview(l,p,{bindings:{[g.key]:{positive:false}}});
  assert.equal(next.unresolved,0);
  assert.deepEqual(next.batches[0].rows.map(r=>r.flow),['out','in','out']);
  assert.equal(next.results[0].file.groups[0].payments,12200);
  assert.equal(next.results[0].file.groups[0].refunds,2500);
  assert.equal(model(next.ledger).totals.net,9700);
  assert.equal(p.batches[0].rows[0].flow,'in');
  assert.equal(l.cards[0].positiveExpense,undefined);
  const again=buildPreview(validate(next.ledger),[f]);
  assert.ok(again.results[0].file.groups[0].remembered);
  assert.equal(again.results[0].duplicateRows.length,3);
  assert.equal(again.batches.length,0);
});
test('credit purchases count once, both sides of repayment and cash sweeps stay internal, fees stay expenses',()=>{
  const l=add(debit,credit);
  const ledger=importAll(l,bank(
    '2026-12-01,120,支付宝快捷支付,北岸商店,建设银行,9912,信用卡',
    '2026-12-02,-10,退货,北岸商店,建设银行,9912,信用卡',
    '2026-12-03,-110,自动还款入账,还款,建设银行,9912,信用卡',
    '2026-12-03,-110,信用卡自动还款,信用卡,招商银行,0042,借记卡',
    '2026-12-03,110,朝朝宝转出,投资,招商银行,0042,借记卡',
    '2026-12-03,-1.50,信用卡还款手续费,费用,招行,0042,储蓄卡',
    '2026-12-04,20,信用卡年费,年费,建行,9912,信用卡'),
    ali('2026-12-01 09:18:50,支出,120,北岸商店,建设银行信用卡(9912),test1,日用购物'));
  const {totals:t}=model(ledger);
  assert.equal(t.links.length,1);assert.equal(t.internal.length,3);
  assert.equal(t.income,0);assert.equal(t.refund,1000);assert.equal(t.net,13150);
  assert.equal(t.card.net,t.net);assert.equal(t.card.paid,14150);
  assert.equal(t.card.ranking[0].net,13000);
  assert.equal(t.card.ranking[1].net,150);
});
test('identical receipts on different cards are distinct; network charge only merges onto the right card',()=>{
  const l=add(debit,sameTail);
  const f=bank('2026-12-05,-85,微信支付,商店,招行,0042,借记卡','2026-12-05,85,微信支付,商店,工行,0042,贷记卡');
  const ledger=importAll(l,f,wx('2026-12-05 11:00:00,支出,85,商店,工商银行信用卡(0042),w1,商户消费'));
  const book=reconcile(ledger);assert.equal(book.links.length,1);
  assert.equal(book.links[0].bank.cardId,l.cards[1].id);
  assert.equal(book.entries.length,2);assert.equal(summarize(book,'').card.paid,17000);
  const pending=buildPreview(ledger,[f]);
  assert.equal(pending.results[0].duplicateRows.length,2);
  const w=book.links[0].wallet,b=ledger.batches[0].rows[0];
  assert.throws(()=>validate(decide(ledger,w.id,b.id,'join')),/不同银行卡/);
});
test('ambiguous wallet tail can be resolved in details without changing the original row',()=>{
  const l=add(debit,sameTail);
  const ledger=importAll(l,wx('2026-12-20,支出,35,茶馆,银行卡(0042),test,商户消费'));
  const m=model(ledger);const e=m.totals.entries[0];
  assert.match(e.attention,/尾号/);assert.equal(m.totals.card.paid,0);
  const picked=validate(setEdit(ledger,e.id,{checked:true,cardId:l.cards[0].id}));
  assert.equal(model(picked).totals.card.paid,3500);
  assert.equal(model(picked).totals.card.ranking[0].id,l.cards[0].id);
  assert.equal(ledger.batches[0].rows[0].cardId,undefined);
});
test('unassigned legacy CMB ledger can be linked to a registered debit without reimporting or mutating its rows',()=>{
  const old=emptyLedger();delete old.cards;
  const f=file('交易日期,交易摘要,交易金额,对手信息\n2026-12-01,银联消费,-56,书店','明细.csv','cmb');
  for(const key of ['issuer','cardType','cardTail','sign'])delete f.rows[0][key];
  const legacy=validate(stageImports(old,[f]).ledger);
  const original=JSON.stringify(legacy);
  const l=saveCard(saveCard(legacy,debit),credit);
  assert.throws(()=>bindBatch(l,l.batches[0].id,l.cards[1].id),/不符/);
  const next=validate(bindBatch(l,l.batches[0].id,l.cards[0].id));
  assert.equal(model(next).totals.card.ranking[0].id,l.cards[0].id);
  assert.equal(JSON.stringify(legacy),original);
  assert.throws(()=>changeCard(next,l.cards[0].id,'remove'),/停用/);
  const archived=validate(changeCard(next,l.cards[0].id,'toggle'));
  assert.equal(model(archived).totals.card.net,5600);
  assert.throws(()=>saveCard(next,{...debit,tail:'9845'},l.cards[0].id),/已有流水/);
  assert.equal(model(saveCard(next,{...debit,nick:'另取别名'},l.cards[0].id)).totals.card.ranking[0].nick,'另取别名');
});

test('personal share, later reimbursements and refunds drive the net rank; spend and detail totals agree',()=>{
  const l=add(debit,credit);
  let ledger=importAll(l,
    bank('2026-12-18,-160,银联消费,咖啡馆,招行,0042,借记卡',
         '2026-12-20,10,退款,咖啡馆,招行,0042,储蓄卡',
         '2026-12-22,120,商户消费,书店,建行,9912,信用卡'),
    wx('2027-01-02,收入,50,朋友,零钱,wx1,转账'));
  const [a,b]=ledger.cards.map(cardKey);
  const expense=ledger.batches[0].rows[0].id,receipt=ledger.batches[1].rows[0].id;
  ledger=validate(assignReturn(ledger,reconcile(ledger),expense,receipt,5000));
  const m=model(ledger,'2026-12',1,{source:'fund:'+a,cardPart:'net'});
  const t=m.totals.card,one=t.ranking.find(c=>c.key===a);
  assert.deepEqual([t.paid,t.recovered,t.refund,t.net],[28000,5000,1000,22000]);
  assert.deepEqual([one.paid,one.recovered,one.refund,one.net],[16000,5000,1000,10000]);
  assert.equal(model(ledger,'2027-01').totals.income,0);
  const net=accountRank(m),paid=accountRank({...m,rank:'paid'});
  assert.ok(net.indexOf(b)<net.indexOf(a)&&paid.indexOf(a)<paid.indexOf(b));
  assert.equal(filtered(m).length,2);assert.match(rowsPanel(m),/个人净支出 <b>¥100\.00/);
  assert.match(focusFund(m),/¥100\.00/);
  m.filter.kind='expense';m.filter.cardPart='';
  assert.equal(filtered(m).length,1);assert.match(rowsPanel(m),/付款原额 <b>¥160\.00/);
  assert.doesNotMatch(accountRank({...m,hide:true})+focusFund({...m,hide:true}),/¥[\s]*\d/);
  const csv=toCsv(filtered(m));
  assert.ok(csv.includes('0042')&&csv.includes('工资卡')&&csv.includes('储蓄卡')&&csv.includes('招商银行'));
});
test('combined payments keep each platform order but rank only the card-funded share',()=>{
  const original=importAll(add(credit),
    ali('2026-12-15 17:15:00,支出,30,书店,建设银行信用卡(9912)&余额,shop1,日用购物',
        '2026-12-15 17:15:00,支出,50,面馆,建设银行信用卡(9912),shop2,餐饮美食'),
    bank('2026-12-15,75,支付宝快捷支付,商场,建行,9912,信用卡'));
  const [x,y]=original.batches[0].rows;
  const b=original.batches[1].rows[0];
  const l=validate(combineOrders(original,reconcile(original),b.id,[{id:x.id,cents:2500},{id:y.id,cents:5000}]));
  const m=model(l,'2026-12',1,{source:'fund:'+cardKey(l.cards[0]),cardPart:'net'});
  assert.equal(m.totals.links.length,1);assert.equal(m.totals.net,8000);
  assert.equal(m.totals.card.debits,1);assert.equal(m.totals.card.net,7500);
  assert.equal(filtered(m).length,2);
  assert.match(rowsPanel(m),/个人净支出 <b>¥75\.00/);
  assert.match(rowsPanel(m),/−¥25\.00/);
});
test('manual payments, platform-only refunds and unassigned mixed funding stay independent',()=>{
  const book=add(debit,credit);
  const l=validate(addManual(book,{day:'2026-12-10',time:'',peer:'面包房',kind:'expense',cents:5530,note:'',category:'餐饮美食',cardId:book.cards[0].id}));
  const ledger=importAll(l,ali('2026-12-11,收入,80,旅行社,建行信用卡(9912),return1,退款',
    '2026-12-12,支出,50,超市,招行储蓄卡(0042)&余额宝,a2,日用购物'));
  const m=model(ledger);
  assert.equal(m.totals.card.manual.count,1);assert.equal(m.totals.card.paid,5530);
  assert.equal(m.totals.card.net,-2470);
  assert.deepEqual(m.totals.card.ranking.map(r=>r.net),[5530,-8000]);
  assert.match(accountRank(m),/−¥80\.00/);
  assert.doesNotMatch(accountRank({...m,rank:'paid'}),/9912/);
});
test('range end is inclusive, crosses years, ignores absent months and never counts a future refund',()=>{
  const l=add(debit);
  const rows=['2025-12-31','2026-01-01','2026-06-30','2026-07-01','2026-09-30','2026-10-01','2026-12-31','2027-01-01'];
  const ledger=importAll(l,bank(...rows.map(d=>d+',-10,支付,商户,招行,0042,借记卡')));
  assert.equal(periodStart('2027-01',3),'2026-11');
  assert.equal(periodStart('2027-01',6),'2026-08');
  assert.equal(periodStart('2027-01',12),'2026-02');
  assert.equal(within('2026-12-01','2027-01',3),true);
  assert.equal(within('2027-02-01','2027-01',3),false);
  for(const [n,expected] of [[1,1],[3,2],[6,4],[12,6]]){
    const m=model(ledger,'2026-12',n,{source:'fund:'+cardKey(l.cards[0]),cardPart:'net'});
    const t=m.totals;
    assert.equal(t.net,expected*1000);assert.equal(t.card.net,t.net);
    assert.equal(t.byCategory[0].cents,t.card.net);assert.equal(filtered(m).length,expected);
    const series=timeline(m.book,m.month,n);
    assert.equal(series.length,n);assert.equal(series.reduce((a,p)=>a+p.net,0),t.net);
  }
});
test('foreign currencies, invalid sign fields and contradictory assignments cannot silently alter the ledger',()=>{
  const f=file('消费日期,入账金额,入账币种,商户名称,卡号,借贷方向\n2026-12-16,10,USD,甲,9912,借方\n2026-12-16,10,人民币,乙,9912,无效\n2026-12-16,10,CNY,丙,9912,借方');
  assert.equal(f.issues.length,2);
  const l=importAll(add(debit,credit),f);
  const copy=structuredClone(l);
  copy.batches[0].rows[0].cardId=copy.cards[0].id;
  assert.throws(()=>validate(copy),/不符/);
  assert.equal(model(l).totals.card.paid,1000);
});

test('re-importing a legacy debit with a newly discovered tail asks once per batch and respects the decision',()=>{
  const text='交易日期,交易摘要,交易金额,对手信息\n2026-12-01,银联消费,-56,书店\n2026-12-02,扫码支付,-12,餐厅';
  const legacy=importAll(emptyLedger(),file(text,'个人流水.csv','cmb'));
  const l=saveCard(legacy,debit);
  const more=bank('2026-12-01,-56,银联消费,书店,招行,0042,储蓄卡','2026-12-02,-12,扫码支付,餐厅,招行,0042,储蓄卡','2026-12-10,-5,超市,水果店,招行,0042,储蓄卡');
  const p=buildPreview(l,[more]);
  assert.equal(p.unresolved,1);
  const [{key,rows}]=p.legacy;
  assert.equal(rows.length,2);
  const once=rebuildPreview(l,p,{decisions:{[key]:'skip'}});
  assert.equal(once.unresolved,0);assert.equal(once.batches[0].rows.length,1);
  assert.equal(model(once.ledger).totals.net,7300);
  const twice=rebuildPreview(l,p,{decisions:{[key]:'keep'}});
  assert.equal(twice.unresolved,0);assert.equal(twice.batches[0].rows.length,3);
  assert.equal(model(twice.ledger).totals.net,14100);
  const assigned=bindBatch(l,l.batches[0].id,l.cards[0].id);
  const after=buildPreview(assigned,[more]);
  assert.equal(after.unresolved,0);assert.equal(after.batches[0].rows.length,1);
});
test('two debit cards at CMB do not compete for an old debit without a card identifier',()=>{
  const legacy=importAll(emptyLedger(),file('记账日期,摘要,金额,对手信息\n2026-12-08,快捷支付,-25,文具店','原始流水.csv','cmb'));
  const l=saveCard(saveCard(legacy,debit),{...debit,nick:'备用卡',tail:'7789'});
  const ledger=importAll(l,wx('2026-12-08,支出,25,文具店,招商银行储蓄卡(0042),w1,商户消费'));
  const before=model(ledger);
  assert.equal(before.totals.pending.length,1);assert.equal(before.totals.links.length,0);
  assert.equal(before.totals.card.paid,2500);
  const matching=model(bindBatch(ledger,ledger.batches[0].id,l.cards[0].id));
  assert.equal(matching.totals.links.length,1);assert.equal(matching.totals.net,2500);
  const other=model(bindBatch(ledger,ledger.batches[0].id,l.cards[1].id));
  assert.equal(other.totals.links.length,0);assert.equal(other.totals.card.paid,5000);
});
test('a saved generic sign preference cannot invert the native CMB debit rules',()=>{
  const l=add(debit);
  l.cards[0].positiveExpense=true;
  const f=file('交易日期,交易金额,交易摘要,卡号\n2026-12-01,-58,借记卡消费,0042','一卡通.csv','cmb');
  const p=buildPreview(l,[f]);
  assert.equal(p.unresolved,0);
  assert.equal(p.batches[0].rows[0].flow,'out');
  assert.equal(p.ledger.cards[0].positiveExpense,true);
  assert.equal(model(p.ledger).totals.card.paid,5800);
});
test('explicit fees are charged even when repayment is mentioned, unknown credit inflows require review',()=>{
  const l=add(credit,debit);
  const ledger=importAll(l,bank(
    '2026-12-01,2,信用卡自动还款利息,费用,建行,9912,信用卡',
    '2026-12-02,-1,快捷支付,信用卡还款手续费,招行,0042,借记卡',
    '2026-12-03,-205,还款入账,自动扣缴,建行,9912,信用卡',
    '2026-12-04,-53,入账,商户,建行,9912,信用卡',
    '2026-12-05,-5,消费返现,奖励,建行,9912,信用卡'));
  const {totals:t}=model(ledger);
  assert.equal(t.net,300);assert.equal(t.income,500);assert.equal(t.internal.length,1);
  assert.equal(t.flags.length,1);assert.equal(t.flags[0].kind,'ignore');
  const adjusted=model(validate(setEdit(ledger,t.flags[0].id,{checked:true,kind:'refund',category:'退款'})));
  assert.equal(adjusted.totals.card.net,-5000);
});
test('short numeric cells are padded only for explicit tail columns, never regular accounts or merchant IDs',()=>{
  const l=add(debit);
  for(const key of ['尾号','卡号后四位','卡号末4位','银行卡尾号']){
    const p=prepareFile(file('交易日期,摘要,交易金额,'+key+'\n2026-12-07,消费,-80,42'),l.cards);
    assert.equal(p.groups[0].card.id,l.cards[0].id);
  }
  const p=prepareFile(file('交易日期,摘要,交易金额,本方账号,对方账号\n2026-12-07,消费,-80,42,0042'),l.cards);
  assert.ok(p.groups[0].required);
  assert.equal(p.groups[0].card,undefined);
});
test('a registered card can be chosen on a screenshot; an arbitrary or retired method cannot be submitted',async()=>{
  const {pictureFile,pictureMethods}=await import('../ui/screen.js');
  const l=add(debit,credit);
  const method=Object.keys(pictureMethods(l.cards)).find(k=>k.includes('9912'));
  const row={day:'2026-12-10',time:'08:22:15',kind:'expense',cost:'12.80',peer:'食堂',method};
  const ledger=importAll(l,pictureFile([row],l.cards));
  assert.equal(model(ledger).totals.card.ranking[0].id,l.cards[1].id);
  assert.throws(()=>pictureFile([row],[]));
  assert.throws(()=>pictureFile([row],changeCard(l,l.cards[1].id,'toggle').cards));
});
test('refund or return directions are preserved even without a merchant description',()=>{
  const ledger=importAll(add(credit),file('交易日期,交易金额,借贷方向,卡号后四位\n2026-12-06,55,退款,9912'));
  assert.equal(model(ledger).totals.card.net,-5500);
});

test('a counterparty account alone never identifies the owner or a wallet export',()=>{
  const book=add(debit,credit);
  const s='对方户名,交易日期,交易金额,对方账号,交易摘要,交易单号,交易后余额\n示例,2026-12-01,-65.11,6222****9912,转账,AB111,500';
  for(const f of [file(s),file('对方账号：建设银行信用卡(9912)\n'+s,'流水.csv','bank')]){
    assert.equal(f.source,'bank');
    assert.equal(f.rows[0].issuer,'');
    assert.equal(f.rows[0].cardTail,'');
    assert.equal(f.rows[0].cardType,'');
    assert.equal(prepareFile(f,book.cards).groups[0].required,true);
    assert.equal(prepareFile({...f,presetCard:book.cards[0].id},book.cards).groups[0].card.id,book.cards[0].id);
  }
  assert.equal(file('交易时间,收/支,金额,对方账号,交易对方,商品说明\n2026-12-02,支出,12,0042,示例,测试').source,'ali');
  assert.throws(()=>file('交易日期,交易金额,交易摘要,银行,本方卡号\n2026-12-02,12,测试,工商银行,建设银行信用卡(9912)'),/冲突/);
  assert.throws(()=>file('交易日期,交易金额,交易摘要,卡种,本方卡号\n2026-12-02,12,测试,储蓄卡,建设银行信用卡(9912)'),/冲突/);
});
test('portable backups restore a cards-only book and card assignments with their totals',async()=>{
  const {encryptCopy,decryptCopy}=await import('../ui/storage.js');
  const ledger=add(debit,credit);
  const posted=importAll(ledger,bank('2026-12-01,96,消费,示例,建行,9912,信用卡'));
  const phrase='account-test-2026';
  for(const l of [ledger,posted]){
    const saved=await encryptCopy(l,phrase);
    const restored=await decryptCopy(saved,phrase);
    assert.deepEqual(restored,JSON.parse(JSON.stringify(l)));
    assert.deepEqual(model(restored).totals.net,model(l).totals.net);
  }
});
