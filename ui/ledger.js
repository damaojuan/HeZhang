import {uuid, mask, norm, dateTime, kinds, categories, sources, parseTime} from './values.js';
import {isBank,resolveCard,verifyFunding,attachCards,sameCard,isCmbDebit,cardTypes,hintFor} from './accounts.js';
import {mayPair} from './match.js';
import {validatePeriods} from './coverage.js';
import {checkCombined,combinedContains,removeCombined} from './combined.js';
import {checkAllocations,isAllocated} from './reimburse.js';

export const emptyLedger=()=>({version:1,cards:[],batches:[],edits:{},linked:[],separate:[],reimbursements:[],combined:[]});
const keyPart=s=>norm(s).toLowerCase();
function rowKeys(r,cards) {
  const a=isBank(r)&&resolveCard(r,cards);
  const root=[isBank(r)?'bank':r.source,r.day,r.flow,r.cents];
  if(a)root.push(a.bank,a.type,a.tail);
  const keys=[];
  if(r.trade) keys.push(JSON.stringify([...root,'id',r.trade]));
  if(isBank(r)&&r.balance!=null) keys.push(JSON.stringify([...root,'balance',r.balance]));
  keys.push(JSON.stringify([...root,'text',r.time,keyPart(r.type),keyPart(r.peer),keyPart(r.desc),keyPart(r.method)]));
  return keys;
}
function compatible(a,b){
  if(a.trade&&b.trade) return a.trade===b.trade;
  if(isBank(a)&&a.balance!=null&&b.balance!=null) return a.balance===b.balance;
  return true;
}

// Supplement only the funding method of a screen entry explicitly matched
// by its owner. Never replace a named card, a wallet balance or a mixed payment.
function statementCard(capture,method){
  if(!capture.capture||capture.source!=='wx'||!['','储蓄卡','信用卡','其他银行卡'].includes(capture.method))return '';
  const c=hintFor({source:'wx',method});
  if(!c?.bank||!c.type||!c.tail||c.mixed||!/^[\u3400-\u9fff]{2,12}银行$/.test(c.bank))return '';
  const kind=cardTypes[c.type];
  if(capture.method&&capture.method!=='其他银行卡'&&capture.method!==kind)return '';
  return c.bank+kind+'('+c.tail+')';
}

