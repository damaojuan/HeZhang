import {cardKey,isBank,isCertain,isWallet,resolveCard} from './accounts.js';
import {today,uuid} from './values.js';
import {bounds,validDay,userPeriod,periodFits,dayAfter,mergePeriods,holes,periodDays,sharedDays} from './period.js';

// A bank statement is evidence for its account, never for the wallets that used it.
// Row anchors follow later card assignments without persisting another card number.
const wallet=source=>({source,key:source});
const bank=c=>({source:'bank',key:cardKey(c),card:c});
const eligible=r=>!!r&&!r.capture&&(isWallet(r)||isBank(r));
function accountReader(cards,edits={}){
  const cache=new Map();
  return r=>{
    if(isWallet(r))return wallet(r.source);
    const chosen=edits[r.id]?.cardId||r.cardId;
    const key=chosen||JSON.stringify([r.source,r.issuer,r.cardType,r.cardTail,r.method]);
    if(!cache.has(key)){
      const c=resolveCard(r,cards,chosen);
      cache.set(key,isCertain(c)?bank(c):{source:'bank',key:'',card:c});
    }
    return cache.get(key);
  };
}
function groups(rows,account){
  const parts=new Map();
  for(const row of rows){
    if(!eligible(row))continue;
    const a=account(row);
    if(!parts.has(a.key))parts.set(a.key,{...a,rows:[]});
    parts.get(a.key).rows.push(row);
  }
  return Array.from(parts.values());
}
export function filePeriod(file){
  const b=bounds(file.rows);
  const p=file.overridePeriod||file.period;
  return periodFits(p,b)?p:{...b,basis:'estimate'};
}
const fullEnd=p=>p.basis!=='estimate'&&!p.partial;
function summarize(parts,now){
  const union=mergePeriods(parts),gaps=holes(union);
  const last=union.at(-1)?.to||'';
  const atEnd=parts.filter(p=>p.to===last);
  const repeat=!!last&&(!atEnd.some(fullEnd)||last===now||last==='2100-12-31');
  const next=last?(repeat?last:dayAfter(last)):'';
  const total=spans=>spans.reduce((days,p)=>days+periodDays(p),0);
  const confirmed=parts.filter(p=>p.basis!=='estimate');
  const estimated=confirmed.length!==parts.length&&total(mergePeriods(confirmed))<total(union);
  return {union,gaps,last,next,repeat,estimated,
    uncertain:parts.some(p=>p.problem),days:total(gaps)};
}

// Old versions saved only the rows added to each batch. Infer their first and
// last day on demand, and never manufacture a continuous span across batches.
function history(ledger,now=today(),account=accountReader(ledger.cards||[],ledger.edits)){
  const byKey=new Map(),byRow=new Map(),unassigned=new Set();
  const add=(a,p)=>{
    if(!byKey.has(a.key))byKey.set(a.key,{key:a.key,source:a.source,card:a.card,parts:[]});
    if(p)byKey.get(a.key).parts.push(p);
  };
  add(wallet('wx'));add(wallet('ali'));
  for(const c of ledger.cards||[])if(!c.archived)add(bank(c));
  const main=new Map(),extra=[];
  for(const batch of ledger.batches){
    for(const g of groups(batch.rows,account)){
      const b=bounds(g.rows);
      const p={batchId:batch.id,name:batch.name,anchor:g.rows[0].id,bounds:b,...b,basis:'estimate',
        problem:!!(batch.issueCount||batch.warnings.length)};
      const ref={p,account:g};
      for(const r of g.rows)byRow.set(r.id,{p,account:g,day:r.day});
      if(!g.key){unassigned.add(batch.id);continue;}
      main.set(p.anchor,ref);
    }
  }
  for(const r of ledger.statementRanges||[]){
    const v=byRow.get(r.anchor);
    if(!v?.account.key||r.refs?.some(id=>byRow.get(id)?.account.key!==v.account.key))continue;
    if(r.extra)extra.push([v.account,{...r,batchId:v.p.batchId,name:v.p.name}]);
    else if(periodFits(r,v.p.bounds)){
      Object.assign(v.p,r);
      // The statement may start or end on a row already saved in a different
      // batch. Corrections cannot silently trim those duplicate days.
      for(const id of r.refs||[]){
        const d=byRow.get(id).day;
        if(d<v.p.bounds.from)v.p.bounds.from=d;
        if(d>v.p.bounds.to)v.p.bounds.to=d;
      }
    }
  }
  for(const {p,account:a} of main.values())add(a,p);
  for(const [a,p] of extra)add(a,p);
  for(const a of byKey.values()){
    a.parts.sort((x,y)=>y.to.localeCompare(x.to)||y.from.localeCompare(x.from));
    Object.assign(a,summarize(a.parts,now));
  }
  const list=[...byKey.values()].sort((a,b)=>Number(!!b.days)-Number(!!a.days));
  return {list,byKey,byRow,unassigned:unassigned.size};
}
export function coverageHistory(ledger,now=today()){
  const {list,byKey,unassigned}=history(ledger,now);
  return {list,byKey,unassigned};
}

