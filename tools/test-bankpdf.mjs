// Integration fixture. Everything below is generated in memory.
import {start,url} from './test-context.mjs'
import assert from 'node:assert/strict'
const {page,browser,errors,external}=await start()
try{
 await page.goto(url+'test')
 const table=(cells)=>'<tr>'+cells.map(t=>'<td>'+t+'</td>').join('')+'</tr>'
 const templates={
  credit:['中国建设银行信用卡账单','卡号末四位 0809',['交易日','入账日','交易摘要','记账金额','币种'],[['2026-11-02','2026-11-04','鲜果超市','123.56','CNY'],['2026-11-04','2026-11-06','商户退款','-10.00','CNY']]],
  debit:['中国工商银行储蓄卡交易明细','卡号 ****0809',['交易日期','支出金额','收入金额','账户余额','交易摘要','交易对方'],[['2026-11-02','125.36','—','333.20','快捷支付','花店'],['2026-11-05','','27.00','360.20','商户退款','花店']]],
  original:['招商银行交易流水','一卡通号  ****2389',['记账日期','币种','交易金额','联机余额','交易摘要','对手信息'],[['2026-11-02','CNY','-26.38','30.00','快捷支付','花店'],['2026-11-02','CNY','20.00','50.00','朝朝宝转出','投资']]],
  same:['银行交易明细','尾号 0809',['记账日期','币种','交易金额','联机余额','交易摘要','对手信息'],[['2026-11-02','CNY','-16.25','45.20','快捷支付','花店']]],
  incomplete:['信用卡月账单','信用卡尾号 0809',['账单日','最低还款额','剩余可用额度'],[['2026-11-30','99.99','16940.33']]]
 }
 for(const k of Object.keys(templates)){
  const [title,tail,heads,rows]=templates[k]
  await page.setContent('<!doctype html><meta charset="UTF-8"><style>body{font:16px "Microsoft YaHei";margin:24px}table{table-layout:fixed;width:100%;border-collapse:collapse;font-size:14px} td{padding:6px;border:1px solid}</style><h2>'+title+'</h2><p>'+tail+'</p><table>'+table(heads)+rows.map(table).join('')+'</table>')
  const pdf=await page.pdf({format:'A4',printBackground:true})
  const got=await page.evaluate(async ([buf,url])=>{
   const {importFile}=await import(url+'import.js')
   const {prepareFile}=await import(url+'bank-import.js')
   const cards=[{id:'a',bank:'中国工商银行',type:'debit',tail:'0809'},{id:'b',bank:'中国建设银行',type:'credit',tail:'0809'}]
   const bytes=Uint8Array.from(atob(buf),c=>c.charCodeAt(0))
   try{
    const parsed=await importFile(new File([bytes],'明细.pdf',{type:'application/pdf'}))
    const f=prepareFile(parsed,cards)
    return [parsed.source,f.rows.map(r=>[r.cents,r.flow]),f.groups[0]?.card?.id||'',f.groups[0]?.required,parsed.issues]
   }catch(e){return e.message}
  },[pdf.toString('base64'),url])
  const expected={credit:['bank',[[12356,'out'],[1000,'in']],'b',false,[]],debit:['bank',[[12536,'out'],[2700,'in']],'a',false,[]],original:['cmb',[[2638,'out'],[2000,'in']],'',false,[]],same:['bank',[[1625,'out']],'',true,[]]}
  if(expected[k])assert.deepEqual(got,expected[k],k);else assert.match(got,/文字版/)
 }
 assert.deepEqual(errors,[]);assert.deepEqual(external,[])
 console.log('Five in-memory PDFs parsed and checked. Zero external calls.')
}finally{await browser.close()}
