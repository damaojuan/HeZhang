// All fixtures are fictitious. Run with Node 22+ from the project folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import {amount,dateTime,parseTime,precise,mask} from '../ui/values.js';
import {parseTable,readText,splitRows,decodeText,checkBalances} from '../ui/parse.js';
import {parsePdfPages} from '../ui/bankpdf.js';
import {openZip} from '../ui/archives.js';
import {ZipWriter,Uint8ArrayReader,Uint8ArrayWriter} from '../ui/vendor/zip.js';
const csv=(text,name='')=>parseTable(readText(text),{name});
const day='2026-11-12';

test('金额按分解析，禁止把多余小数四舍五入或把格式错误读成零',()=>{
  for(const [str,n] of [['-￥12,345.67',-1234567],['(200.00)',-20000],['0.010',1],['＋1.2',120],['1,23',null],['123.456',null],['¥',null],['200元',20000],['3e8',null],['',null],['－0.10',-10],['0',0]]) assert.equal(amount(str),n,str);
  assert.equal(precise(-9),'-0.09');
  assert.equal(precise(amount('0.1')+amount('0.2')),'0.30');
});
test('日历与 Excel 序列值不作时区换算',()=>{
  assert.deepEqual(dateTime('2024年2月29日 1:12:55'),{day:'2024-02-29',time:'01:12:55'});
  assert.equal(dateTime('2026-02-29'),null);
  assert.equal(dateTime('2026-05-01 25:00:01'),null);
  assert.equal(dateTime('20261112').day,day);
  assert.equal(dateTime('2026/11/12','151112').time,'15:11:12');
  assert.deepEqual(dateTime(45292.5),{day:'2024-01-01',time:'12:00:00'});
  assert.equal(parseTime('0.25'),'06:00:00');
  assert.equal(parseTime('25:10'),'');
});
test('CSV 保留引号、逗号、换行，剔除首尾空格',()=>{
  assert.deepEqual(splitRows(' 1,"饭,面","句""号"\r\n2,"上\n下",\n'),[['1','饭,面','句"号'],['2','上\n下','']]);
  assert.throws(()=>splitRows('a,"unterminated'));
  assert.equal(decodeText(Uint8Array.from([0xd6,0xd0,0xce,0xc4])),'中文');
  assert.equal(decodeText(Uint8Array.from([255,254,45,78])),'中');
});
test('微信对账表跳过前言，保留长订单号和卡尾号',()=>{
  const table='微信支付账单明细\r\n昵称：[模拟]\r\n\r\n交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态,交易单号,商户单号,备注\r\n2026-11-12 08:03:22,商户消费,书店,"图书,教材",支出,"¥1,012.22",招商银行储蓄卡(8888),支付成功,001234567890123456789012345678\t,ABC,/\r\n';
  const data=csv(table),[row]=data.rows;
  assert.equal(data.source,'wx');assert.equal(row.trade,'001234567890123456789012345678');
  assert.equal(row.desc,'图书,教材');assert.equal(row.cents,101222);
  assert.equal(row.method,'招商银行储蓄卡(8888)');assert.equal(row.memo,'');assert.equal(row.flow,'out');
});
test('支付宝新版表头、不计收支、交易对方账号不入账',()=>{
  const result=csv('支付宝交易明细\n交易时间,交易分类,交易对方,对方账号,商品说明,收/支,金额,收/付款方式,交易状态,交易订单号,商家订单号,备注,\n2026-11-12 12:00:00,退款,书店,不应保留的对方账号,退书,不计收支,35.00,余额,退款成功,A1,Z2,/,');
  assert.equal(result.source,'ali');assert.equal(result.rows[0].flow,'neutral');
  assert.ok(!JSON.stringify(result).includes('不应保留的'));
});
test('旧版支付宝付款时间与交易创建时间，优先付款日期',()=>{
  const result=csv('交易号,商家订单号,交易创建时间,付款时间,最近修改时间,类型,交易对方,商品名称,金额（元）,收/支,交易状态,服务费（元）,成功退款（元）,备注,资金状态\n1,A1,2026-10-31 23:59:59,2026-11-01 00:00:12,2026-11-02,购物,测试商家,书,10.20,支出,交易成功,0,0,,资金转出');
  assert.equal(result.rows[0].day,'2026-11-01');
});
test('招行收支分栏和制表符，拒绝同一行双向或外币',()=>{
  const result=csv('交易日期\t交易时间\t币种\t支出金额\t收入金额\t交易摘要\t对方户名\n20261112\t121212\t人民币\t1,700.00\t0.00\t租房\t公寓\n2026-11-13\t08:16\tCNY\t\t23.00\t利息\t银行\n2026-11-14\t\tUSD\t1.23\t\t支付\t外币\n2026-11-14\t\tCNY\t2\t9\t冲正\t测试');
  assert.deepEqual(result.rows.map(r=>[r.flow,r.cents,r.time]),[['out',170000,'12:12:12'],['in',2300,'08:16:00']]);
  assert.equal(result.issues.length,2);
});
test('普通表格不以余额列猜发卡行，检查正序逆序余额与断点',()=>{
  const result=csv('记账日期,货币,交易金额,联机余额,交易摘要,对手信息\n2026-11-12,CNY,+200.00,500,转入,单位\n2026-11-12,CNY,-98.71,401.29,快捷支付,微信支付\n2026-11-13,CNY,-1.29,400,消费,公交\n合计,,,,,');
  assert.equal(result.source,'bank');assert.equal(result.rows[0].issuer,'');assert.equal(result.rows[1].flow,'out');assert.equal(result.issues.length,0);
  assert.equal(checkBalances(result.rows),'');assert.equal(checkBalances(result.rows.slice().reverse()),'');
  result.rows[1].balance++;
  assert.ok(checkBalances(result.rows).includes('余额'));
});
test('无法识别的平台与无效日期、金额、方向不会静默导入',()=>{
  assert.throws(()=>csv('日期,金额,收支,说明\n2026-11-01,5,支出,测试'),/来源/);
  assert.throws(()=>csv('交易日期,金额,交易类型,交易单号\n2026-11-01,5,商户消费,A'),/方向/);
  assert.throws(()=>csv('记账日期,交易金额,交易摘要\n2026-13-11,23,测试'),/日期/);
  assert.throws(()=>csv('记账日期,交易金额,交易摘要\n2026-11-11,xyz,测试'),/金额/);
  assert.equal(mask('原文件 1234567890123456.csv'),'原文件 123****3456.csv');
});
const run=(str,x,y)=>({str,transform:[1,0,0,1,x,y],height:9});
const heading=[run('记账日期',24,730),run('交易金额',140,730),run('余额',218,730),run('交易摘要',300,730),run('对手信息',398,730)];
test('PDF 按横纵坐标重组，跨行商户、跨页省略表头、日期和币种异常',()=>{
  const data=parsePdfPages([[...heading,run('2026-11-12',22,708),run('CNY',80,708),run('-3,000.00',142,708),run('7,000.00',220,708),run('快捷支付',300,708),run('财付通-',398,708),run('示例面馆',398,697),run('2026-11-13 USD -2.30 2,900.21',22,669)],
    [run('2026-11-15 CNY -10.25 6,989.75 银联消费',30,709)]] );
  assert.equal(data.rows.length,2);assert.equal(data.rows[0].cents,300000);assert.equal(data.rows[0].peer,'财付通-示例面馆');
  assert.equal(data.rows[1].balance,698975);assert.equal(data.issues.length,1);
});
test('PDF 扫描件、无表头、信用卡格式不作为一卡通读入',()=>{
  assert.throws(()=>parsePdfPages([[]]),/文字版/);
  assert.throws(()=>parsePdfPages([[run('2026-11-12 CNY -10.25 100.00',30,600)]]),/文字版/);
});
for(const format of ['plain','aes','classic']) test('ZIP 本机流式读取 '+format,async()=>{
  const writer=new ZipWriter(new Uint8ArrayWriter(),{useWebWorkers:false});
  const text='账单测试';
  const opts=format==='plain'?{}:{password:'only-test-123',zipCrypto:format==='classic'};
  await writer.add('模拟流水.csv',new Uint8ArrayReader(new TextEncoder().encode(text)),opts);
  const file=new File([await writer.close()],'模拟包.zip');
  let requests=0;
  const parts=await openZip(file,async()=>{requests++;return 'only-test-123';});
  assert.equal(parts[0].name,'模拟流水.csv');assert.equal(await parts[0].text(),text);
  assert.equal(requests,format==='plain'?0:1);
  if(format!=='plain') await assert.rejects(openZip(file,async()=>null),/取消/);
});


test('原件有总笔数时会交叉核对，不一致需要确认',()=>{
  const s=csv('微信支付账单\n共2笔记录\n交易时间,交易类型,金额,收/支,当前状态\n2026-01-01,消费,10.25,支出,支付成功');
  assert.equal(s.rows.length,1);assert.match(s.warnings[0],/标有 2 笔/);
});
