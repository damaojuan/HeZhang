import {isBank,isCmbDebit} from './accounts.js';
import {norm,kinds} from './values.js';

const tags = [
 ['餐饮美食', /餐饮|美食|餐厅|外卖|饭店|食堂|咖啡|茶饮|奶茶|面馆|小馆|早餐|午餐|晚餐|聚餐|面包|小吃|火锅|汉堡|瑞幸|肯德基|麦当劳|烧烤|烘焙|果茶|西餐|甜品|披萨/],
 ['交通出行', /交通|出行|公交|地铁|客运|乘车|打车|出租车|停车|加油|滴滴|骑行|单车|高铁|铁路|12306|长途汽车|通行费|轻轨|网约车/],
 ['通讯缴费', /话费|宽带|中国移动|中国电信|中国联通|流量包|通讯|手机充值|网络费/],
 ['居家住房', /租房|房租|物业|水费|电费|供电|水电|燃气|家装|公寓|住房|房屋|家具|维修/],
 ['医疗健康', /医疗|药房|健康|医院|门诊|药店|诊所|医药|医保|体检|牙科/],
 ['学习办公', /学习|办公|教育|课程|培训|学费|图书|书店|书城|文具|教材|考试|打印|订阅/],
 ['休闲娱乐', /娱乐|游戏|影视|电影|音乐|演出|运动|健身|羽毛球|游泳|球馆|KTV|剧场|乐园|会员/],
 ['旅行住宿', /旅行|酒店|宾馆|民宿|旅游|住宿|机票|航空|景区/],
 ['人情往来', /红包|人情|转账|礼金|礼物|亲友|群收款|收付款|转给/],
 ['日用购物', /购物|百货|超市|商城|电商|淘宝|天猫|京东|拼多多|生鲜|便利店|家居|服饰|鞋帽|服装|美妆|衣服|数码|快递|菜场|水果/],
];
export function textOf(r) {
  return norm([r.type,r.peer,r.desc,r.memo].filter(Boolean).join('|'));
}
export function suggestedCategory(r,kind) {
  const text=textOf(r);
  if(kind==='income') return /薪资|工资|薪金|奖金|薪酬/.test(text)?'工资薪金':'其他收入';
  if(kind!=='expense') return kinds[kind];
  if(r.presetCategory) return r.presetCategory;
  const byType=tags.find(([,test])=>test.test(norm(r.type)));
  return byType?.[0]||tags.find(([,test])=>test.test(text))?.[0]||'其他支出';
}
// 招行的“朝朝宝转出”在活期流水中通常是入账。按业务摘要识别本金划转，
// 不用正负号推断收入，也不因普通消费的对手或备注提到产品就排除消费。
function chaoBaoActivity(r) {
  const [type,desc,peer,memo]=[r.type,r.desc,r.peer,r.memo].map(s=>norm(s).replace(/[-—_·:()【】/]/g,''));
  const summary=[type,desc].filter(Boolean).join('|');
  const movement=/转入|转出|存入|取出|申购|赎回|快赎|购买|买入|卖出|划入|划出|自动归集|再投资|收益转存/;
  const direct=[desc,type].some(t=>/^(?:招商银行|招行|一卡通|理财|投资)?朝朝宝/.test(t)&&movement.test(t));
  if(!direct&&/快捷支付|微信支付|财付通|支付宝|银联消费|网联支付|刷卡|商户消费|扫码付|POS消费|跨行|他行|汇款/i.test(summary))return '';
  // 备注可以补足分栏的业务名称，但不能把一笔普通转账变成理财划转。
  const productPeer=/^(?:招商银行|招行|招银理财)?朝朝宝(?:转入|转出|申购|赎回)?$/.test(peer);
  const investment=/理财|投资|申购|赎回/.test(summary)||/^(?:投资|理财|招银理财)$/.test(peer);
  if(!summary.includes('朝朝宝')&&!productPeer&&!(investment&&memo.includes('朝朝宝')))return '';
  const details=[summary,productPeer?peer:'',memo].join('|');
  if(/手续费|服务费|管理费|托管费|赎回费|申购费/.test(details)&&!/免手续费|手续费减免/.test(details))
    return r.flow==='out'?'expense':'';
  if(/收益|分红|利息|结息|派息|红利/.test(details)&&!/再投资|收益转存/.test(details))
    return r.flow==='in'?'income':'';
  if(movement.test(details))return 'transfer';
  return '';
}