// Match the nth occurrence to the nth prior one. In particular, two identical
// no-ID purchases in a single bank statement must not collapse to one.
export function stageImports(ledger,parsed,decisions={}) {
  const seen=new Map(), byValue=new Map(), withScreen=new Map(), conflicts=[];
  const scope=r=>r.day+'|'+r.flow+'|'+r.cents;
  // A newly identified CMB account may overlap an older import which did
  // not carry the card number. Keep this separate from normal idempotent
  // imports, and ask once per affected batch and card, never once per day.
  const legacyIndex=new Map(),legacyOverlaps=new Map();
  const evidence=new Map();
  const protectedRows=new Set([...ledger.linked,...ledger.separate].map(pair=>pair[0]));
  for(const group of ledger.combined||[])for(const part of group.orders)protectedRows.add(part.id);
  const legacyKey=r=>JSON.stringify([scope(r),r.time,keyPart(r.peer),keyPart(r.desc),keyPart(r.type)]);
  function remember(map,r) {
    const k=scope(r);
    if(!map.has(k))map.set(k,[]);
    map.get(k).push(r);
  }
  const index=row=>{
    if(row.source==='wx'&&row.flow!=='neutral'){
      remember(byValue,row);
      if(row.capture)remember(withScreen,row);
    }
    for(const k of rowKeys(row,ledger.cards)){
      if(!seen.has(k)) seen.set(k,[]);
      seen.get(k).push(row);
    }
  };
  for(const b of ledger.batches){
    if(b.source==='manual')continue;
    b.rows.forEach(index);
    if(b.source==='cmb')for(const r of b.rows){
      if(r.cardId||r.cardTail||resolveCard(r,ledger.cards)?.tail)continue;
      const key=legacyKey(r);
      if(!legacyIndex.has(key))legacyIndex.set(key,[]);
      legacyIndex.get(key).push({r,b});
    }
  }
  const results=[];
  for(const file of parsed) {
    const taken=new Set(),matched=new Map(),newRows=[],duplicateRows=[],freshKeys=new Set(),warnings=[...file.warnings];
    let changed=0;
    for(const r of file.rows) {
      const keys=rowKeys(r,ledger.cards);
      let old;
      for(const k of keys) {
        old=seen.get(k)?.find(o=>!taken.has(o.id)&&compatible(o,r));
        if(old) break;
      }
      // A screen has no order number. Let the owner explicitly disambiguate
      // same-day, same-direction, same-value overlaps with complete exports.
      if(old?.capture && !old.time && r.capture) old=null;
      let explicit=false;
      if(!old&&r.source==='wx'&&r.flow!=='neutral'){
        const pool=(r.capture?byValue:withScreen).get(scope(r))||[];
        const matches=pool.filter(a=>!taken.has(a.id));
        if(matches.length){
          const pick=decisions[r.id];
          const prior=matches.find(a=>a.id===pick);
          const choice=prior?.id||(pick==='keep'?'keep':'');
          conflicts.push({incoming:r,matches,choice});
          if(prior){
            old=prior;explicit=true;
            if(prior.capture&&!r.capture&&!prior.statementMethod&&!ledger.edits[prior.id]?.cardId&&!protectedRows.has(prior.id)){
              const method=statementCard(prior,r.method);
              const previous=evidence.get(prior.id);
              // Different exports disagreeing about the same screen entry
              // cannot supply reliable funding information.
              evidence.set(prior.id,previous===undefined||previous===method?method:'');
            }
          }
        }
      }
      if(!old&&legacyIndex.size&&isBank(r)){
        const candidate=legacyIndex.get(legacyKey(r))?.find(x=>!taken.has(x.r.id)&&compatible(x.r,r));
        const fund=candidate&&resolveCard(r,ledger.cards);
        if(candidate&&fund?.tail&&isCmbDebit(fund)){
          const key='prior-'+file.rows[0].id+'-'+candidate.b.id+'-'+fund.tail;
          if(!legacyOverlaps.has(key))legacyOverlaps.set(key,{key,name:candidate.b.name,tail:fund.tail,rows:[],
            choice:['skip','keep'].includes(decisions[key])?decisions[key]:''});
          const group=legacyOverlaps.get(key);
          group.rows.push(r);
          taken.add(candidate.r.id);
          if(group.choice==='skip'){old=candidate.r;explicit=true;}
        }
      }
      const reliableKey=r.trade||isBank(r)&&r.balance!=null?keys[0]:null;
      if(old){
        if(!explicit && old.status!==r.status) changed++;
        taken.add(old.id);matched.set(r.id,old.id);duplicateRows.push(r);
      } else if(reliableKey&&freshKeys.has(reliableKey)&&r.trade&&r.flow==='out') {
        duplicateRows.push(r);
      } else {
        newRows.push(r);
      }
      if(reliableKey) freshKeys.add(reliableKey);
    }
    if(changed) warnings.push(`${changed} 笔重复流水的状态发生变化。保留原记录，请核对原付款和新到账的退款。`);
    newRows.forEach(index);
    const batch={id:uuid(),source:file.source,when:new Date().toISOString(),name:mask(file.name)||sources[file.source],
      rows:newRows,skipped:duplicateRows.length,issues:file.issues.slice(0,200),issueCount:file.issues.length,warnings};
    results.push({batch,file,duplicateRows,matched});
  }
  const batches=results.map(r=>r.batch).filter(b=>b.rows.length);
  const legacy=Array.from(legacyOverlaps.values());
  const supplemented=[];
  const all=ledger.batches.concat(batches);
  const updated=!evidence.size?all:all.map(b=>{
    if(b.source!=='wx'||!b.rows.some(r=>evidence.get(r.id)))return b;
    return {...b,rows:b.rows.map(r=>{
      const statementMethod=evidence.get(r.id);
      if(!statementMethod)return r;
      supplemented.push({id:r.id,day:r.day,statementMethod});
      return {...r,statementMethod};
    })};
  });
  return {results,batches,conflicts,legacy,decisions,supplemented,unresolved:[...conflicts,...legacy].filter(c=>!c.choice).length,ledger:{...ledger,batches:updated}};
}

