import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyLedger,validate,stageImports,withoutBatch,addManual} from '../ui/ledger.js';
import {saveCard,bindBatch,cardKey} from '../ui/accounts.js';
import {importFile} from '../ui/import.js';
import {buildPreview} from '../ui/bank-import.js';
import {reconcile,summarize} from '../ui/match.js';
import {coverageHistory,correctPeriod,confirmQuiet,removeExtraPeriod,filePeriod} from '../ui/coverage.js';
import {periodDays,statementPeriod,userPeriod,mergePeriods,holes,sharedDays} from '../ui/period.js';
import {parseTable} from '../ui/parse.js';
import {parsePdfPages} from '../ui/bankpdf.js';
import {pictureFile,blankPictureRow} from '../ui/screen.js';

const start=Date.parse('2026-12-01T00:00:00Z');
const day=i=>new Date(start+86400000*(i-1)).toISOString().slice(0,10);
const card={bank:'招商银行',type:'debit',tail:'8973',nick:'演示卡'};
const price=i=>(510+i);
const cost=i=>(price(i)/100).toFixed(2);
const balance=i=>((1000000-i*510-i*(i+1)/2)/100).toFixed(2);
const src={
 wx:['交易时间,收/支,金额(元),交易对方,支付方式,交易单号,交易类型,当前状态',i=>day(i)+' 12:15:09,支出,'+cost(i)+',测试花店,招商银行储蓄卡(8973),wx-sim-'+i+',商户消费,支付成功'],
 ali:['交易时间,收/支,金额,交易对方,收/付款方式,交易订单号,交易分类,交易状态',i=>day(i)+' 12:15:09,支出,'+cost(i)+',测试书店,支付宝余额,ali-sim-'+i+',日用购物,交易成功'],
 bank:['交易日期,交易金额,交易摘要,交易对方,发卡行,卡号后四位,卡种,账户余额',i=>day(i)+',-'+cost(i)+',快捷支付,财付通-微信支付-测试花店,招商银行,8973,储蓄卡,'+balance(i)]
};
const fresh=()=>saveCard(emptyLedger(),card);
async function imported(s,lo,hi,tag=1){
 const [h,make]=src[s];const rows=Array.from({length:hi-lo+1},(_,i)=>make(lo+i));
 if(tag%2===0)rows.reverse();
 const names={wx:'微信支付账单',ali:'支付宝账单',bank:'银行交易明细'};
 return importFile(new File(['\ufeff'+[h,...rows].join('\r\n')],names[s]+'-模拟-'+tag+'.csv'));
}

const range=(lo,hi)=>({from:day(lo),to:day(hi)});
const header=(lo,hi)=>({...range(lo,hi),basis:'header'});
const old=(ledger,key='wx',now='2028-01-01')=>coverageHistory(ledger,now).byKey.get(key);
const saved=p=>validate(JSON.parse(JSON.stringify(p.ledger)));
const bookOf=async(ledger,...files)=>saved(buildPreview(ledger,await Promise.all(files)));
const stamp=(lo,hi)=>'起始时间：['+day(lo)+' 00:00:00] 终止时间：['+day(hi)+' 23:59:59]';
const printed=async(s,lo,hi,from=lo,to=hi)=>({...await imported(s,lo,hi),period:header(from,to)});

test('按来源比较截止日与起始日，包含重叠的首尾日期，补导不影响其他来源和总额',async()=>{
  const files=Object.keys(src);
  const ledger=await bookOf(fresh(),...files.map(s=>printed(s,1,25)));
  const key=cardKey(ledger.cards[0]),snapshot=JSON.stringify(ledger);
  const p=buildPreview(ledger,await Promise.all([
    imported('wx',20,35,2),imported('ali',26,35),imported('bank',30,35)
  ]));
  assert.equal(JSON.stringify(ledger),snapshot);
  assert.deepEqual(p.continuity.comparisons.map(x=>[x.key,x.previous,x.first,x.overlap,x.days,x.duplicate]),[
    ['wx',day(25),day(20),6,0,6],['ali',day(25),day(26),0,0,0],[key,day(25),day(30),0,4,0]
  ]);
  assert.deepEqual(old(saved(p),key).gaps,[range(26,29)]);
  const fill=buildPreview(saved(p),[await imported('bank',25,30)]);
  assert.equal(fill.continuity.comparisons[0].closed,4);
  assert.equal(fill.continuity.comparisons[0].overlap,2);
  assert.equal(old(saved(fill),key).days,0);
  assert.equal(old(saved(fill)).last,day(35));
  const whole=await bookOf(fresh(),...files.map(s=>imported(s,1,35)));
  const totals=l=>{const b=reconcile(l);return [b.raw.length,b.entries.length,b.links.length,summarize(b,'').net];};
  assert.deepEqual(totals(saved(fill)),totals(whole));
  assert.equal(totals(whole)[0],105);
});