function addedEvidence(existing,p){
  if(p.basis==='estimate')return false;
  const covers=existing.some(r=>r.from<=p.from&&r.to>=p.to&&r.basis!=='estimate'&&r.basis!=='quiet'&&
    (r.to>p.to||!r.partial||p.partial));
  if(covers)return false;
  const explicit=mergePeriods(existing.filter(r=>r.basis!=='estimate'&&r.basis!=='quiet'));
  const last=explicit.at(-1)?.to;
  return sharedDays(explicit,[p])<periodDays(p)||
    last===p.to&&!p.partial&&!existing.some(r=>r.to===last&&fullEnd(r)&&r.basis!=='quiet');
}

// Preserve original file spans before deduplication. No extra batches, raw
// files or copies of transactions are created for date-only improvements.
export function checkImport(original,preview){
  const account=accountReader(preview.ledger.cards||[],preview.ledger.edits),now=today();
  const before=history({...original,cards:preview.ledger.cards},now,account);
  const current=new Map(),pending=[],additions=[],incoming=new Map(),owners=new Map();
  let supplemental=0;
  for(const {batch} of preview.results)for(const row of batch.rows)owners.set(row.id,batch.id);
  for(const {file,batch,matched=new Map(),duplicateRows} of preview.results){
    const newIds=new Set(batch.rows.map(r=>r.id)),dups=new Set(duplicateRows.map(r=>r.id));
    const period=filePeriod(file);
    for(const g of groups(file.rows,account)){
      const p=period.basis==='estimate'?{...bounds(g.rows),basis:'estimate'}:period;
      const fresh=g.rows.filter(r=>newIds.has(r.id));
      const duplicate=g.rows.reduce((n,r)=>n+Number(dups.has(r.id)),0);
      const refs=new Map();
      for(const r of g.rows){
        const oldId=matched.get(r.id);
        if(!oldId)continue;
        const ref=before.byRow.get(oldId);
        const owner=ref?.p.batchId||owners.get(oldId);
        if(owner&&(!ref||ref.account.key===g.key)){
          const prior=refs.get(owner);
          if(!prior)refs.set(owner,{first:r.day,last:r.day,firstId:oldId,lastId:oldId});
          else if(r.day<prior.first){prior.first=r.day;prior.firstId=oldId;}
          else if(r.day>prior.last){prior.last=r.day;prior.lastId=oldId;}
        }
      }
      if(g.key){
        if(!current.has(g.key))current.set(g.key,{key:g.key,source:g.source,card:g.card,periods:[],duplicate:0});
        const item=current.get(g.key);
        item.periods.push(p);item.duplicate+=duplicate;
        if(!incoming.has(g.key))incoming.set(g.key,[]);
        for(const row of fresh)incoming.get(g.key).push(row.day);
      }else pending.push({source:'bank',key:'',card:g.card,periods:[p],duplicate,unassigned:true});
      const anchors=Array.from(refs.values()).flatMap(v=>v.firstId===v.lastId?[v.firstId]:[v.firstId,v.lastId]);
      const primary=fresh[0]?.id;
      const anchor=primary||anchors.shift();
      if(!anchor)continue;
      if(!primary){
        const existing=before.byKey.get(g.key)?.parts||[];
        const others=additions.filter(x=>x.key===g.key).map(x=>x.range);
        if(!g.key||batch.issueCount||!addedEvidence([...existing,...others],p))continue;
        supplemental++;
      }
      const range={anchor,from:p.from,to:p.to,basis:p.basis};
      if(p.partial)range.partial=true;
      if(!primary){range.extra=true;range.id=uuid();}
      if(anchors.length)range.refs=anchors;
      additions.push({key:g.key,range});
    }
  }
  const ranges=(original.statementRanges||[]).filter(p=>{
    if(p.basis!=='quiet')return true;
    const days=incoming.get(before.byRow.get(p.anchor)?.account.key);
    return !days?.some(d=>d>=p.from&&d<=p.to);
  });
  if(original.statementRanges||additions.length)
    preview.ledger.statementRanges=ranges.concat(additions.map(a=>a.range));
  const after=history(preview.ledger,now,account);
  const comparisons=[...current.values(),...pending].map(item=>{
    const old=before.byKey.get(item.key),next=after.byKey.get(item.key);
    const previous=mergePeriods((old?.parts||[]).filter(p=>p.basis!=='quiet'));
    const within=mergePeriods(item.periods);
    const closed=sharedDays(old?.gaps||[],next?.union||[]);
    const overlap=sharedDays(previous,within);
    const intra=item.periods.reduce((n,p)=>n+periodDays(p),0)-within.reduce((n,p)=>n+periodDays(p),0);
    return {...item,previous:old?.last||'',first:within[0].from,until:within.at(-1).to,
      spans:within,estimated:item.periods.some(p=>p.basis==='estimate')||!!old?.estimated,
      overlap,internal:intra>0,closed,gaps:next?.gaps||[],days:next?.days||0,uncertain:!!next?.uncertain};
  });
  return {comparisons,supplemental};
}

