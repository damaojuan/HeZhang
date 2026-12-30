import {emptyLedger,stageImports,validate} from '../ui/ledger.js';
import {buildPreview} from '../ui/bank-import.js';
import {coverageHistory} from '../ui/coverage.js';
import {summarize,reconcile} from '../ui/match.js';
import {uuid,pad} from '../ui/values.js';
import assert from 'node:assert/strict';
let seed=991,expected=0,count=0;
const rand=()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed;};
const sets={wx:[],ali:[],cmb:[]};
for (let m=1;m<=12;m++){
  for(let n=0;n<640;n++) {
    const source=n%2?'wx':'ali',card=n%4!==1;
    const cents=100+n*350+rand()%350;
    const row={id:uuid(),source,cents,day:'2026-'+pad(m)+'-'+pad(1+n%27),time:'19:52:00',peer:'商店'+n,trade:uuid(),status:'交易成功',type:'商户消费',method:card?'招商银行(1234)':'零钱',flow:'out',desc:'购物',memo:'',merchant:'',balance:null};
    sets[source].push(row);
    expected+=cents;
    if(card){count++;sets.cmb.push({...row,id:uuid(),trade:'',source:'cmb',peer:(source==='wx'?'财付通-':'支付宝-')+row.peer,desc:'快捷支付',method:'',time:''});}
  }
}
const files=Object.entries(sets).map(([source,rows])=>({source,name:'模拟',rows,issues:[],warnings:[]}));
console.time('load, match and total');
const state=validate(stageImports(emptyLedger(),files).ledger);
const book=reconcile(state),all=summarize(book);
console.timeEnd('load, match and total');
assert.equal(all.links.length,count);
assert.equal(all.net,expected);
assert.equal(all.reviewCount,0);
assert.equal(all.net,Array.from({length:12},(_,m)=>summarize(book,'2026-'+pad(m+1)).net).reduce((a,b)=>a+b,0));
console.time('duplicate imports');
assert.equal(stageImports(state,files.reverse()).batches.length,0);
console.timeEnd('duplicate imports');
console.time('check imported dates');
const repeated=buildPreview(state,files);
assert.equal(repeated.batches.length,0);
assert.equal(repeated.continuity.comparisons.reduce((n,x)=>n+x.duplicate,0),all.rows.length);
assert.equal(repeated.continuity.comparisons.filter(x=>x.overlap>0).length,2);
assert.equal(coverageHistory(repeated.ledger).unassigned,1);
assert.equal(repeated.continuity.supplemental,0);
console.timeEnd('check imported dates');
console.log({size:Buffer.byteLength(JSON.stringify(state)),raw:all.rows.length,links:all.links.length,count:all.entries.length,expectedTotalFen:expected});