test('日期重叠不等于流水重复，保留同日同额的不同订单及同一张卡上的同额交易',async()=>{
  const ledger=await bookOf(fresh(),printed('ali',1,1,1,20));
  const file=await imported('ali',1,2);
  const other=(await imported('ali',1,1)).rows[0];
  other.trade='simulated-different-order';file.rows.push(other);
  const p=buildPreview(ledger,[file]);
  assert.equal(p.continuity.comparisons[0].overlap,2);
  assert.equal(p.continuity.comparisons[0].duplicate,1);
  assert.equal(p.batches[0].rows.length,2);
  const twice=await imported('bank',1,1);
  twice.rows.push((await imported('bank',1,1)).rows[0]);
  const first=await bookOf(fresh(),twice);
  const second=buildPreview(first,[structuredClone(twice)]);
  assert.equal(first.batches[0].rows.length,2);assert.equal(second.batches.length,0);
  assert.equal(second.continuity.comparisons[0].duplicate,2);
});

test('逆序补导、同时选择多个文件和交错范围按并集计天，不能把中间空档抹掉',async()=>{
  const later=await bookOf(fresh(),printed('ali',32,35));
  const p=buildPreview(later,await Promise.all([imported('ali',20,25),imported('ali',24,27),imported('ali',29,29)]));
  const a=p.continuity.comparisons[0];
  assert.equal(a.previous,day(35));assert.equal(a.first,day(20));
  assert.equal(a.internal,true);assert.equal(a.duplicate,2);
  assert.deepEqual(a.gaps,[range(28,28),range(30,31)]);
  assert.equal(a.days,3);
  const corrected=await bookOf(saved(p),printed('ali',28,34));
  assert.deepEqual(old(corrected,'ali').union,[range(20,35)]);
  assert.equal(old(corrected,'ali').next,day(36));
});

test('旧账本只按各批次真实首末交易日估算，微信付款卡不冒充银行卡对账单',async()=>{
  const ledger=stageImports(fresh(),[await imported('wx',20,25,2),await imported('wx',30,34)]).ledger;
  const before=JSON.stringify(ledger);
  const a=old(ledger);
  assert.equal(a.estimated,true);assert.equal(a.next,day(34));assert.deepEqual(a.gaps,[range(26,29)]);
  assert.equal(old(ledger,cardKey(ledger.cards[0])).last,'');
  assert.equal(JSON.stringify(ledger),before);
  const revised=validate(correctPeriod(ledger,a.parts[0].anchor,day(26),day(35)));
  assert.equal(old(revised).next,day(36));assert.equal(old(revised).days,0);
  assert.deepEqual(revised.batches,ledger.batches);
  assert.throws(()=>correctPeriod(ledger,a.parts[0].anchor,day(31),day(34)),/全部交易/);
  assert.throws(()=>userPeriod('2026-02-29',day(30),range(25,30)),/有效/);
});

