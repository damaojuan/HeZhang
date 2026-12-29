import {readBank,readType,readTail} from './accounts.js';
import {clean, label, norm, mask, amount, dateTime, parseTime, uuid, sources} from './values.js';

export function decodeText(bytes) {
  if (bytes[0]===255 && bytes[1]===254) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0]===254 && bytes[1]===255) return new TextDecoder('utf-16be').decode(bytes);
  try { return new TextDecoder('utf-8',{fatal:true}).decode(bytes); }
  catch {
    try { return new TextDecoder('gb18030',{fatal:true}).decode(bytes); }
    catch { throw Error('无法读取文件编码。请另存为 UTF-8 CSV 或 XLSX。'); }
  }
}

// Split outside quoted cells only. Preserve multiline descriptions and escaped quotes.
export function splitRows(raw,sep=',') {
  const rows=[];
  let row=[],field='',quoted=false;
  for(let i=0;i<raw.length;i++) {
    const c=raw[i];
    if(quoted) {
      if(c!=='"') field+=c;
      else if(raw[i+1]==='"'){ field+='"'; i++; }
      else quoted=false;
    } else if(c==='"'&&!field.trim()) { quoted=true; field=''; }
    else if(c===sep){ row.push(clean(field)); field=''; }
    else if(c==='\n'||c==='\r') {
      if(c==='\r'&&raw[i+1]==='\n') i++;
      row.push(clean(field)); rows.push(row); row=[]; field='';
    } else field+=c;
    if(row.length>512||rows.length>120000||field.length>200000) throw Error('文件行列过多或单元格过长，请分月导出。');
  }
  if(quoted) throw Error('CSV 的引号不完整，请检查是否误删了内容。');
  if(row.length||field){ row.push(clean(field)); rows.push(row); }
  return rows;
}

