import {norm,amount,dateTime,parseTime,uuid,pad,today,precise,kinds,mask} from './values.js';

import {interpret} from './classify.js';
import {cardTypes,labelCard,resolveCard,readBank,readTail,readType} from './accounts.js';

// Windows OCR often returns the right-hand prices in a separate column, after
// all the left-hand names. Rebuild physical rows from bounding boxes first.
export function pictureLines({words=[]}){
  const lines=new Map();
  for(const token of words){
    if(!token.t||token.w<=0||token.h<=0)continue;
    const word={...token,t:norm(token.t)};
    if(!word.t)continue;
    if(!lines.has(word.line))lines.set(word.line,[]);
    lines.get(word.line).push(word);
  }
  const parts=[];
  for(const group of lines.values()){
    let run;
    const height=Math.max(...group.map(w=>w.h),1);
    for(const word of group.sort((a,b)=>a.x-b.x)){
      if(!run||word.x-run.right>height*1.38||Math.abs(word.y+word.h/2-(run.y+run.bottom)/2)>height*.82) {
        run={text:'',x:word.x,y:word.y,bottom:word.y+word.h,right:word.x};
        parts.push(run);
      }
      // A horizontal dash is sometimes recognized as a raised dot or the numeral 一.
      const text=/^[·•.一﹣—–−]$/.test(word.t)&&word.w>word.h*1.55?'-':word.t;
      run.text+=text;
      run.y=Math.min(run.y,word.y);run.bottom=Math.max(run.bottom,word.y+word.h);
      run.right=word.x+word.w;
    }
  }
  for(const p of parts){p.cy=(p.y+p.bottom)/2;p.h=p.bottom-p.y;}
  const rows=[];
  for(const p of parts.sort((a,b)=>a.cy-b.cy)){
    let r=rows.at(-1);
    if(!r||Math.abs(p.cy-r.cy)>Math.max(p.h,r.h)*.55){
      r={cy:p.cy,h:p.h,parts:[]};rows.push(r);
    }
    if(p.h>r.h){r.cy=p.cy;r.h=p.h;}
    r.parts.push(p);
  }
  return rows.map(r=>{
    const fields=r.parts.sort((a,b)=>a.x-b.x).map((p,n,a)=>{
      const prev=a[n-1];
      return (prev&&p.x-prev.right>Math.max(p.h,prev.h)*1.15?' ':'')+p.text;
    }).join('').split(' ').filter(Boolean);
    return {cy:r.cy,h:r.h,fields,text:fields.join(' ')};
  });
}