test('导出时间和正文不是起止日，识别常用账单首部，拒绝冲突、截断、无效日期或筛选条件',async()=>{
  const rows=[{day:day(22)}];
  for(const line of [stamp(2,25),'账单周期：20261202—20261225','交易时间范围: 2026.12.02 至 2026.12.25',
    '查询起止日 2026年12月2日 - 2026年12月25日','开始日期 2026/12/2 00:00:00 结束日期 2026/12/25 23:59:59']){
    assert.deepEqual(statementPeriod([line,'导出时间: 2027-03-01'],rows),header(2,25),line);
  }
  for(const lines of [[stamp(1,20)],[stamp(1,25),stamp(2,25)],['申请时间 2026-12-01 导出时间 2026-12-25'],
    [stamp(1,25),'交易类型：仅支出'],['账单周期:2026-11-31至2026-12-30'],[stamp(1,25).replace('23:59:59','25:99:99')]]){
    assert.equal(statementPeriod(lines,rows),null);
  }
  const preamble=await importFile(new File(['\ufeff'+stamp(1,25)+'\n'+src.wx[0]+'\n'+src.wx[1](22)],'微信账单.csv'));
  assert.deepEqual(filePeriod(preamble),header(1,25));
  const ali=parseTable([['起始时间：',day(2)],['截止时间：',day(25)],src.ali[0].split(','),src.ali[1](22).split(',')],{source:'ali'});
  assert.deepEqual(ali.period,header(2,25));
  const mislead=parseTable([src.ali[0].split(','),src.ali[1](22).replace('测试书店',stamp(1,25)).split(',')],{source:'ali'});
  assert.equal(mislead.period,undefined);
});

test('文字版 PDF 只读取交易表之前的明确起止日，忽略申请时间和文件名',()=>{
  const row=(y,...fields)=>fields.map((str,i)=>({str,width:64,height:10,transform:[1,0,0,1,20+i*110,y]}));
  const lines=[...row(745,'招商银行交易流水'),...row(722,'一卡通号 ****8973'),
    ...row(700,'交易日期范围：2026-12-01 至 2026-12-25'),...row(680,'记账日期','币种','交易金额','余额','交易摘要','对手信息'),
    ...row(650,day(20),'CNY','-20.00','129.00','快捷支付','测试商户')];
  const doc=parsePdfPages([lines],{name:'交易流水(申请时间2027年1月30日).pdf'});
  assert.deepEqual(doc.period,header(1,25));
  const ledger=buildPreview(fresh(),[doc]);
  assert.equal(ledger.continuity.comparisons[0].first,day(1));
});

test('不满一天和当日截止建议重导截止日，完整历史账单从次日开始，闰日和年末无时区偏移',async()=>{
  const p=await imported('wx',22,22);
  p.period=statementPeriod([stamp(2,25).replace('23:59:59','10:00:00')],p.rows);
  const partial=await bookOf(fresh(),p);
  assert.equal(old(partial).next,day(25));
  const full=await bookOf(partial,printed('wx',22,22,2,25));
  assert.equal(old(full).next,day(26));assert.equal(old(full,'wx',day(25)).next,day(25));
  assert.equal(periodDays({from:'2024-02-28',to:'2024-03-01'}),3);
  assert.deepEqual(holes(mergePeriods([{from:'2024-03-01',to:'2024-03-04'},{from:'2024-02-26',to:'2024-02-28'}])),[{from:'2024-02-29',to:'2024-02-29'}]);
  assert.deepEqual(mergePeriods([range(32,35),range(26,31)]),[range(26,35)]);
  assert.equal(sharedDays([range(1,10),range(12,15)],[range(5,14)]),9);
});

test('同一尾号的两家银行及同一文件中的多张卡独立计算，未分卡的历史账单绑定后才出现',async()=>{
  const two=saveCard(fresh(),{bank:'中国工商银行',tail:'8973',type:'credit',nick:'演示信用卡'});
  const [first,second]=two.cards.map(cardKey);
  const file=await imported('bank',2,4),credit=await imported('bank',12,15);
  for(const r of credit.rows){r.issuer=two.cards[1].bank;r.cardType='credit';}
  const l=await bookOf(two,{...file,rows:[...file.rows,...credit.rows]});
  assert.equal(old(l,first).last,day(4));assert.equal(old(l,second).last,day(15));
  const blank=await imported('bank',11,13);
  const rows=blank.rows.map(r=>({...r,source:'cmb',issuer:'',cardTail:'',cardId:'',method:''}));
  const unbound=stageImports(l,[{...blank,rows,source:'cmb'}]).ledger;
  assert.equal(coverageHistory(unbound).unassigned,1);
  assert.equal(old(unbound,first).last,day(4));
  const bound=validate(bindBatch(unbound,unbound.batches.at(-1).id,two.cards[0].id));
  assert.deepEqual(old(bound,first).gaps,[range(5,10)]);
  assert.equal(old(bound,second).days,0);
});

