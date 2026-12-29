import {decodeText,readText,parseTable} from './parse.js';
import {parseWorkbook} from './workbook.js';
import {readBankPdf} from './bankpdf.js';

export async function importFile(file,source='',askPassword) {
  const name=file.name;
  if(file.size>24*1024*1024) throw Error('文件超过 24 MB，请按月分批导入。');
  if(!file.size) throw Error('文件是空的。');
  const data=new Uint8Array(await file.arrayBuffer());
  const options={name,source};
  let parsed;
  if(/\.zip$/i.test(name)) throw Error('请先在电脑上解压文件，再选择里面的 CSV、XLSX 或 PDF。');
  if(/^%PDF-/.test(new TextDecoder().decode(data.subarray(0,5)))) {
    if(source&&source!=='cmb'&&source!=='bank') throw Error('PDF 适用于银行流水。微信和支付宝请选择个人对账表格。');
    parsed=await readBankPdf(data,askPassword,options);
  } else if(data[0]===0x50&&data[1]===0x4b) parsed=await parseWorkbook(data,options);
  else if(data[0]===0xd0&&data[1]===0xcf) throw Error('请先用本机表格软件将旧版 XLS 或加密工作簿另存为 CSV 或无密码 XLSX。');
  else if(/\.(csv|tsv|txt)$/i.test(name)) parsed=parseTable(readText(decodeText(data)),options);
  else throw Error('暂不支持此文件。请选择 CSV、XLSX、分隔文本或银行文字版 PDF。');
  return {name,...parsed};
}