export function addManual(ledger,{day,time,cents,peer,kind,category,note,cardId=''},existing='') {
  const id=existing||uuid();
  const row={id,source:'manual',day,time,cents,peer,flow:['refund','income'].includes(kind)?'in':'out',
    type:'手动录入',desc:'',status:'',method:'',memo:'',trade:'',merchant:'',balance:null,preset:kind,presetCategory:category};
  const batch={id:uuid(),source:'manual',when:new Date().toISOString(),name:'手工记录',rows:[row],skipped:0,issues:[],issueCount:0,warnings:[]};
  const edit={kind,category,note,checked:true,...(cardId?{cardId}:{})};
  if(existing&&!ledger.batches.some(b=>b.source==='manual'&&b.rows[0].id===existing))throw Error('找不到原手工记录。');
  const batches=existing?ledger.batches.map(b=>b.source==='manual'&&b.rows[0].id===existing?{...b,rows:[row]}:b):[...ledger.batches,batch];
  return {...ledger,batches,edits:{...ledger.edits,[id]:edit}};
}
export function withoutBatch(ledger,batchId) {
  const gone=new Set(ledger.batches.find(b=>b.id===batchId)?.rows.map(r=>r.id));
  const edits=Object.fromEntries(Object.entries(ledger.edits).filter(([id])=>!gone.has(id)));
  const keep=pair=>!pair.some(p=>gone.has(p));
  const reimbursements=(ledger.reimbursements||[]).filter(x=>!gone.has(x.expense)&&!gone.has(x.receipt));
  const combined=(ledger.combined||[]).filter(g=>!gone.has(g.bank)&&!g.orders.some(p=>gone.has(p.id)));
  const next={...ledger,combined,batches:ledger.batches.filter(b=>b.id!==batchId),linked:ledger.linked.filter(keep),separate:ledger.separate.filter(keep),edits,reimbursements};
  // If an earlier import supplied duplicate rows, its removal invalidates
  // the larger statement's original span. Fall back to the surviving rows.
  if(ledger.statementRanges)next.statementRanges=ledger.statementRanges.filter(p=>!gone.has(p.anchor)&&!p.refs?.some(id=>gone.has(id)));
  return next;
}
export function decide(ledger,walletId,bankId,action) {
  const pair=[walletId,bankId],different=([w,b])=>w!==walletId||b!==bankId;
  const separate=ledger.separate.filter(different),linked=ledger.linked.filter(different);
  if(action==='join') {
    if(pair.some(id=>combinedContains(ledger,id)))throw Error('这笔流水已合并多笔订单，请先撤销整组合并。');
    if(isAllocated(ledger,bankId))throw Error('该银行流水已有垫付关联，请先解除关联，再与平台付款合并。');
    if(linked.some(([w,b])=>w===walletId||b===bankId)) throw Error('已有其他对应关系，请先拆分。');
    linked.push(pair);
  } else if(action==='apart') separate.push(pair);
  else if(action!=='reset') throw Error('无法识别操作。');
  return {...ledger,linked,separate};
}
// All edges in an unordered group are plausible. Mark them together so
// the next reconciliation cannot silently rematch the same bank postings.
export function splitGroup(ledger,group) {
  if(group?.combined)return removeCombined(ledger,group.combined.bank);
  if(!group||!group.wallets.length||group.wallets.length!==group.banks.length)throw Error('该组账单已变化。');
  const pairs=group.wallets.flatMap(w=>group.banks.map(b=>[w.id,b.id]));
  return {...ledger,separate:[...ledger.separate,...pairs]};
}
export function setEdit(ledger,id,edit) {
  if(edit?.kind&&edit.kind!=='expense'&&combinedContains(ledger,id))throw Error('这笔支出已合并多笔订单。要改变收支类型，请先撤销整组合并。');
  const edits={...ledger.edits};
  if(edit) edits[id]=edit;
  else delete edits[id];
  return {...ledger,edits};
}

