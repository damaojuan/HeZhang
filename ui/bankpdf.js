import {readTail} from './accounts.js';
import {parseTable} from './parse.js';
import {norm,clean} from './values.js';

const firstDate=/^(\d{4}[-./年]\d{1,2}[-./月]\d{1,2}日?|\d{8})/;
const record=/^(\d{4}[-./年]\d{1,2}[-./月]\d{1,2}日?|\d{8})(\d{1,2}:\d{2}(?::\d{2})?)?(CNY|RMB|人民币(?:元)?|¥)?([+−–-]?(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})([+−–-]?(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})(.*)$/i;
const heading=['记账日期','交易时间','币种','交易金额','账户余额','交易摘要','对手信息'];

// PDF text can be positioned one glyph at a time. Group by baseline before reading
// columns and collect wrapped remarks near the most recent row on the same page.
export function groupLines(items) {
  const runs=items.filter(item=>clean(item.str)&&item.transform).map(item=>({
    x:item.transform[4], y:item.transform[5], h:Math.max(3,item.height||9), text:clean(item.str)
  })).sort((a,b)=>b.y-a.y||a.x-b.x);
  const lines=[];
  for(const run of runs){
    let line=lines.at(-1);
    if(!line||Math.abs(run.y-line.y)>Math.min(3,Math.max(1.6,run.h*0.29))){
      line={y:run.y,runs:[]}; lines.push(line);
    }
    line.runs.push(run);
  }
  for(const line of lines) {
    line.runs.sort((a,b)=>a.x-b.x);
    line.text=norm(line.runs.map(r=>r.text).join(''));
  }
  return lines;
}

export function parsePdfPages(pages) {
  const table=[heading],issues=[],locations=[];
  let peerEdge,descriptionEdge,headerFound=false;
  const accountTails=new Set();
  for (let pageNo=1;pageNo<=pages.length;pageNo++) {
    const lines=groupLines(pages[pageNo-1]);
    const pageText=lines.map(line=>line.text).join('');
    if(/交易金额/.test(pageText)&&/(联机|账户|帐户|交易后|账面|可用)?余额/.test(pageText)) headerFound=true;
    let last=null,found=0,inBody=false;
    const start=lines.findIndex(line=>/记账日期|交易日期|交易金额|记帐日期|联机余额/.test(line.text));
    for(const line of lines.slice(0,Math.max(0,start))){
      if(/卡号|账号|尾号|一卡通号/.test(line.text)&&!/对方|对手/.test(line.text)){
        const last4=readTail(line.text.replace('一卡通号','卡号'));
        if(last4)accountTails.add(last4);
      }
    }
    for(const [i,line] of lines.entries()){
      const {runs,text,y}=line;
      if(i<start) continue;
      if(/记账日期|交易日期|交易金额|记帐日期|联机余额/.test(text)){
        const p=runs.find(r=>/对手|对方/.test(norm(r.text)));
        const d=runs.find(r=>/摘要/.test(norm(r.text)));
        if(d) descriptionEdge=d.x-d.h*2;
        if(p&&p.x>(d?.x||0)) peerEdge=p.x-p.h*2;
        inBody=true;last=null;
        continue;
      }
      const hit=record.exec(text);
      if(hit) {
        const [,day,clock,currency,amt,balance,tail]=hit;
        if(!currency&&!headerFound){issues.push({place:'第 '+pageNo+' 页',reason:'无法核实币种和金额列，已跳过'});last=null;continue;}
        let peer='',summary=tail;
        const possible=peerEdge?norm(runs.filter(r=>r.x>=peerEdge).map(r=>r.text).join('')):'';
        if(possible&&tail.endsWith(possible)) {
          peer=possible;
          summary=tail.slice(0,-possible.length);
        } else if(tail) {
          const lastCell=norm(runs.at(-1).text);
          if(tail!==lastCell&&tail.endsWith(lastCell)&&lastCell.length>=2){
            peer=lastCell;
            summary=tail.slice(0,-lastCell.length);
          }
        }
        last={y,h:runs[0].h,row:[day,clock||'',currency||'CNY',amt,balance,summary,peer]};
        table.push(last.row);locations.push('第 '+pageNo+' 页，'+day);
        found++;inBody=true;
      } else if(firstDate.test(text)&&!/(至|~|起止|打印|生成日期)/.test(text)&& (inBody||/CNY|RMB|USD|HKD|人民币/.test(text))) {
        issues.push({place:'第 '+pageNo+' 页，'+text.match(firstDate)[1],reason:'金额列或币种未识别，已跳过'});
        last=null;
      } else if (last&&last.y-y<=last.h*1.7&&runs[0].x>=(descriptionEdge??260)&&text.length<160&&!/打印|招商银行股份|温馨提示|第\d+页|总计|合计|Endof/i.test(text)) {
        last.row[runs[0].x>=(peerEdge||370)?6:5]+=text;
        last.y=y;
      } else if(last&&last.y-y>last.h*1.7) last=null;
    }
    if(!found) issues.push({place:'第 '+pageNo+' 页',reason:'未识别到流水，请核对原页是否有交易'});
  }
  if(table.length===1||!headerFound) throw Error('请选招商银行一卡通的文字版流水 PDF，需有交易金额和余额两列。扫描件和截图无法直接识别，可改用 CSV 或 XLSX。');
  const parsed=parseTable(table,{source:'cmb'});
  if(accountTails.size===1)for(const row of parsed.rows)row.cardTail=[...accountTails][0];
  if(accountTails.size>1)throw Error('检测到多个账户尾号。请按一卡通分别导出流水后导入。');
  parsed.issues=issues.concat(parsed.issues.map(o=>({...o,place:locations[Number(o.place.match(/\d+/)?.[0])-2]||o.place})));
  return parsed;
}

export async function readBankPdf(data,askPassword) {
  const pdf=await import('./vendor/pdf/pdf.js');
  pdf.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdf/pdf.worker.js',import.meta.url).href;
  const task=pdf.getDocument({
    data, isEvalSupported:false, disableFontFace:true, useSystemFonts:false,
    cMapUrl:new URL('./vendor/pdf/cmaps/',import.meta.url).href, cMapPacked:true,
    standardFontDataUrl:new URL('./vendor/pdf/standard_fonts/',import.meta.url).href,
    useWasm:false, useWorkerFetch:true, stopAtErrors:true, maxImageSize:1
  });
  let canceled=false;
  let failPassword;
  const fail=new Promise((_,reject)=>{failPassword=reject;});
  task.onPassword=async (send,reason)=>{
    const pass=await askPassword?.(reason===pdf.PasswordResponses.INCORRECT_PASSWORD);
    if(pass) send(pass);
    else {canceled=true;failPassword(Error('已取消读取加密 PDF。'));}
  };
  try {
    const doc=await Promise.race([task.promise,fail]);
    if(doc.numPages>300) throw Error('文件超过 300 页，请分月导出。');
    const pages=[];
    let runs=0;
    for(let n=1;n<=doc.numPages;n++){
      const p=await doc.getPage(n);
      const text=await p.getTextContent();
      runs+=text.items.length;
      if(runs>450000) throw Error('PDF 文字量过大，请按月导出。');
      pages.push(text.items);p.cleanup();
    }
    return parsePdfPages(pages);
  } catch(e) {
    if(canceled||/[\u4e00-\u9fff]/.test(e.message)) throw e;
    throw Error('PDF 读取失败，请检查文件是否完整，或换用表格明细。');
  } finally { await task.destroy().catch(()=>{}); }
}