export function correctPeriod(ledger,anchor,from,to){
  const part=history(ledger).byRow.get(anchor)?.p;
  if(!part||part.anchor!==anchor)throw Error('找不到对应账单，请重新打开导入历史。');
  const period=userPeriod(from,to,part.bounds);
  const ranges=(ledger.statementRanges||[]).filter(r=>r.extra||r.anchor!==anchor);
  if(part.refs)period.refs=part.refs;
  return {...ledger,statementRanges:[...ranges,{anchor,...period}]};
}

export function confirmQuiet(ledger,key,from,to){
  const a=coverageHistory(ledger).byKey.get(key);
  if(!a?.gaps.some(p=>p.from===from&&p.to===to))throw Error('日期范围已变化，请重新核对。');
  const anchor=a.parts.find(p=>dayAfter(p.to)===from)?.anchor;
  const right=a.parts.find(p=>p.from===dayAfter(to))?.anchor;
  if(!anchor||!right)throw Error('请先核对相邻的原始账单。');
  const period={id:uuid(),anchor,from,to,basis:'quiet',extra:true,refs:[right]};
  return {...ledger,statementRanges:[...(ledger.statementRanges||[]),period]};
}
export function removeExtraPeriod(ledger,id){
  if(!ledger.statementRanges?.some(p=>p.extra&&p.id===id))throw Error('找不到该范围记录。');
  return {...ledger,statementRanges:ledger.statementRanges.filter(p=>p.id!==id)};
}

export function validatePeriods(ledger,rows){
  const list=ledger.statementRanges;
  if(list===undefined)return;
  const ok=test=>{if(!test)throw Error('账单日期范围无效，已停止操作，原账本保持不变。');};
  ok(Array.isArray(list)&&list.length<=200000);
  const seen=new Set(),fields=new Set(['anchor','from','to','basis','partial','extra','id','refs']);
  for(const r of list){
    ok(r&&typeof r==='object'&&!Array.isArray(r)&&Object.keys(r).every(k=>fields.has(k)));
    const row=rows.get(r.anchor);
    ok(eligible(row)&&validDay(r.from)&&validDay(r.to)&&r.from<=r.to);
    ok(['header','manual','estimate','quiet'].includes(r.basis));
    ok(r.partial===undefined||r.partial===true&&r.basis==='header');
    if(r.extra!==undefined)ok(r.extra===true&&typeof r.id==='string'&&/^[a-zA-Z0-9-]{1,60}$/.test(r.id));
    else ok(r.id===undefined&&r.basis!=='quiet');
    const key=r.extra?'extra:'+r.id:'primary:'+r.anchor;
    ok(!seen.has(key));seen.add(key);
    if(r.basis==='quiet')ok(row.day<r.from&&r.refs?.length===1);
    else ok(row.day>=r.from&&row.day<=r.to);
    if(r.refs!==undefined){
      ok(Array.isArray(r.refs)&&r.refs.length<=rows.size);
      for(const id of r.refs){
        const other=rows.get(id);
        ok(eligible(other)&&(row.source===other.source||isBank(row)&&isBank(other)));
        ok(r.basis==='quiet'?other.day>r.to:other.day>=r.from&&other.day<=r.to);
      }
    }
  }
}