test('全重复的文件只在提供更可靠或更宽范围时允许单独保存，重复提交幂等，可撤销',async()=>{
  const ledger=await bookOf(fresh(),imported('wx',5,8));
  const twice=buildPreview(ledger,[await imported('wx',5,8,2)]);
  assert.equal(twice.batches.length,0);assert.equal(twice.continuity.supplemental,0);
  const wider=buildPreview(ledger,[await printed('wx',5,8,1,10)]);
  const next=saved(wider);
  assert.equal(wider.continuity.supplemental,1);
  assert.equal(old(next).next,day(11));assert.equal(old(next).estimated,false);
  assert.deepEqual(next.batches,ledger.batches);
  const again=buildPreview(next,[await printed('wx',5,8,1,10)]);
  assert.equal(again.continuity.supplemental,0);
  assert.deepEqual(removeExtraPeriod(next,next.statementRanges.at(-1).id),ledger);
  const cleared=validate(withoutBatch(next,ledger.batches[0].id));
  assert.equal(old(cleared).last,'');assert.deepEqual(cleared.statementRanges,[]);
});

test('撤销重叠导入后，依赖已删批次的日期恢复为剩余交易的实际范围',async()=>{
  const first=await bookOf(fresh(),printed('wx',1,25));
  const second=await bookOf(first,printed('wx',20,35));
  assert.equal(old(second).parts[0].from,day(20));
  assert.equal(second.batches[1].rows[0].day,day(26));
  const anchor=old(second).parts[0].anchor;
  assert.throws(()=>correctPeriod(second,anchor,day(26),day(35)),/全部交易/);
  const adjusted=validate(correctPeriod(second,anchor,day(19),day(37)));
  const back=validate(withoutBatch(adjusted,first.batches[0].id));
  assert.equal(old(back).parts[0].from,day(26));
  assert.equal(old(back).parts[0].basis,'estimate');
});

test('空档确认只影响一个来源，撤回、移除相邻批次、以后导入新交易均可恢复核对',async()=>{
  const l=await bookOf(fresh(),printed('wx',1,25),printed('wx',30,35),printed('ali',1,25),printed('ali',30,35));
  const quiet=validate(confirmQuiet(l,'wx',day(26),day(29)));
  assert.equal(old(quiet).days,0);assert.equal(old(quiet,'ali').days,4);
  assert.deepEqual(quiet.batches,l.batches);
  assert.throws(()=>confirmQuiet(quiet,'wx',day(26),day(29)),/重新核对/);
  assert.deepEqual(removeExtraPeriod(quiet,quiet.statementRanges.at(-1).id),l);
  for(const i of [0,1]){
    const reduced=validate(withoutBatch(quiet,l.batches[i].id));
    assert.equal(reduced.statementRanges.some(p=>p.basis==='quiet'),false);
  }
  const actual=await bookOf(quiet,printed('wx',27,27));
  assert.equal(old(actual).days,3);
  assert.deepEqual(old(actual).gaps,[range(26,26),range(28,29)]);
});

test('手工录入、微信画面不形成账单覆盖，也不挪动其他来源的日期',async()=>{
  const l=addManual(fresh(),{day:day(28),time:'12:00:00',cents:1200,peer:'咖啡',kind:'expense',category:'餐饮美食',note:''});
  const capture=pictureFile([{...blankPictureRow(),day:day(27),time:'12:08:00',cost:'68.50',peer:'面馆',kind:'expense',method:'零钱'}]);
  const p=buildPreview(l,[capture]);
  assert.deepEqual(p.continuity.comparisons,[]);
  assert.equal(old(saved(p)).last,'');
  assert.equal(coverageHistory(saved(p)).list.some(a=>a.parts.length>0),false);
});

test('备份往返不损失范围，拒绝异常日期、孤立引用、重复标记和额外未识别属性',async()=>{
  const ledger=await bookOf(fresh(),printed('wx',25,25));
  const r=ledger.statementRanges[0];
  for(const patch of [{from:'2026-02-29'},{to:day(12)},{anchor:'no-such-record'},{basis:'other'},{extra:true},{refs:['bad']},{unused:{}}]){
    assert.throws(()=>validate({...ledger,statementRanges:[{...r,...patch}]}),/账单日期/);
  }
  assert.throws(()=>validate({...ledger,statementRanges:[r,r]}),/账单日期/);
});
