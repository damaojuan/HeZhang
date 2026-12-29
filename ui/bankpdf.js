import {readBank,readTail,readType,CMB} from './accounts.js';
import {parseTable,detectHeader} from './parse.js';
import {norm,clean} from './values.js';
import {mac} from './platform.js';
import {readMacPdf} from './storage.js';

const firstDate=/^(\d{4}[-./年]\d{1,2}[-./月]\d{1,2}日?|\d{8})/;
const record=/^(\d{4}[-./年]\d{1,2}[-./月]\d{1,2}日?|\d{8})(\d{1,2}:\d{2}(?::\d{2})?)?(CNY|RMB|人民币(?:元)?|¥)?([+−–-]?(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})([+−–-]?(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})(.*)$/i;
const heading=['记账日期','交易时间','币种','交易金额','账户余额','交易摘要','对手信息'];

// PDF text can be positioned one glyph at a time. Group by baseline before reading
// columns and collect wrapped remarks near the most recent row on the same page.
export function groupLines(items) {
  const runs=items.filter(item=>clean(item.str)&&item.transform).map(item=>({
    x:item.transform[4], y:item.transform[5], h:Math.max(3,item.height||9), width:Math.max(0,item.width||0), text:clean(item.str)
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

// Read account information only from the statement title and the owner's
// header. Text in a transaction, counterparty or footer is never an issuer hint.
const foreign=/美元|美金|港币|港元|欧元|日元|英镑|新加坡元|(?:^|[^A-Z])(?:USD|HKD|JPY|EUR|GBP|SGD|CAD|AUD)(?![A-Z])/i;
function statementInfo(groups,name) {
  const titles=[],tails=new Set(),issuers=new Set(),types=new Set();
  for(const lines of groups){
    const start=lines.findIndex(l=>firstDate.test(l.text)||/交易日期|交易时间|记[账帐]日期|交易金额|交易日|账单金额|入账金额|消费日期|借方金额|支出金额/.test(l.text));
    if(start<0)continue;
    for(const {text} of lines.slice(0,start)){
      if(/对方|对手|收款人|收款方|收款银行|收款账号|受益人/.test(text))continue;
      if(foreign.test(text)&&/币种|货币|账单|明细|账户|流水/.test(text))
        throw Error('检测到外币账单，请单独导出人民币交易明细。');
      // A page may carry several card labels on the same baseline.
      for(const field of text.replaceAll('一卡通号','卡号').split(/(?=卡号|账号|尾号|后[四4]位|末[四4]位)/)){
        if(!/^(?:卡号|账号|尾号|后[四4]位|末[四4]位)/.test(field))continue;
        const n=readTail(field);
        if(n)tails.add(n);
      }
      if(text.length>128||!/(?:银行|卡号|账号|储蓄卡|借记卡|信用卡|贷记卡|一卡通|流水|账单|明细|发卡行)/.test(text))continue;
      const bank=readBank(text),kind=readType(text);
      if(bank)issuers.add(bank);
      if(kind)types.add(kind);
    }
  }
  if(issuers.size>1||types.size>1)throw Error('发现不同的发卡行或卡种，请按银行卡分别导出明细。');
  if(tails.size>1)throw Error('检测到多个账户尾号，请按银行卡分别导出流水。');
  const bank=[...issuers][0]||readBank(name),type=[...types][0]||readType(name);
  const tail=[...tails][0]||(/尾号|末四位|后四位|卡号/.test(name)?readTail(name):'');
  if(bank)titles.push(bank);
  if(type)titles.push(type==='credit'?'信用卡':'储蓄卡');
  if(tail)titles.push('尾号'+tail);
  return {bank,type,tail,titles};
}
const pdfProblem='请选择能复制文字、含交易日期、金额和明细列的银行文字版 PDF。扫描件或不兼容的版式请改用 CSV 或 XLSX。';
function tableHeader(line){
  if(line.runs.length<3||firstDate.test(line.text)||!/日期|入账日|交易日|交易时间|记账日/.test(line.text))return;
  const names=line.runs.map(r=>norm(r.text));
  const header=detectHeader([names]);
  if(!header)return;
  if(foreign.test(line.text))throw Error('检测到外币金额列，请单独导出人民币交易明细。');
  const {columns:c}=header;
  // Two monetary fields must be classified separately. For example, the
  // transaction amount and a running balance are never interchangeable.
  if(!['peer','type','desc','direction','balance'].some(k=>c[k]!=null))return;
  if(c.money==null&&(c.income==null||c.expense==null))return;
  if(c.money!=null&&(c.income!=null||c.expense!=null)||names.filter(n=>n===names[c.money]).length>1)
    throw Error('存在多组金额列，请只保留一组人民币收支明细后导入。');
  const centers=line.runs.map(r=>r.x+r.width/2);
  if(centers.some((x,j)=>j&&x<=centers[j-1]))return;
  return {names,centers,c};
}
function firstHeader(groups){
  for(const lines of groups)for(const line of lines){
    const h=tableHeader(line);
    if(h)return h;
  }
}
function positionedRow(runs,header){
  const {names,centers,c}=header;
  const cells=names.map(()=>'');
  const nums=new Set([c.money,c.income,c.expense,c.balance].filter(n=>n!=null));
  for(const run of runs){
    const x=run.x+run.width/2;
    let idx=0;
    while(idx+1<centers.length&&x>(centers[idx]+centers[idx+1])*.5)idx++;
    const s=norm(run.text);
    if(nums.has(idx)&&cells[idx]&&/\.\d{2}$/.test(cells[idx])&&/^\d/.test(s))return null;
    cells[idx]+=s;
  }
  for(const n of nums)if(/^(?:—|-|--|\/)$/.test(cells[n]))cells[n]='';
  return cells;
}
function tabularStatement(groups,identity) {
  const {titles,tail,bank,type}=identity;
  const issues=[],places=[],rows=[];
  let format,head;
  for(const [no,lines] of groups.entries()){
    const place='第 '+(no+1)+' 页';
    let last=null,count=0;
    const headers=lines.map(tableHeader);
    let active=!!head&&!headers.some(Boolean);
    for(const [pos,line] of lines.entries()){
      const h=headers[pos];
      if(h){
        if(format&&h.names.join('|')!==format)throw Error('不同页面的银行表头不一致，请分开导入或使用表格。');
        format=h.names.join('|');head=h;active=true;last=null;continue;
      }
      if(!active||!head)continue;
      if(/^(?:合计|小计|总计|第\d+页|备注[:：]|以上|打印|声明|温馨提示|本页)/.test(line.text)){last=null;continue;}
      const cells=positionedRow(line.runs,head),c=head.c;
      if(!cells||!firstDate.test(cells[c.day])){
        if(firstDate.test(line.text)){issues.push({place,reason:'无法安全定位日期和金额列，已跳过'});last=null;}
        else if(cells&&last&&last.y-line.y<=last.h*1.72&&cells.every((v,j)=>!v||j===c.desc||j===c.peer)&&!/\d{4,}/.test(line.text)){
          for(const n of [c.desc,c.peer])if(n!=null)last.row[n]+=cells[n];
          last.y=line.y;
        }
        continue;
      }
      if((c.direction!=null&&!cells[c.direction])||(c.currency!=null&&!cells[c.currency])||
         (c.balance!=null&&c.money!=null&&!cells[c.balance])){
        issues.push({place,reason:'收支方向、币种或余额列缺失，请对照原件核对漏行'});last=null;continue;
      }
      if(c.ownCard!=null&&cells[c.ownCard]&&tail&&readTail(cells[c.ownCard],true)!==tail)
        throw Error('流水中的本人卡号与表头不一致，请按银行卡核对后分开导入。');
      rows.push(cells);places.push(place+'，'+cells[c.day].slice(0,10));count++;
      last={row:cells,y:line.y,h:line.runs[0].h};
    }
    if(!count)issues.push({place,reason:'未识别到流水，请核对原页是否有交易'});
  }
  if(!rows.length||!head)throw Error(pdfProblem);
  const data=parseTable([[titles.join(' ')],head.names,...rows],{source:'bank'});
  for(const r of data.rows){
    if(bank&&r.issuer&&r.issuer!==bank||type&&r.cardType&&r.cardType!==type)
      throw Error('明细与表头中的发卡行或卡种不一致，请检查原始账单。');
  }
  data.issues=issues.concat(data.issues.map(o=>({...o,place:places[Number(o.place.match(/\d+/)?.[0])-3]||o.place})));
  return data;
}

export function parsePdfPages(pages,{name=''}={}) {
  const groups=pages.map(groupLines),info=statementInfo(groups,name);
  const first=firstHeader(groups);
  // Retain the existing dense text layout, including single-run and broken
  // glyph rows. Its layout alone is never evidence of a particular issuer.
  if(first){
    const c=first.c;
    const dense=c.day===0&&c.money!=null&&c.balance===c.money+1&&c.direction==null&&
      c.income==null&&c.expense==null&&c.ownCard==null&&c.issuer==null&&info.type!=='credit'&&
      first.names.slice(1,c.money).every((v,i)=>[c.currency,c.clock].includes(i+1))&&/交易金额/.test(first.names[c.money]);
    if(!dense||info.bank!==CMB&&first.c.currency!=null)return tabularStatement(groups,info);
  }
  const table=[heading],issues=[],locations=[];
  let peerEdge,descriptionEdge,headerFound=false;
  for (let pageNo=1;pageNo<=pages.length;pageNo++) {
    const lines=groups[pageNo-1];
    const pageText=lines.map(line=>line.text).join('');
    if(/交易金额/.test(pageText)&&/(联机|账户|帐户|交易后|账面|可用)?余额/.test(pageText)) headerFound=true;
    let last=null,found=0,inBody=false;
    const start=lines.findIndex(line=>/记账日期|交易日期|交易金额|记帐日期|联机余额/.test(line.text));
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
      } else if (last&&last.y-y<=last.h*1.7&&runs[0].x>=(descriptionEdge??260)&&text.length<160&&!/打印|银行股份|温馨提示|第\d+页|总计|合计|Endof/i.test(text)) {
        last.row[runs[0].x>=(peerEdge||370)?6:5]+=text;
        last.y=y;
      } else if(last&&last.y-y>last.h*1.7) last=null;
    }
    if(!found) issues.push({place:'第 '+pageNo+' 页',reason:'未识别到流水，请核对原页是否有交易'});
  }
  if(table.length===1||!headerFound||info.type==='credit')throw Error(pdfProblem);
  const mode=info.bank===CMB?'cmb':'bank';
  const parsed=parseTable([[info.titles.join(' ')],...table],{source:mode});
  parsed.issues=issues.concat(parsed.issues.map(o=>({...o,place:locations[Number(o.place.match(/\d+/)?.[0])-3]||o.place})));
  return parsed;
}

async function pdfJsPages(data,askPassword) {
  const pdf=await import('./vendor/pdf/pdf.js');
  pdf.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdf/pdf.worker.js',import.meta.url).href;
  const task=pdf.getDocument({
    data, isEvalSupported:false, disableFontFace:true, useSystemFonts:false,
    cMapUrl:new URL('./vendor/pdf/cmaps/',import.meta.url).href, cMapPacked:true,
    standardFontDataUrl:new URL('./vendor/pdf/standard_fonts/',import.meta.url).href,
    useWasm:false, stopAtErrors:true, maxImageSize:1,
    // On macOS the bundled worker uses the in-memory font and character-map
    // reader. Windows uses its regular WebView2 virtual origin and real worker.
    ...(globalThis.hezhangPdfData?{useWorkerFetch:false,BinaryDataFactory:globalThis.hezhangPdfData}:{useWorkerFetch:true})
  });
  let failPassword;
  const fail=new Promise((_,reject)=>{failPassword=reject;});
  task.onPassword=async (send,reason)=>{
    const pass=await askPassword?.(reason===pdf.PasswordResponses.INCORRECT_PASSWORD);
    if(pass) send(pass);
    else failPassword(Error('已取消读取加密 PDF。'));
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
    return pages;
  } finally { await task.destroy().catch(()=>{}); }
}

// Keep engine errors separate from the financial checks. Never retry a
// rejected currency, conflicting account, ambiguous column, or a cancellation
// as a different statement. Both readers go through the same parser.
const pdfReadError='PDF 读取失败，请检查文件是否完整，或换用表格明细。';
const cancelPDF='已取消读取加密 PDF。';
const readable=e=>/[\u4e00-\u9fff]/.test(e?.message||'');
export async function readBankPdf(data,askPassword,options={}) {
  let lastPassword='',cancelled=false,pages;
  const unlock=async bad=>{
    lastPassword=await askPassword?.(bad)||'';
    cancelled=!lastPassword;
    return lastPassword;
  };
  try{
    // PDF.js may transfer and detach its input, so keep a pristine buffer
    // for the system reader on Mac only.
    pages=await pdfJsPages(mac?data.slice():data,unlock);
  } catch(e){
    globalThis.__hzReaderTest?.(e);
    if(cancelled)throw Error(cancelPDF);
    if(readable(e))throw e;
    if(!mac)throw Error(pdfReadError);
  }
  if(pages){
    try{return parsePdfPages(pages,options);}
    catch(e){if(!mac||e.message!==pdfProblem)throw e;}
  }
  // Use the Mac system text layer only if the first reader could not supply
  // a usable text layout. No totals or rows from separate readers are mixed.
  for(;;){
    const result=await readMacPdf(data,lastPassword);
    if(result?.locked){
      if(!await unlock(!!lastPassword))throw Error(cancelPDF);
      continue;
    }
    if(!Array.isArray(result?.pages)||!result.pages.length)
      throw Error('Mac 未读到 PDF 文字。请用「预览」检查交易日期和金额是否可以选中。');
    const native=result.pages.map(items=>items.map(([str,x,y,width,height])=>({
      str,width,height,transform:[1,0,0,1,x,y]
    })));
    return parsePdfPages(native,options);
  }
}
