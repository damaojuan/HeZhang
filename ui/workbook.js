// Read only the values required for statement imports. No Excel installation, macros,
// formulas, hyperlinks or external workbook references are used.
import {withArchive,readPart} from './archives.js';
import {detectHeader,parseTable} from './parse.js';
const decoder = new TextDecoder('utf-8',{fatal:true});
const maxRaw=64*1024*1024;
function xml(str) {
  if(/<!DOCTYPE|<!ENTITY/i.test(str)) throw Error('文件内含不支持的 XML 声明。');
  const doc=new DOMParser().parseFromString(str,'application/xml');
  if(doc.querySelector('parsererror')) throw Error('表格内部 XML 损坏。');
  return doc;
}
async function extract(part) {
  if(!part)return null;
  if(part.encrypted)throw Error('请将工作簿另存为无密码 XLSX 或 CSV。');
  return xml(decoder.decode(await readPart(part)));
}
const children=(e,key)=>Array.from(e.getElementsByTagNameNS('*',key));
const getFirst=(e,key)=>e.getElementsByTagNameNS('*',key)[0];
function column(ref){
  let n=0;
  for(const c of ref.match(/^[A-Z]+/)?.[0]||'') n=n*26+(c.charCodeAt(0)-64);
  return n-1;
}
function asTable(doc,strings) {
  const rows=[];
  let count=0;
  for(const row of children(doc,'row')){
    const cells=[];
    for(const c of children(row,'c')){
      if(++count>750000) throw Error('单元格过多，请按月分批导入。');
      const at=c.hasAttribute('r')?column(c.getAttribute('r')):cells.length;
      if(at<0||at>511) continue;
      const t=c.getAttribute('t');
      const v=getFirst(c,'v')?.textContent||'';
      if(t==='s') cells[at]=strings[+v]??'';
      else if(t==='inlineStr') cells[at]=getFirst(c,'is')?.textContent||'';
      else cells[at]=v;
    }
    const n=Number(row.getAttribute('r'));
    if(n>120000) throw Error('工作表行数过多，请删除末尾空行或按月导出。');
    // Keep row numbers for error reporting, even if the XML omits blank rows.
    while(n&&rows.length<n-1) rows.push([]);
    rows.push(cells);
  }
  return rows;
}
export async function parseWorkbook(data,options){
  return withArchive(data,async entries=>{
  const zip=new Map();
  let total=0;
  for(const entry of entries) {
    if(!/^xl\/(workbook\.xml|sharedStrings\.xml|worksheets\/sheet[0-9]+\.xml)$/i.test(entry.filename)) continue;
    total+=entry.uncompressedSize;
    if(total>maxRaw||zip.has(entry.filename)) throw Error('工作表太大或目录重复，请按月导出。');
    zip.set(entry.filename,entry);
  }
  const workbook=await extract(zip.get('xl/workbook.xml'));
  if(!workbook) throw Error('未找到工作簿，请先解压下载的压缩包，再选择其中的 XLSX 或 CSV。');
  if(/^(1|true)$/i.test(getFirst(workbook,'workbookPr')?.getAttribute('date1904')||'')) {
    throw Error('工作簿使用 1904 日期系统。请另存为包含完整年月日的 CSV 后导入。');
  }
  const stringsDoc=await extract(zip.get('xl/sharedStrings.xml'));
  const strings=stringsDoc?children(stringsDoc,'si').map(t=>children(t,'t').map(s=>s.textContent).join('')):[];
  const worksheets=Array.from(zip).filter(([key])=>key.startsWith('xl/worksheets/'));
  const matches=[];
  for(const [sheetName,part] of worksheets){
    const table=asTable(await extract(part),strings);
    if(!detectHeader(table)) continue;
    matches.push(parseTable(table,{...options,location:worksheets.length>1?sheetName.slice(14,-4)+' ':''}));
  }
  if(!matches.length) throw Error('未找到交易明细工作表，请选择用于个人对账的明细文件。');
  if(matches.length>1) throw Error('该文件包含多张明细表，请将每张明细分别另存为 CSV，避免合计重复。');
  return matches[0];
  },true);
}