const heading = s => norm(s).toLowerCase().replace(/["'“”]/g,'').replace(/\((?:人民币|元|人民币元|rmb|cny|￥|¥)\)/g,'');
const aliases = {
  day:['交易日期','消费日期','交易日','记账日期','入账日期','入账日','记账日','记帐日期','日期','交易日','账务日期','发生日期','交易时间','交易日期/时间','交易日期时间','交易日期及时间','付款时间','交易创建时间','创建时间','支付时间','时间','date'],
  clock:['交易时间','交易时分秒','发生时间','记账时间','时间'],
  direction:['收/支','收支','收支类型','收支方向','资金方向','交易方向','收入支出','借/贷','借贷类型','借贷标识','借贷标志','借贷','借/贷标志','借/贷方向','借贷方向','收入/支出','支出/收入','收支标识','收支类别','资金状态'],
  money:['入账金额','记账金额','人民币金额','本币金额','交易金额','交易金额(rmb)','本币交易金额','记账金额(人民币)','交易金额/人民币','账单金额','金额','发生金额','交易金额(￥)','实际金额','实付金额','收支金额','本次发生额','发生额','amount'],
  income:['存入(+)','交易收入','贷记金额','贷方金额','贷方发生额','收入金额','收入','收入额','贷方发生额','贷方金额','存入金额','转入金额','贷方','收入(+)','存入'],
  expense:['支出(-)','交易支出','借记金额','借方金额','借方发生额','支出金额','支出','支出额','借方发生额','借方金额','支取金额','转出金额','借方','支出(-)','支取'],
  currency:['货币','币种','入账币种','交易币种','币别','货币种类','currency'],
  balance:['联机余额','账户余额','余额','交易余额','可用余额','帐户余额','交易后余额','余额(本币)'],
  type:['交易分类','交易类型','交易种类','交易类别','类型','业务类型','交易名称'],
  peer:['交易对方','对手信息','交易对手','对方户名','交易对手信息','对方名称','对方账户名称','对手户名','交易对方名称','对方姓名','商户名称','收款方','收款人','付款人','商家名称','交易对手名称','对方信息','商户','商家','对手名称','消费商户','交易商户','商户名','客户名称','商户名称/交易说明'],
  desc:['商品说明','商品','商品名称','交易摘要','摘要','交易说明','交易内容','交易详情','商户描述','消费摘要','交易地点/附言','交易地点/摘要','交易地点','交易简述','业务摘要','用途','交易描述','摘要信息','附言','交易附言','项目'],
  method:['收/付款方式','支付方式','收付款方式','付款方式','支付渠道','支付工具','交易渠道','资金渠道','付款账户'],
  status:['当前状态','交易状态','状态','订单状态'],
  trade:['交易单号','交易订单号','交易号','交易流水号','流水号','交易编号','订单号','参考号','银行流水号','交易序号'],
  merchant:['商户单号','商家订单号','商户订单号','商家单号'],
  ownCard:['卡号后四位','卡号末四位','卡号后4位','卡号末4位','卡号尾号','卡片尾号','卡尾号','尾号','末四位','后四位','卡号','卡号末四码','信用卡尾号','银行卡尾号','卡片末四位','借记卡尾号','卡号(末四码)','交易卡号后四位','卡号(末四)','一卡通卡号','信用卡号','银行卡号','本方卡号','本方账号','本方帐号','本人账号','本人卡号','本方账户','借记卡号','信用卡卡号','交易卡号','账号/卡号','账户/卡号','卡号/账号','卡片号码','卡号(后四位)','卡号(末四位)','卡号(末4位)','卡号(后4位)','卡号(尾号)','卡号后四码','账户尾号','账号尾号','账号','帐号'],
  issuer:['所属银行','银行名称','发卡银行','发卡行','本方银行','银行','开户银行','开户行'],
  cardType:['卡类型','银行卡类型','卡片种类','账户类型','卡种','卡片类型','卡类别'],
  memo:['备注','交易备注','交易附言','附言','备注信息','对方备注'],
};
function findColumns(line) {
  const normalized=line.map(heading);
  const columns={};
  for (const [key,names] of Object.entries(aliases)) {
    for (const name of names) {
      const i=normalized.indexOf(name);
      if(i!==-1){columns[key]=i;break;}
    }
  }
  if(columns.day==null || (columns.money==null && columns.expense==null && columns.income==null)) return null;
  if(!['peer','type','desc','balance','direction','trade','ownCard'].some(key=>columns[key]!=null)) return null;
  return columns;
}
export function detectHeader(table) {
  for(let i=0;i<Math.min(table.length,150);i++){
    const columns=findColumns(table[i]);
    if(columns) return {index:i,columns};
  }
  return null;
}
export function readText(raw) {
  const sample=raw.replace(/^\ufeff/,'').split(/\r\n?|\n/).slice(0,150);
  const sep=[',','\t',';','|'].find(s=>sample.some(line=>line.includes(s)&&findColumns(line.split(s))));
  if(!sep) throw Error('找不到交易日期和金额列。请选个人对账明细，或另存为带表头的 CSV / XLSX。');
  return splitRows(raw,sep);
}
// Counterparty information can appear both above and inside a statement.
const statementIntro=(table,header)=>table.slice(0,header.index).map(line=>norm(line.join(' ')))
  .filter(s=>!/对方|对手|收款人|收款方|收款账号|收款卡号|收款银行/.test(s)).join('\n');
function identify(table,header,name) {
  const heads=table[header.index].map(heading);
  const h=heads.join('|');
  const pre=statementIntro(table,header);
  const bank=readBank(pre)||readBank(name);
  const credit=/信用卡|贷记卡/.test(pre+name+h);
  const hasOwner=['ownCard','issuer','cardType'].some(key=>header.columns[key]!=null);
  if(!hasOwner&&(/收\/付款方式|交易订单号|商家订单号/.test(h)||/对方账号/.test(h)&&/商品说明/.test(h)&&/收\/支/.test(h)||/支付宝/.test(pre)))return 'ali';
  if(!hasOwner&&(/商户单号|当前状态/.test(h)&&/支付方式|交易单号/.test(h)||/微信支付/.test(pre)))return 'wx';
  if(hasOwner||credit&&/入账|记账|交易日|账单/.test(h))return 'bank';
  if(/联机余额/.test(h)&&!credit&&(!bank||bank==='招商银行')||/招商银行.*(流水|一卡通)/.test(pre)&&!credit)return 'cmb';
  if(/招商银行|招行|一卡通|cmb/i.test(name)&&!credit)return 'cmb';
  if(bank||/记[账帐]日期|对手信息|对方户名|对方账户名称|银行流水号|交易摘要|借方发生额|贷方发生额|借方金额|贷方金额|入账金额|账单金额|交易币种|借贷方向|借贷标志|借贷标识|余额|收入金额|支出金额/.test(h))return 'bank';
  if(/微信|wechat/i.test(name)) return 'wx';
  if(/支付宝|alipay/i.test(name)||/商品说明/.test(h)) return 'ali';
  if(/商户单号|当前状态|交易单号/.test(h))return 'wx';
  if(/对方账号/.test(h))return 'bank';
  return '';
}
const directionOf = val => {
  const d=norm(val);
  if(/^(支出|支|转出|付款|扣款|借|借方|出|资金转出|消费|支取|取款|借记|debit|d|-|付)$/i.test(d)) return 'out';
  if(/^(收入|收|转入|收款|入账|贷|贷方|进|资金转入|存入|退款|退货|退费|消费冲正|冲正|退还|贷记|credit|c|\+)$/i.test(d)) return 'in';
  if(/^(不计收支|不计入收支|不计入|中性|不计|其他|\/|—|无)$/i.test(d)) return 'neutral';
  return '';
};
const reference = val => {
  const v=label(val).replace(/^['"]/,'').replace(/^="(.*)"$/,'$1');
  if (/^\d+(\.\d+)?e[+-]\d+$/i.test(v)||/^(无|0|null)$/i.test(v)) return '';
  return v.slice(0,100);
};
export function parseTable(table, {name='',source='',location=''}={}) {
  const header=detectHeader(table);
  if(!header) throw Error('未找到表头，请检查文件是否含交易日期、金额和交易详情。');
  const guess=identify(table,header,name);
  const selected=source||guess;
  if(!selected) throw Error('无法自动判断平台。请先选择账单来源，再选文件。');
  if(!['wx','ali','cmb','bank'].includes(selected)) throw Error('请选择账单来源。');
  const cols=header.columns;
  const isStatement=selected==='cmb'||selected==='bank';
  if(isStatement&&['wx','ali'].includes(guess)&&cols.ownCard==null)throw Error('这份表格看起来是微信或支付宝账单，请用平台入口导入。');
  const head=statementIntro(table,header);
  const fileBank=selected==='cmb'?'招商银行':readBank(head)||readBank(name);
  const fileType=selected==='cmb'?'debit':readType(head)||readType(name)||(/信用卡/.test(table[header.index].join(' '))?'credit':'');
  if(selected==='cmb'&&(readType(head+name)==='credit'||[readBank(head),readBank(name)].some(v=>v&&v!==fileBank)))
    throw Error('请选择「银行卡通用表格」或具体的银行卡，不要选招行一卡通。');
  const own=head.split('\n').filter(s=>!/对方|交易对手|收款人/.test(s)&&/卡号|账号|尾号|后四位|末四位/.test(s));
  const headerTails=[...new Set(own.map(s=>readTail(s)).filter(Boolean))];
  const fileTail=headerTails.length===1?headerTails[0]:!headerTails.length&&/卡号|尾号|末四位|后四位/.test(name)?readTail(name):'';
  const tailColumn=/尾号|后(四|4)位|末(四|4)位|末四码|后四码/.test(heading(table[header.index][cols.ownCard]));
  const rows=[],issues=[];
  for(let i=header.index+1;i<table.length;i++) {
    const line=table[i];
    if(!line?.some(c=>clean(c))) continue;
    const cell=key=>clean(line[cols[key]]);
    const place=location+'第 '+(i+1)+' 行';
    const issue=reason=>issues.push({place,reason});
    const day=cell('day');
    if(heading(day)===heading(table[header.index][cols.day])) continue;
    if(/^(?:-{3,}|={3,}|总[计共]|[合小]计|共\s*\d+\s*笔|统计|温馨提示|备注[：:]|说明[：:]|以上|结[余束][：:]|导出时间)/.test(clean(line.find(c=>clean(c))))) continue;
    const date=dateTime(day,cols.clock!==cols.day?cell('clock'):'');
    if(!date) {issue('日期缺失或无效');continue;}
    if(cols.clock!=null&&cols.clock!==cols.day&&cell('clock')&&!date.time&&!parseTime(cell('clock'))) {
      issue('时间格式异常，已按日期读取');
    }
    const currency=norm(cell('currency'));
    if(currency&&!/^(?:人民币(?:元|现钞|现汇)?|人民币\(CNY\)|CNY|RMB|元|¥|01|156)$/i.test(currency)){
      issue('非人民币或币种未识别，已跳过');continue;
    }
    const outgoing=label(cell('expense')), incoming=label(cell('income'));
    const issuers=isStatement?[readBank(cell('issuer')),readBank(cell('ownCard'))].filter(Boolean):[];
    const types=isStatement?[readType(cell('cardType')),readType(cell('ownCard'))].filter(Boolean):[];
    if(new Set(issuers).size>1||new Set(types).size>1){issue('本方卡号与发卡行或卡种冲突，已跳过');continue;}
    const issuer=isStatement?issuers[0]||fileBank:'';
    const cardType=isStatement?types[0]||fileType:'';
    if(selected==='cmb'&&(issuer!=='招商银行'||cardType==='credit'))throw Error('这份表格包含其他银行或信用卡，请使用「银行卡通用表格」。');
    const ownValue=norm(cell('ownCard'));
    const cardTail=isStatement?(tailColumn&&/^\d{1,3}$/.test(ownValue)?ownValue.padStart(4,'0'):readTail(ownValue,true)||fileTail):'';
    let value=amount(cell('money')),flow=directionOf(cell('direction')),sign=0;
    if(outgoing||incoming) {
      const x=outgoing?amount(outgoing):0,y=incoming?amount(incoming):0;
      if(x===null||y===null||x&&y){issue('支出和收入列无法确定唯一金额');continue;}
      if(x||y){value=x||y;flow=x?'out':'in';}
    }
    if(value===null){issue('金额缺失、精度异常或格式无效');continue;}
    if(!value) {issue('金额为零，已跳过'); continue;}
    const directedRefund=isStatement&&/^(退款|退货|退费|消费冲正|冲正|退还)$/.test(norm(cell('direction')));
    const type=(mask(cell('type'))+(directedRefund?' 退款':'')).trim(),status=mask(cell('status'));
    let peer=mask(cell('peer')), desc=mask(cell('desc'));
    const method=mask(cell('method')),memo=mask(cell('memo'));
    if(!peer&&!desc&&!type) desc=sources[selected]+'交易';
    if(!flow) {
      if (cell('direction')&&cols.direction!=null) {issue('无法判断收支方向，已跳过');continue;}
      if(isStatement){
        sign=value<0?-1:1;
        flow=(cardType==='credit'?sign===1:sign===-1)?'out':'in';
      }else if(value<0||norm(cell('money')).startsWith('+'))flow=value<0?'out':'in';
      else if(/已关闭|交易关闭|失败|撤销/.test(status)) flow='neutral';
      else {issue('缺少收支方向，已跳过');continue;}
    }
    if(selected==='cmb'&&value<0&&flow==='in'){issue('负数金额与收入方向矛盾，已跳过');continue;}
    const balance=isStatement?amount(cell('balance')):null;
    const row={id:uuid(),source:selected,...date,cents:Math.abs(value),flow,peer,desc,method,type,status,
      trade:reference(cell('trade')),merchant:reference(cell('merchant')),memo:memo!==desc?memo:'',balance};
    if(isStatement)Object.assign(row,{issuer,cardType,cardTail,...(sign?{sign}:{})});
    rows.push(row);
  }
  if(!rows.length) throw Error(issues.length?`未读到可用交易。${issues[0].place}，${issues[0].reason}。`:'账单中没有交易明细。');
  const warnings=[];
  const intro=table.slice(0,header.index).map(row=>norm(row.join(' '))).join('\n');
  const declared=intro.match(/(?:^|\n)(?:全部交易|交易明细)?(?:共计|共|总计)[:：]?(\d{1,8})笔(?:记录|交易)?(?:\n|$)/);
  if(declared&&Number(declared[1])!==rows.length)
    warnings.push(`文件标有 ${declared[1]} 笔，实际读到 ${rows.length} 笔，请检查遗漏或异常行。`);
  if(guess&&guess!==selected&&!(isStatement&&['bank','cmb'].includes(guess))) warnings.push(`表头看起来来自${sources[guess]}，请确认选对了来源。`);
  if(isStatement&&selected==='cmb') {
    if(cols.money!=null&&cols.direction==null&&cols.expense==null&&cols.income==null&&rows.every(r=>r.flow==='in')) {
      warnings.push('金额均为正数，已按收入处理。请确认原表中支出是否带负号。');
    }
    const check=checkBalances(rows);
    if(check) warnings.push(check);
  }
  return {source:selected, rows, issues, warnings};
}

// CMB statements may be in chronological or reverse chronological order.
export function checkBalances(rows){
  let forward=0, reverse=0, compared=0;
  const signed=r=>(r.flow==='out'?-1:1)*r.cents;
  for(let i=1;i<rows.length;i++){
    const a=rows[i-1],b=rows[i];
    if(a.balance==null||b.balance==null) continue;
    compared++;
    if(b.balance-a.balance===signed(b)) forward++;
    if(a.balance-b.balance===signed(a)) reverse++;
  }
  const mismatch=compared-Math.max(forward,reverse);
  return mismatch?`有 ${mismatch} 处余额变化与相邻流水不符。请对照银行原件，检查漏行、金额正负或交易排序。`:'';
}