const isText=(t,len=600)=>typeof t==='string'&&t.length<=len;
const isId=t=>isText(t,60)&&/^[a-zA-Z0-9-]{1,60}$/.test(t);
const record=o=>o&&typeof o==='object'&&!Array.isArray(o);
const validKind=k=>Object.hasOwn(kinds,k);
const ensure=ok=>{if(!ok) throw Error('账本数据结构或金额有误，已停止操作，原账本保持不变。');};
export function validate(ledger) {
  ensure(record(ledger)&&ledger.version===1&&Array.isArray(ledger.batches)&&record(ledger.edits)&&Array.isArray(ledger.linked)&&Array.isArray(ledger.separate));
  const rows=new Map(),ids=new Set();
  let total=0;
  for(const b of ledger.batches) {
    ensure(record(b)&&isId(b.id)&&!ids.has(b.id)&&Object.hasOwn(sources,b.source)&&isText(b.name)&&isText(b.when,40)&&Number.isFinite(Date.parse(b.when)));
    ensure(Array.isArray(b.rows)&&b.rows.length>0&&Number.isSafeInteger(b.skipped)&&b.skipped>=0);
    ensure(Array.isArray(b.warnings)&&b.warnings.every(t=>isText(t,1000))&&Number.isSafeInteger(b.issueCount)&&b.issueCount>=0);
    ensure(Array.isArray(b.issues)&&b.issues.every(i=>record(i)&&isText(i.place)&&isText(i.reason)));
    ids.add(b.id);
    for (const r of b.rows) {
      ensure(record(r)&&isId(r.id)&&!rows.has(r.id)&&r.source===b.source&&isText(r.day,10)&&dateTime(r.day)?.day===r.day);
      ensure(isText(r.time,8)&&(!r.time||parseTime(r.time)===r.time)&&['in','out','neutral'].includes(r.flow));
      ensure(Number.isSafeInteger(r.cents)&&r.cents>0&&r.cents<=999999999999&&(r.balance===null||Number.isSafeInteger(r.balance)));
      for(const key of ['type','status','peer','desc','method','memo','trade','merchant']) ensure(isText(r[key]));
      if(b.source==='manual') ensure(validKind(r.preset)&&categories.includes(r.presetCategory)&&b.rows.length===1);
      if(r.signOnly!==undefined)ensure(isBank(r)&&r.cardType==='credit'&&r.signOnly===true);
      if(r.capture!==undefined) ensure(r.capture===true&&b.source==='wx'&&validKind(r.preset)&&r.trade==='');
      if(r.statementMethod!==undefined)ensure(isText(r.statementMethod,48)&&!!r.statementMethod&&statementCard(r,r.statementMethod)===r.statementMethod);
      total+=r.cents;
      rows.set(r.id,r);
    }
  }
  ensure(Number.isSafeInteger(total)&&rows.size<=150000);
  for(const [id,e] of Object.entries(ledger.edits)) {
    ensure(rows.has(id)&&record(e)&&(!e.kind||validKind(e.kind))&&(!e.category||categories.includes(e.category))&&isText(e.note??'')&&typeof e.checked==='boolean');
  }
  verifyFunding(ledger,rows);
  validatePeriods(ledger,rows);
  const assigned=ledger.linked.length||ledger.combined?.length?
    new Map(attachCards(ledger,Array.from(rows.values())).map(r=>[r.id,r])):rows;
  const occupied=new Set(),pairs=new Set();
  for(const list of [ledger.linked,ledger.separate]) {
    for(const p of list) {
      ensure(Array.isArray(p)&&p.length===2&&p.every(id=>rows.has(id))&&!pairs.has(p.join('_')));
      const [w,b]=p.map(id=>rows.get(id));
      ensure(isBank(b)&&mayPair(w,b));
      pairs.add(p.join('_'));
      if(list===ledger.linked){
        if((w.cardId||b.cardId||ledger.edits[w.id]?.cardId||ledger.edits[b.id]?.cardId)&&!sameCard(assigned.get(w.id),assigned.get(b.id)))
          throw Error('已合并的流水属于不同银行卡，请先撤销这笔合并。');
        ensure(p.every(id=>!occupied.has(id)));
        p.forEach(id=>occupied.add(id));
      }
    }
  }
  checkAllocations(ledger,rows);
  checkCombined(ledger,assigned,occupied);
  return ledger;
}

