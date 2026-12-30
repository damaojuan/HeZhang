// Import UI state is kept out of the saved ledger. Recompute all directions
// and all duplicate keys from the original rows when the target card changes.
import {isBank,isWallet,hintFor,matchesCard,resolveCard,cardKey,CMB} from './accounts.js';
import {checkBalances} from './parse.js';
import {checkImport} from './coverage.js';
import {stageImports} from './ledger.js';
import {reconcile,summarize} from './match.js';
import {interpret} from './classify.js';

function walletSummary(file,cards){
  const groups=new Map();
  for(const row of file.rows){
    const a=resolveCard(row,cards);
    if(!a?.tail)continue;
    const key=a.key+'-'+a.tail;
    if(!groups.has(key))groups.set(key,{...a,count:0});
    groups.get(key).count++;
  }
  return Array.from(groups.values()).sort((a,b)=>b.count-a.count);
}
export function prepareFile(file,cards=[],choices={}){
  if(!isBank(file))return {...file,groups:[],detected:isWallet(file)?walletSummary(file,cards):[]};
  const groups=new Map(),warnings=[...file.warnings];
  const rows=file.rows.map(row=>{
    const hint=hintFor(row,cards);
    const key=JSON.stringify([hint.bank,hint.type,hint.tail]);
    if(!groups.has(key)){
      const eligible=cards.filter(c=>matchesCard(hint,c)&&(!c.archived||hint.tail));
      const decision=choices[row.id]||{};
      const chosen=decision.id!==undefined?decision.id:file.presetCard||'';
      const auto=!!hint.tail&&eligible.length===1&&decision.id===undefined&&!chosen;
      const id=auto?eligible[0].id:chosen;
      const card=eligible.find(c=>c.id===id);
      const mismatch=!!id&&!card;
      // Old CMB debit books without a registry remain importable. A generic
      // bank sheet must be assigned before it can affect the ledger.
      const legacy=file.source==='cmb'&&!file.presetCard&&eligible.length===0&&!mismatch;
      const required=!card&&!legacy;
      const credit=(card?.type||hint.type)==='credit';
      const remembered=file.source==='bank'&&card?.positiveExpense!==undefined&&decision.positive===undefined;
      const positive=file.source==='cmb'?false:decision.positive??card?.positiveExpense??credit;
      groups.set(key,{key:row.id,hint,eligible,card,auto,mismatch,required,legacy,credit,positive,remembered,rows:[],signed:false});
    }
    const g=groups.get(key);
    const {sign,...next}=row;
    if(g.card)next.cardId=g.card.id;
    if(sign){
      g.signed=file.source==='bank';
      if(g.credit)next.signOnly=true;
      next.flow=((sign>0)===g.positive)?'out':'in';
    }
    if(g.card) {
      next.issuer=g.card.bank;
      next.cardType=g.card.type;
      next.cardTail=g.card.tail;
    }
    g.rows.push(next);
    return next;
  });
  for(const g of groups.values()){
    if(g.signed&&g.credit)g.confirmSign='信用卡账单缺少明确收支方向，请对照原件确认消费的正负号和预览金额。';
    if(g.signed&&!g.credit&&file.source!=='cmb'&&g.rows.every(r=>r.flow==='in'))
      g.confirmSign='本组全部为入账，请核对金额正负号。';
    if(file.source!=='cmb'&&!g.credit){
      const check=checkBalances(g.rows);
      if(check)warnings.push(check);
    }
    g.payments=0;g.refunds=0;g.transfers=0;g.incomes=0;g.unclear=0;
    for(const r of g.rows){
      const {kind,attention}=interpret(r);
      if(kind==='income')g.incomes+=r.cents;
      if(kind==='ignore'&&attention)g.unclear++;
      if(kind==='expense')g.payments+=r.cents;
      if(kind==='refund')g.refunds+=r.cents;
      if(kind==='transfer')g.transfers++;
    }
  }
  return {...file,rows,groups:[...groups.values()],warnings:[...new Set(warnings)],detected:[]};
}
export function buildPreview(ledger,originals,errors=[],decisions={},bindings={},cards=ledger.cards||[]){
  const prepared=originals.map(f=>prepareFile(f,cards,bindings));
  const preview=stageImports({...ledger,cards},prepared,decisions);
  const simulated=reconcile(preview.ledger);
  const openGroups=prepared.flatMap(f=>f.groups).filter(g=>g.required).length;
  preview.unresolved+=openGroups;
  // A file can use a non-standard convention. Only remember it for
  // cards with new, signed rows, and never change defaults in the draft.
  const signs=new Map();
  for(const {batch,file} of preview.results){
    const added=new Set(batch.rows.map(r=>r.id));
    for(const g of file.groups){
      if(!g.signed||g.legacy||!g.card||!g.rows.some(r=>added.has(r.id)))continue;
      if(!signs.has(g.card.id))signs.set(g.card.id,new Set());
      signs.get(g.card.id).add(g.positive);
    }
  }
  preview.ledger.cards=cards.map(c=>signs.get(c.id)?.size===1?{...c,positiveExpense:[...signs.get(c.id)][0]}:c);
  const continuity=checkImport(ledger,preview);
  return {...preview,bindings,originals,errors,openGroups,cards,continuity,
    summary:{links:simulated.links.length,review:summarize(simulated,'').reviewCount}};
}
export function rebuildPreview(ledger,preview,options={}){
  return buildPreview(ledger,options.originals??preview.originals,preview.errors,options.decisions??preview.decisions,
    options.bindings??preview.bindings,options.cards??preview.cards);
}