// A confirmed reimbursement in a pre-1.2.1 ledger is an explicit decision.
// Keep its original direction until the user removes that link.
export function resolvedKind(row,info,edit,allocated=false) {
  if(edit?.kind)return edit.kind;
  if(allocated&&info.kind==='transfer'&&info.chaoBao==='transfer'&&['in','out'].includes(row.flow))
    return row.flow==='in'?'income':'expense';
  return info.kind;
}
export function interpret(r) {
  const text=textOf(r),status=norm(r.status),type=norm(r.type);
  const movement=text.replace(/[-—_·:()]/g,'');
  const credit=isBank(r)&&(r.cardType==='credit'||r.funding?.type==='credit');
  const chaoBao=isBank(r)&&(r.source==='cmb'||isCmbDebit(r.funding)||r.issuer==='招商银行'&&!credit)&&movement.includes('朝朝宝')?chaoBaoActivity(r):'';
  const creditFee=/(手续费|服务费|违约金|利息支出|还款利息|透支利息|分期利息|年费|滞纳金)/.test(movement)&&!/免手续费|免年费|已减免|手续费减免/.test(movement);
  let kind,why='',attention='',flow=r.flow;
  if(r.capture) {
    return {kind:r.preset,category:suggestedCategory(r,r.preset),why:'微信账单画面，已人工核对',attention:'',flow:r.flow};
  } else if(r.source==='manual'){
    kind=r.preset;
    why='手工记录';
  } else if(/已关闭|交易关闭|付款失败|支付失败|交易失败|未支付|等待付款|待支付|等待付款方|等待对方确认|已取消|已撤销|交易取消|付款已撤回|转账已过期|已全额退回且未扣款/.test(status)){
    kind='ignore';why='未完成的交易';
  } else if(r.flow!=='out'&&/退款失败|退款关闭|退款中|退款处理中|等待收款|待收款|待入账|等待到账/.test(status)) {
    kind='ignore';why='尚未确认到账';
  } else if(chaoBao) {
    kind=chaoBao;
    why=kind==='transfer'?'招行活期与朝朝宝之间的划转，不计收支':kind==='income'?'朝朝宝单列收益，计入收入':'朝朝宝单列费用，计入支出';
  } else if(r.flow==='out'&&creditFee&&(credit||/还信用卡|信用卡.*还款|贷记卡还款/.test(movement))) {
    kind='expense';why='信用卡单独列出的费用';
  } else if((isBank(r)||r.source==='wx'||r.source==='ali')&&
    (/还信用卡|信用卡(?:自动|预约|跨行|自助|转账)?还款|贷记卡还款|信用卡还贷|还款至信用卡/.test(movement)||
      credit&&/还款|自动还贷|自扣还款|还入款|还款入账|自动扣缴|REPAYMENT|PAYMENTRECEIVED/i.test(movement))&&
      !creditFee){
    kind='transfer';why='信用卡还款，消费已按原付款入账';
  } else if(r.flow==='in'&&credit&&/撤销|冲正|退款|退回|退货|退费|冲账|消费冲还|REFUND|REVERSAL/i.test(movement)){
    kind='refund';why='信用卡退款或冲正，抵减到账期支出';
  } else if(r.flow!=='out' && (/退款|退货|退回|撤单返款|消费冲正|退费|退票|原路返还|原路退还/.test(text)||/退款成功|已退款|已退回/.test(status))&&!/退款失败|退款关闭|退款中/.test(status)) {
    kind='refund';flow='in';why='退款到账，抵减当月支出';
  } else if(credit&&r.flow==='in'&&r.signOnly&&!/工资|薪资|收入|奖金|利息|返现|奖励|补贴|分红|结息|返利|收益/.test(movement)) {
    kind='ignore';why='信用卡入账用途未标明';attention='请确认这笔信用卡入账是退款、还款还是收入';
  } else if(/(提现|转账|还款|赎回|充值)(服务费|手续费)|手续费|提现费用/.test(type+'|'+r.desc)&&r.flow!=='in'&&!/免手续费/.test(text)) {
    kind='expense';flow='out';why='单独收取的费用';
  } else if(/零钱充值|零钱提现|零钱通(转入|转出|充值|提现)|余额(宝)?(充值|提现|自动转入|转入|转出)|充值到(余额|零钱)|充值普通充值|普通提现|提现到(账|银行卡)|提现实时提现|信用卡(自动)?还款|还信用卡|花呗(自动)?还款|归还花呗|本人(账户|同名)转账|本人互转|同行同名转账|自有账户互转|银证转账|理财(产品)?(申购|赎回|购买)|基金(申购|赎回|买入|卖出)|理财通(转入|转出)|现金管理转入|ATM(取款|存款)|自助取款|现金取款|现金存入|银行卡转入零钱|银行卡转入余额|转账到本人银行卡/.test(movement)||/^(提现|银行卡转入零钱|还款-信用卡还款|余额宝转入)$/.test(type)) {
    kind='transfer';why='资金划转，默认不计收支';
    if(!['in','out'].includes(flow)) flow=/提现|赎回|卖出|转出至银行卡|现金存入/.test(movement)?'in':'out';
    // Use the bank-side direction of a wallet cash-in / cash-out for matching.
    if(!isBank(r)){
      if(/提现|余额宝转出至银行卡/.test(movement))flow='in';
      if(/零钱充值|余额充值|充值到(余额|零钱)|银行卡转入零钱/.test(movement))flow='out';
    }
    if(/转账到银行卡/.test(type)) attention='请确认是否转到自己的账户';
  } else if(r.flow==='neutral') {
    kind='ignore';why='平台标为不计收支';
    if(!/不计|理财|余额宝|转入|转出/.test(text)) attention='平台未标明收支方向';
    if(/转账到银行卡|转账给/.test(text)) attention='请确认转账是否计入收支';
  } else {
    kind=r.flow==='in'?'income':'expense';why=kind==='income'?'实际入账':'实际付款';
    if(/转账|转帐|转汇|汇款|转入|转出|借款|还款|借贷|代付|取现|存现|自助存款/.test(text)&&!/工资|薪资|薪金|报销|房租|利息|手续费|代付服务费/.test(text)) attention='请确认这笔往来是否应计入收支';
    if(r.flow==='out'&&/退款|已退回|已退还|已退票/.test(status)) attention='原付款有退款标记，请核对退款到账记录';
  }
  const funding=fundingMethod(r.method);
  const mixed=/组合支付|组合付款|[+]|与.*共同支付/.test(funding)||
    funding.split('&').filter(part=>/银行|储蓄卡|信用卡|借记卡|零钱|余额|花呗|白条|亲属卡|储值卡/.test(part)).length>1;
  if(kind==='expense'&&mixed) attention='存在多种付款方式，请核对银行卡实际扣款，避免重复';
  if(chaoBao!=='transfer'&&/等待收款|等待到账|处理中|进行中|待入账|待确认|待收款|退款中/.test(status)) attention='此笔状态尚未确定，请对照最新账单';
  if(kind==='transfer'&&chaoBao!=='transfer'&&/花呗还款/.test(text)) attention='还款已排除，请确认原消费已经入账';
  return {kind,category:suggestedCategory(r,kind),why,attention,flow,chaoBao};
}
export function bankChannel(bank) {
  const t=textOf(bank)+'|'+norm(bank.method);
  if(/支付宝|ALIPAY|蚂蚁支付/i.test(t)) return 'ali';
  if(/微信|财付通|WECHATPAY|TENPAY/i.test(t)) return 'wx';
  return '';
}
// Remove discount-only labels, never a second source of money. The
// matching engine still requires the exact debit amount, down to the fen.
export function fundingMethod(method){
  const m=norm(method);
  if(!/[+&]/.test(m))return m;
  const parts=m.split(/[+&]/);
  const accounts=parts.filter(s=>!/券|优惠|红包|折扣|立减|满减|积分|补贴|抵用|奖励/.test(s)||
    /零钱|余额|储蓄卡|借记卡|信用卡|亲属卡|花呗|白条|分期|银行卡|储值卡|账户/.test(s));
  return accounts.length===1&&accounts[0]?accounts[0]:m;
}
export function walletFunding(wallet) {
  const m=fundingMethod(wallet.method);
  if(/组合支付|组合付款|[+&]/.test(m)) return 'other';
  if(/信用卡|贷记卡|招行信用|花呗|白条|借呗|亲属卡|零钱通|支付宝余额|余额宝|亲情卡|组合支付|分期/.test(m)||/^(零钱|余额|账户余额|储值卡|红包|其他银行卡)/.test(m)) return 'other';
  if(/招商银行|招行|CMB|一卡通/i.test(m)) return 'cmb';
  if(/^(银行卡|借记卡|银行储蓄卡|储蓄卡|银行卡支付)(\(\d{4}\))?$/.test(m)) return 'unknown';
  if(/银行|农行|中行|工行|建行|交行|储蓄银行|云闪付/.test(m)) return 'other';
  return 'unknown';
}