export const fundingChoices={'':'未显示','零钱':'微信零钱','零钱通':'零钱通','储蓄卡':'储蓄卡','信用卡':'信用卡','其他银行卡':'银行卡（卡种未知）'};
export const blankPictureRow=()=>({day:'',time:'',peer:'',cost:'',kind:'',method:'',notes:[]});
const registeredMethod=c=>c.bank+cardTypes[c.type]+'('+c.tail+')';
// Only offer a specific last-four selection for a card registered in this ledger.
function printedMethod(value) {
  const s=norm(value).replace(/^(?:支付方式|付款方式|收款方式|退款方式|退回至|支付渠道|付款渠道)[:：]?/,'');
  const bank=readBank(s),type=readType(s);
  if(!bank||!type||/余额|零钱|组合|多卡|[+&]/.test(s)||!/^[\u3400-\u9fff]{2,12}银行$/.test(bank))return '';
  return bank+cardTypes[type];
}
export function pictureMethods(cards=[],current=''){
  const known=Object.fromEntries(cards.filter(c=>!c.archived).map(c=>[registeredMethod(c),labelCard(c)]));
  const extra=current&&printedMethod(current)===current?{[current]:current}:{};
  return {...fundingChoices,...extra,...known};
}
function funding(text,cards){
  if(cards?.length){
    const match=resolveCard({source:'wx',method:text},cards);
    if(match?.id&&!match.archived&&!match.mixed)return registeredMethod(match);
  }
  const method=printedMethod(text);
  if(method&&readTail(text)&&cards?.some(c=>c.bank===readBank(text)&&c.type===readType(text)))return cardTypes[readType(text)];
  if(method)return method;
  if(/信用卡|贷记卡/.test(text))return '信用卡';
  if(/零钱通/.test(text))return '零钱通';
  if(/(支付方式|付款方式|退款方式|退回至|收款方式)[:：]?零钱/.test(text))return '零钱';
  if(/储蓄卡|借记卡/.test(text))return '储蓄卡';
  if(/银行卡/.test(text))return '其他银行卡';
  return '';
}
function readStamp(raw,year) {
  const text=norm(raw).replace(/[—–−]/g,'-');
  const match=/(?:((?:19|20)\d\d)[年./-])?(\d{1,2})(?:月|[-/])(\d{1,2})(?:日|号)?/u.exec(text);
  let hint='',day='',rest=text;
  if(match){
    const date=dateTime((match[1]||year)+'-'+pad(match[2])+'-'+pad(match[3]));
    day=date?.day||'';
    if(!match[1])hint='年份按 '+year+' 年补全';
    rest=text.slice(match.index+match[0].length);
  }
  const clock=/(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(rest);
  let time=clock?parseTime(clock[0]):'';
  if(time&&/下午|晚上/.test(rest)&&+clock[1]<12) time=pad(+clock[1]+12)+time.slice(2);
  if(time&&/凌晨|上午/.test(rest)&&+clock[1]===12) time='00'+time.slice(2);
  return {day,time,hint,hasDate:!!match||/今天|昨天|前天/.test(text)};
}
const totalLabel=/(?:合计|总计|结余|总额|本月|日均|月度|共\d+笔|总支出|总收入|收支统计|可用余额|当前余额|累计|账单统计|预算|收入[¥:\s]*\d.*支出|支出[¥:\s]*\d.*收入|已支出|已收入|剩余|本周|今日支出|本日|全部账单|月账单)/;
function readPrice(line) {
  const full=norm(line.text);
  const dailyTotal=/^(?:(?:19|20)\d\d[年./-])?(?:\d{1,2}[月/-]\d{1,2}[日号]?|今天|昨天|前天)(?:(?:星期|周)[一二三四五六日天])?(?:收入|支出|收|支|共|结余)[:¥+\-\d]/.test(full);
  if(dailyTotal||totalLabel.test(full)||/^(?:\d{4}年)?(?:\d{1,2}月)?(?:收入|支出|收|支|余额)[:¥+\-\d]/.test(full)||
    /(?:商品原价|订单金额|优惠|手续费减免|原价|服务费减免|交易单号|商户单号|待支付|交易关闭|交易失败|支付失败|已撤销|已取消|支付时间|交易时间|付款时间)/.test(full))return null;
  // Be conservative: don't turn dates, order IDs, percentages or header totals
  // into money. A price needs two decimal digits, or an explicit currency sign.
  for(let j=line.fields.length-1;j>=0;j--){
    const part=line.fields[j].replace(/[﹣−—–]/g,'-');
    if(/(?:19|20)\d{2}[.年/-]\d{1,2}[.月/-]\d{1,2}/.test(part)) continue;
    const hit=/(¥)?([+\-十一])?(¥)?((?:\d{1,3}(?:,\d{3})+|\d{1,9})[.,·。•](?:\d{2})|\d{1,9})(?:元)?$/.exec(part);
    if(!hit)continue;
    const prefix=part.slice(0,hit.index);
    if(/[\d.:/,]$/.test(prefix)||/[\d]月$/.test(prefix))continue;
    const signed=hit[2]||'';
    const currency=!!(hit[1]||hit[3]||part.endsWith('元'));
    if(!currency&&!/[.,·。•]/.test(hit[4]))continue;
    if(!signed&&!currency&&prefix&&!/支出|收入|金额|支付|退款|实付/.test(prefix))continue;
    const digits=hit[4].replace(/[.,·。•](\d\d)$/,'.$1');
    const cents=amount(digits);
    if(!cents||cents<=0)continue;
    const label=[...line.fields.slice(0,j),prefix].join(' ').trim();
    let kind='';
    if(signed==='-'||signed==='一'||/支出|实付/.test(label))kind='expense';
    else if(signed==='+'||signed==='十'||/收入/.test(label))kind='income';
    if(kind!=='expense'&&/退款|退回|退费/.test(label))kind='refund';
    const notes=[];
    if(!kind)notes.push('请选收支方向');
    if(/[一十]/.test(signed)||/[·。•]|,\d{2}$/.test(hit[4]))notes.push('请复核符号和小数点');
    return {cost:precise(cents),kind,label,notes};
  }
  return null;
}
function titleOf(raw){
  let t=norm(raw)
    .replace(/^(?:收款方|付款方|交易对方|商户名称|商户全称|交易商户|商家名称|商品说明)[:：]?/,'')
    .replace(/(?:\d{4}[年./-])?\d{1,2}[月/-]\d{1,2}[日号]?/g,'')
    .replace(/(?:上午|下午|凌晨|晚上)?\d{1,2}:\d\d(?::\d\d)?/g,'')
    .replace(/今天|昨天|前天|星期[一二三四五六日天]|周[一二三四五六日天]/g,'')
    .replace(/^[<>|·•:._\-\s]+|[<>|·•:._\-\s]+$/g,'');
  if(!t||totalLabel.test(t)||/^(微信支付|微信记账本|微信|支付成功|交易成功|已支付|已退款|退款成功|详情|账单详情|交易详情|全部|全部类型|账单|收入|支出|金额|支付金额|实付|交易金额|总金额|支付时间|交易时间|支付方式|付款方式|当前状态|交易状态|退款方式|支付凭证|支付有优惠|记一笔|分类|常见问题|交易单号|商户单号|零钱|零钱通|备注|账单服务|商户单号|支付单号|收款方|付款方|商品|返回)[:：]?$/.test(t))return '';
  if(/(?:状态|单号|支付方式|付款方式|银行卡|储蓄卡|信用卡|收款方式|退款方式|付款时间|收款时间|交易时间|支付时间|到账时间|支付凭证|交易订单|年\d{1,2}月)|^\d{1,2}月$|^\d+$/.test(t))return '';
  if(!/[A-Za-z\u4e00-\u9fff]/.test(t))return '';
  return mask(t.replace(/^[/|]+/,'')).slice(0,100);
}
export function pictureDraft(picture,anchor=today().slice(0,7),cards=[]){
  const lines=pictureLines(picture);
  let year=anchor.slice(0,4);
  for(const line of lines) {
    const yyyy=norm(line.text).match(/(?:19|20)\d\d(?=年|\D\d{1,2}[-/.])/);
    if(yyyy)year=yyyy[0];
    line.stamp=readStamp(line.text,year);
    line.price=readPrice(line);
  }
  const hits=lines.map((l,i)=>l.price?i:-1).filter(i=>i>=0);
  if(hits.length>70) throw Error('画面里的笔数过多，请按日期分几次截取。');
  const rows=hits.map((index,n)=>{
    const line=lines[index], p=line.price;
    const before=lines.slice((hits[n-1]??-1)+1,index).reverse();
    const after=lines.slice(index+1,hits[n+1]??lines.length);
    const sameBlock=l=>Math.abs(l.cy-line.cy)<Math.max(l.h,line.h)*3.5;
    const below=after.filter(sameBlock);
    const above=before.filter(sameBlock);
    const single=hits.length===1;
    const detail=single?lines.filter(l=>/(?:交易|付款|支付|到账|退款|收款)时间/.test(l.text)):[];
    const header=lines.slice(0,index).reverse().find(l=>
      (l.stamp.hasDate&&!l.stamp.time&&!l.price)||/^(?:\d{4}年)?\d{1,2}月$/.test(norm(l.text)));
    const next=below.find(l=>l.stamp.hasDate&&l.stamp.time);
    const near=[...detail,line,...(next?[next]:[]),...(header?[header]:[]),...below,...above,...(single?after:[])];
    const dated=near.find(l=>l.stamp.hasDate);
    const day=dated?.stamp.day||'';
    const time=dated?.stamp.time||[line,...detail,...below].find(l=>l.stamp.time)?.stamp.time||'';
    const notes=p.notes.slice();
    if(dated?.stamp.hint&&day)notes.push(dated.stamp.hint);
    if(!day)notes.push('请补全交易日期');
    let peer=titleOf(p.label);
    if(!peer) {
      const named=single?lines.filter(l=>/^(?:收款方|付款方|商家名称|商户名称|商户全称|交易对方)/.test(l.text)):[];
      const options=[...named,...above,...below];
      peer=options.map(l=>titleOf(l.text)).find(Boolean)||'';
      if(peer)notes.push('商户来自相邻行');
    }
    if(!peer)notes.push('请补全交易对方');
    if(/[\/|]/.test(p.label))notes.push('请复核商户名');
    const relevant=single?lines:[line,...below.filter(l=>!l.price&&!l.stamp.hasDate)];
    const method=funding(norm(relevant.filter(l=>!l.price&&
      /支付方式|付款方式|收款方式|退款方式|退回至|支付渠道|付款渠道|^(?:[\u3400-\u9fff]{2,10}银行|[\u3400-\u9fff]{1,4}行)?(?:储蓄卡|信用卡|借记卡)/.test(norm(l.text))).map(r=>r.text).join('')),cards);
    let kind=p.kind;
    const status=norm(relevant.map(l=>l.text).join(''));
    if(kind==='income'&&/退款成功|退款到账|已退回|退款时间/.test(status))kind='refund';
    if(kind&&kind!=='refund'&&interpret({type:peer,peer,source:'wx',method,flow:kind==='income'?'in':'out'}).kind==='transfer'){
      kind='transfer';notes.push('疑似本人资金划转');
    }
    if(/已关闭|付款失败|支付失败|交易失败|已取消|已撤销|等待付款|待收款|退款处理中|等待到账/.test(status))kind='ignore';
    if(/已退款|已退回|部分退款|退款中|已关闭|失败|已取消|已撤销|待收款|处理中|等待到账/.test(status))notes.push('请确认交易状态');
    return {day,time,peer,cost:p.cost,kind,method,notes};
  });
  return {preview:picture.preview,rows:rows.length?rows:[blankPictureRow()],count:rows.length};
}
export function pictureFile(entries,cards=[]) {
  if(!entries.length||entries.length>70)throw Error('请核对后保留 1 至 70 笔交易。');
  const rows=entries.map((draft,i)=>{
    const day=dateTime(draft.day)?.day;
    const peer=mask(draft.peer).slice(0,100),cents=amount(draft.cost);
    const time=parseTime(draft.time),kind=draft.kind;
    const reason=msg=>{throw Error('第 '+(i+1)+' 笔'+msg);};
    if(!day||day!==draft.day)reason('请填写有效日期。');
    if(draft.time&&!time)reason('请核对时间。');
    if(!peer)reason('请填写交易对方。');
    if(!cents||cents<=0||!/^(\d{1,10})(?:\.\d{1,2})?$/.test(norm(draft.cost)))reason('请填写正数金额，最多两位小数。');
    if(!Object.hasOwn(kinds,kind))reason('请选择收支方向。');
    if(!Object.hasOwn(pictureMethods(cards,draft.method),draft.method))reason('请选择付款方式。');
    let flow=['income','refund'].includes(kind)?'in':kind==='ignore'?'neutral':'out';
    if(kind==='transfer')flow=interpret({type:peer,peer,source:'wx',method:draft.method,flow}).flow;
    return {id:uuid(),source:'wx',day,time,cents,peer,flow,
      preset:kind,capture:true,method:draft.method,type:'微信画面 · '+kinds[kind],status:'',desc:'',memo:'',trade:'',merchant:'',balance:null};
  });
  return {source:'wx',name:'微信账单画面',rows,issues:[],warnings:[]};
}
