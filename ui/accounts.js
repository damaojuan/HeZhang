import {norm,uuid,clean} from './values.js';

export const isBank=r=>r?.source==='cmb'||r?.source==='bank';
export const isWallet=r=>r?.source==='wx'||r?.source==='ali';
export const CMB='招商银行';
export const cardTypes={debit:'储蓄卡',credit:'信用卡'};
const aliases={
  招商银行:['招行','CMB'],中国工商银行:['工商银行','工行','ICBC'],中国建设银行:['建设银行','建行','CCB'],
  中国农业银行:['农业银行','农行','ABC'],中国银行:['中行','BOC'],交通银行:['交行','BOCOM'],
  中国邮政储蓄银行:['邮政储蓄银行','邮储银行','邮政储蓄','邮储','PSBC'],
  中信银行:['中信','CITIC'],浦发银行:['上海浦东发展银行','浦东发展银行','浦发','SPDB'],
  中国民生银行:['民生银行','民生'],中国光大银行:['光大银行','光大'],平安银行:['平安银行','平安'],
  兴业银行:['兴业','CIB'],广发银行:['广东发展银行','广发'],华夏银行:['华夏'],
  北京银行:[],上海银行:[],南京银行:[],宁波银行:[],杭州银行:[],江苏银行:[],浙商银行:[],北京农商银行:['北京农村商业银行'],
  上海农商银行:['上海农村商业银行'],深圳农商银行:['深圳农村商业银行'],网商银行:[],微众银行:[]
};
export const banks=Object.keys(aliases).sort((a,b)=>a.localeCompare(b,'zh-CN'));
const terms=Object.entries(aliases).flatMap(([k,list])=>[k,...list].map(x=>[x,k])).sort((a,b)=>b[0].length-a[0].length);
const cleanBank=s=>norm(s).replace(/股份有限公司/g,'').replace(/有限责任公司/g,'');
export function canonicalBank(value){
  const s=cleanBank(value);
  return terms.find(([key])=>s.toUpperCase()===key)?.[1]||s;
}
// Only pass own account fields (never payees, free-form memos or references).
export function readBank(value,custom=[]){
  const s=cleanBank(value).toUpperCase();
  if(!s)return '';
  const named=custom.find(c=>c.bank&&s.startsWith(c.bank.toUpperCase()));
  if(named)return named.bank;
  for(const [key,bank] of terms){
    const pos=s.indexOf(key);
    if(pos<0)continue;
    if(/^[A-Z]+$/.test(key)&&(/[A-Z]/.test(s[pos-1]||'')||/[A-Z]/.test(s[pos+key.length]||'')))continue;
    if(key.length===2&&pos>0&&!/[\/每、:()&+_-]/.test(s[pos-1]))continue;
    return bank;
  }
  const found=s.match(/(?:^|[(:+&、_-])([\u3400-\u9fff]{2,10}银行)/)?.[1]||'';
  if(found&&!/^(?:其他|开户|付款|发卡|收款|转账|对方|本方|本人|我的|个人|通用|选择|全部|未指定|未识别|电子|手机|网上|多个|不同|本地|所有|多张|储蓄卡|信用卡|借记卡|个人网上|个人电子|个人手机|个人网银|借记卡交易|人民币|默认|未知)银行$/.test(found))return found;
  return /^一卡通(?:储蓄卡|借记卡)?(?:\(?\d{4}\)?)?$/.test(s)?CMB:'';
}
export const readType=value=>/信用卡|贷记卡|信用账户|信用账户还款|CREDIT/i.test(norm(value))?'credit':
  /借记卡|储蓄卡|一卡通|DEBIT/i.test(norm(value))?'debit':'';
export function readTail(value,ownColumn=false){
  const s=norm(value).replace(/[\s-]/g,'');
  if(!s||/^\d+(?:\.\d+)?E[+-]?\d+$/i.test(s))return '';
  if(ownColumn&&/^(?:['`"]|=")?(?:\d{0,15}[*xX•·#]{2,}|\d{8,15})?\d{4}"?$/.test(s))
    return s.replace(/\D/g,'').slice(-4);
  const matched=s.match(/(?:尾号|后四位|后4位|末四位|末4位|卡号|账号|帳号|账户号|银行卡号|卡末四码|卡尾)[为:（(]*[\d*xX•·#]*?(\d{4})(?![\d*xX•·#])/);
  if(matched)return matched[1];
  if(ownColumn||/卡|银行|一卡通|招行|工行|建行|农行|交行|中行|CMB|ICBC|CCB/i.test(s)){
    const m=s.match(/(?:[(*xX•·#]|借记卡|储蓄卡|信用卡|贷记卡|银行卡|一卡通)(?:\d{8,15})?(\d{4})(?=\)|$|[&+\/])/);
    if(m)return m[1];
  }
  return '';
}
export const cardKey=c=>c?.id?'card-'+c.id:c?.bank&&c.tail?'known-'+encodeURIComponent(c.bank)+'-'+(c.type||'any')+'-'+c.tail:
  'unassigned-'+encodeURIComponent(c?.bank||'')+'-'+(c?.type||'any');
export const labelCard=c=>[c.nick||'',c.bank||(!c.nick?'银行卡':''),cardTypes[c.type]||'',c.tail?'尾号 '+c.tail:'未分卡'].filter(Boolean).join(' · ');
export const compactName=c=>[c?.nick||c?.bank||'银行卡',c?.tail?'· '+c.tail:''].filter(Boolean).join(' ');
export const matchesCard=(hint,c)=>(!hint.bank||hint.bank===c.bank)&&(!hint.tail||hint.tail===c.tail)&&(!hint.type||hint.type===c.type);
export function hintFor(row,cards=[]){
  if(isBank(row)){
    const legacy=row.source==='cmb';
    return {bank:row.issuer||(legacy?CMB:readBank(row.method,cards)),type:row.cardType||(legacy?'debit':readType(row.method)),
      tail:row.cardTail||readTail(row.method),mixed:false};
  }
  if(!isWallet(row))return null;
  const m=norm(row.statementMethod||row.method);
  const bank=readBank(m,cards),type=readType(m),tail=readTail(m);
  if(!bank&&!tail&&!type&&!/^(?:银行卡|其他银行卡|银行快捷支付)$/.test(m))return null;
  if(!bank&&!tail&&/亲属卡|公交|城市一卡通|储值卡|预付卡|商家卡/.test(m))return null;
  const other=/零钱|余额|花呗|白条|储值卡|亲属卡|亲情卡|组合支付|组合付款|共同支付|分期付款|联合支付|多种方式|混合支付|多卡/.test(m);
  const mixed=other||/[+&]/.test(m)&&m.split(/[+&]/).filter(p=>!/优惠|折扣|券|红包|积分|抵用|满减|立减|补贴|奖励/.test(p)||/银行|储蓄卡|信用卡|借记卡/.test(p)).length>1;
  return {bank,type,tail,mixed};
}
export function resolveCard(row,cards=[],override=''){
  const hint=hintFor(row,cards);
  const id=override||row.cardId;
  const chosen=id&&cards.find(c=>c.id===id);
  if(chosen)return {...chosen,key:cardKey(chosen),mixed:!!hint?.mixed,via:'chosen'};
  if(!hint)return null;
  const candidates=hint.tail?cards.filter(c=>matchesCard(hint,c)):[];
  if(candidates.length===1){
    const c=candidates[0];
    return {...c,key:cardKey(c),mixed:hint.mixed,via:'tail'};
  }
  const collision=candidates.length>1;
  const identified=hint.bank&&hint.tail&&!collision;
  return {...hint,key:cardKey(hint),collision,via:identified?'detected':'unknown'};
}
export function sameAccount(a,b){
  if(!a||!b)return true;
  return !(a.id&&b.id&&a.id!==b.id||a.tail&&b.tail&&a.tail!==b.tail||
    a.bank&&b.bank&&a.bank!==b.bank||a.type&&b.type&&a.type!==b.type);
}
export const sameCard=(a,b)=>sameAccount(a.funding||hintFor(a),b.funding||hintFor(b));
export const isCmbDebit=account=>account?.bank===CMB&&account.type!=='credit';
export const isCertain=c=>!!(c&&(c.id||c.bank&&c.tail&&!c.collision));
export function effectiveCard(row,other){
  const a=row.funding,b=other?.funding;
  if(!b)return a||null;
  if(!a||b.id||!a.id&&!a.tail)return b;
  return a;
}
export function attachCards(state,raw){
  const cards=state.cards||[];
  const cache=new Map();
  return raw.map(row=>{
    const r=row.statementMethod?{...row,method:row.statementMethod,capturedMethod:row.method}:row;
    const override=state.edits[r.id]?.cardId;
    const key=JSON.stringify([r.source,r.method,r.issuer,r.cardType,r.cardTail,r.cardId,override]);
    if(!cache.has(key))cache.set(key,resolveCard(r,cards,override));
    const funding=cache.get(key);
    return funding?{...r,funding}:r;
  });
}
function validName(value,max){
  return typeof value==='string'&&value.length<=max&&!/[\u0000-\u001f<>]|(?:\d[\s\-]*){8}/.test(value.normalize('NFKC'));
}
export function validateCards(cards=[]){
  if(!Array.isArray(cards))throw Error('银行卡列表格式不正确。');
  const ids=new Set(),fingerprints=new Set();
  for(const c of cards){
    if(!c||typeof c.id!=='string'||!/^[a-zA-Z0-9-]{1,60}$/.test(c.id)||ids.has(c.id)||!validName(c.bank,30)||!c.bank.trim()||
       canonicalBank(c.bank)!==c.bank||!validName(c.nick,20)||!['credit','debit'].includes(c.type)||
       typeof c.tail!=='string'||!/^\d{4}$/.test(c.tail)||typeof c.archived!=='boolean'||c.positiveExpense!==undefined&&typeof c.positiveExpense!=='boolean')throw Error('请检查银行、卡种、名称和四位尾号，只填写尾号。');
    const key=[c.bank,c.type,c.tail].join('|');
    if(fingerprints.has(key))throw Error('同一银行、卡种和尾号的卡已经存在，请查看现有或已停用的卡。');
    fingerprints.add(key);ids.add(c.id);
  }
  return ids;
}
export function saveCard(state,input,id=''){
  const cards=state.cards||[],old=cards.find(c=>c.id===id);
  if(id&&!old)throw Error('找不到这张卡。');
  const value={id:id||uuid(),bank:canonicalBank(input.bank),tail:norm(input.tail),type:input.type,nick:clean(input.nick),archived:!!old?.archived};
  if(old?.positiveExpense!==undefined&&value.type===old.type&&value.bank===old.bank&&value.tail===old.tail)value.positiveExpense=old.positiveExpense;
  if(old&&cardInUse(state,id)&&(value.bank!==old.bank||value.type!==old.type||value.tail!==old.tail))
    throw Error('已有流水关联这张卡。可以修改别名，换卡请新增并停用旧卡。');
  const list=old?cards.map(c=>c===old?value:c):[...cards,value];
  validateCards(list);
  return {...state,cards:list};
}
export function cardInUse(state,id){
  return state.batches.some(b=>b.rows.some(r=>r.cardId===id||state.edits[r.id]?.cardId===id));
}
export function changeCard(state,id,action){
  const old=state.cards?.find(c=>c.id===id);
  if(!old)throw Error('找不到这张卡。');
  if(action==='remove'&&cardInUse(state,id))throw Error('已有流水使用该卡。可停用以保留历史记录。');
  return {...state,cards:action==='remove'?state.cards.filter(c=>c!==old):state.cards.map(c=>c===old?{...c,archived:!c.archived}:c)};
}
export function bindBatch(state,id,cardId){
  const batch=state.batches.find(b=>b.id===id),card=state.cards?.find(c=>c.id===cardId);
  if(!batch||!isBank(batch)||cardId&&!card)throw Error('请先选择银行账单和对应的卡。');
  const rows=batch.rows.map(r=>{
    if(card&&!matchesCard(hintFor(r,state.cards),card))throw Error('银行、卡种或尾号与原流水不符。');
    if(r.cardId&&r.cardId!==cardId)throw Error('已有明确归属的银行卡流水无法整批更改。');
    return {...r,cardId:card?.id||''};
  });
  return {...state,batches:state.batches.map(b=>b===batch?{...b,rows}:b)};
}
export function verifyFunding(state,rows){
  const ids=validateCards(state.cards);
  for(const r of rows.values()){
    const edit=state.edits[r.id],id=edit?.cardId||r.cardId;
    if(r.issuer!==undefined&&(!isBank(r)||!validName(r.issuer,30))||
        r.cardType!==undefined&&(!isBank(r)||!['','credit','debit'].includes(r.cardType))||
        r.cardTail!==undefined&&(!isBank(r)||typeof r.cardTail!=='string'||!/^(\d{4})?$/.test(r.cardTail))||
        r.cardId!==undefined&&(typeof r.cardId!=='string'||!isBank(r)&&r.source!=='manual')||
        edit?.cardId!==undefined&&typeof edit.cardId!=='string')
      throw Error('银行卡标记无效，原账本保持不变。');
    if(!id)continue;
    const hint=hintFor(r,state.cards);
    if(!ids.has(id)||hint&&!matchesCard(hint,state.cards.find(c=>c.id===id)))throw Error('付款卡与流水中的银行、卡种或尾号不符。');
  }
}
