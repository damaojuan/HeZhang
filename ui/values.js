// Money stays in integer fen. Dates stay on the statement's calendar, without a time zone conversion.
export const sources = {wx:'微信支付', ali:'支付宝', cmb:'招商银行', bank:'银行卡', manual:'手工记录'};
export const kinds = {expense:'支出', income:'收入', refund:'退款', transfer:'内部转账', ignore:'不计收支'};
export const categories = ['餐饮美食','交通出行','日用购物','居家住房','休闲娱乐','学习办公','医疗健康','通讯缴费','旅行住宿','人情往来','其他支出','工资薪金','其他收入','退款','内部转账','不计收支'];
export const pad = n => String(n).padStart(2,'0');
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
};
export const monthAdd = (month,n) => {
  const [y,m] = month.split('-').map(Number);
  const date = new Date(Date.UTC(y,m-1+n,1));
  return date.toISOString().slice(0,7);
};
export const periods={1:'单月',3:'近 3 个月',6:'近半年',12:'近一年'};
export function periodStart(month,span=1) {
  return month&&[3,6,12].includes(span)?monthAdd(month,1-span):month;
}
export function within(day,month,span=1){
  const m=day.slice(0,7);
  return !month||m>=periodStart(month,span)&&m<=month;
}
export const periodWord=m=>m.span>1?'本期':'本月';
export const dateIndex = day => Date.parse(day+'T00:00:00Z')/86400000;
export const timeSecs = t => t ? t.split(':').reduce((a,b)=>a*60+Number(b),0) : null;
export const uuid = () => crypto.randomUUID();
export const clean = v => String(v??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b\u200e\u200f\ufeff]/g,'').trim();
export const norm = v => clean(v).normalize('NFKC').replace(/\s/g,'');
export const label = v => {
  const t=clean(v);
  return /^[-/\\—]+$/.test(t)?'':t.replace(/\s+/g,' ').slice(0,450);
};
export const mask = v => label(v).replace(/(?<!\d)(\d{3})\d{4,}(\d{4})(?!\d)/g,'$1****$2');
export const showMoney = value => (value<0?'−':'')+'¥'+(Math.abs(value)/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
export const precise = value => (value<0?'-':'')+Math.trunc(Math.abs(value)/100)+'.'+pad(Math.abs(value)%100);
export const escapeText = value => String(value??'').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function amount(v) {
  let s=norm(v).replace(/^(?:人民币|CNY|RMB)/i,'').replace(/[¥￥元]/g,'').replace(/[−﹣–]/g,'-');
  if (/^\(.*\)$/.test(s)) s='-'+s.slice(1,-1);
  const hit=/^([-+]?)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2})0*)?$/.exec(s);
  if (!hit) return null;
  const magnitude=Number(hit[2].replace(/,/g,''))*100+Number((hit[3]||'').padEnd(2,'0'));
  return Number.isSafeInteger(magnitude)&&magnitude<=999999999999 ? (hit[1]==='-'?-magnitude:magnitude):null;
}
export function parseTime(v) {
  let text=norm(v);
  if (/^0\.\d+$/.test(text)) {
    const s=Math.round(Number(text)*86400);
    if(s>=86400) return '';
    return pad(Math.floor(s/3600))+':'+pad(Math.floor(s/60)%60)+':'+pad(s%60);
  }
  if (/^\d{5,6}$/.test(text)) text=text.padStart(6,'0').replace(/^(\d\d)(\d\d)(\d\d)$/,'$1:$2:$3');
  const m=/^(\d{1,2}):(\d\d)(?::(\d\d)(?:\.\d+)?)?$/.exec(text);
  return m&&+m[1]<24&&+m[2]<60&&+(m[3]||0)<60?pad(m[1])+':'+m[2]+':'+(m[3]||'00'):'';
}
export function dateTime(v,clock='') {
  const raw=clean(v).normalize('NFKC').replace(/^[`']/,'').trim();
  if(/^\d{5}(?:\.\d+)?$/.test(raw) && Number(raw)>=32874 && Number(raw)<73416) {
    const d=new Date(Date.UTC(1899,11,30)+Math.round(Number(raw)*86400)*1000).toISOString();
    return {day:d.slice(0,10),time:parseTime(clock)||(+raw%1?d.slice(11,19):'')};
  }
  const hit=raw.match(/^(\d{4})[-/.年]?(\d{1,2})[-/.月]?(\d{1,2})日?(?:[ T]+(\d{1,2}:\d\d(?::\d\d(?:\.\d+)?)?)Z?)?$/);
  if(!hit||+hit[1]<1990||+hit[1]>2100) return null;
  const day=hit[1]+'-'+pad(hit[2])+'-'+pad(hit[3]);
  const dt = new Date(day+'T00:00:00Z');
  if(!Number.isFinite(dt.getTime())||dt.toISOString().slice(0,10)!==day) return null;
  const time = parseTime(hit[4]||clock);
  if(hit[4]&&!time) return null;
  return {day,time};
}
export const sum = (items,fn=r=>r.cents) => {
  const total=items.reduce((a,row)=>a+fn(row),0);
  if(!Number.isSafeInteger(total)) throw Error('合计超出支持范围，请检查金额单位。');
  return total;
};

