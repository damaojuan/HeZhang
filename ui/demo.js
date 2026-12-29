import {emptyLedger} from './ledger.js';
import {pad,uuid,amount,monthAdd} from './values.js';

export const demoMonth='2026-11';
export function demoLedger() {
  const state=emptyLedger();
  const sources={wx:[],ali:[],cmb:[],bank:[]};
  const cash={id:uuid(),bank:'招商银行',nick:'工资卡',type:'debit',tail:'8866',archived:false};
  const daily={id:uuid(),bank:'中国建设银行',nick:'日常消费',type:'credit',tail:'3068',archived:false};
  const trip={id:uuid(),bank:'中国农业银行',nick:'出行卡',type:'debit',tail:'0120',archived:false};
  state.cards=[cash,daily,trip];
  function add(source,stamp,peer,cost,desc,method='',flow='out',type='',status='交易成功',merchant=''){
    const [day,time='']=stamp.split(' ');
    const r={id:uuid(),source,day,time,cents:amount(cost),peer,desc,flow,type,status,method,merchant,memo:'',balance:null,
      trade:'DEMO-'+source+'-'+String(1000+sources[source].length)};
    if(source==='cmb')r.cardId=cash.id;
    sources[source].push(r);
    return r;
  }
  const debit='招商银行储蓄卡(8866)';
  const linked=(source,stamp,peer,cost,desc,flow='out',type='商户消费',merchant='',status='支付成功')=>{
    const card=/高铁|运动馆|音乐厅/.test(peer)?trip:/百货|生鲜|家居|咖啡|超市/.test(peer)?daily:cash;
    const method=card===cash?debit:card.bank+(card.type==='credit'?'信用卡':'储蓄卡')+'('+card.tail+')';
    add(source,stamp,peer,cost,desc,method,flow,type,status,merchant);
    const r=add(card===cash?'cmb':'bank',stamp.slice(0,10),(source==='wx'?'财付通-':'支付宝-')+peer,cost,flow==='in'?'快捷退款':'快捷支付','',flow);
    r.cardId=card.id;
  };
  // All values and merchant names below are synthetic, generated in memory only.
  const data=[
    [1,'wx','晨光早餐',16.5,'早点'],[1,'ali','青山生鲜超市',137.4,'日用百货',1],
    [2,'ali','地铁出行',5.0,'乘车码'],[2,'wx','松果咖啡',24.5,'拿铁',1],
    [3,'wx','半日书店',98,'图书'],[3,'ali','北岸影院',72,'电影票'],
    [4,'ali','中国移动',100,'话费充值',1],[4,'wx','好食面馆',29,'牛肉面'],
    [5,'wx','一禾小馆',68,'双人午餐',1],[5,'ali','青山便利店',12.6,'日用品'],
    [6,'wx','悦动运动馆',268,'羽毛球场',1],[7,'ali','城市公交',4,'交通卡'],
    [8,'wx','南方家居',396,'台灯和桌垫',1],[8,'ali','松果咖啡',20,'手冲咖啡'],
    [9,'wx','小河食堂',38,'午餐'],[10,'wx','绿野鲜果',53.9,'水果',1],
    [10,'ali','微风洗衣',26,'洗衣服务'],[11,'ali','漫游百货',528,'冬衣',1],
    [12,'ali','滴滴出行',42,'快车'],[12,'wx','荷塘小馆',169,'餐饮美食',1],
    [13,'wx','地铁出行',4,'乘车'],[13,'cmb','小区便利店',4,'银联消费'],
    [14,'wx','青山生鲜超市',186.2,'日用百货',1],[15,'ali','春风大药房',87.6,'医药'],
    [16,'wx','松果咖啡',29,'摩卡'],[17,'ali','高铁出行',275,'铁路车票',1],
    [18,'wx','南山茶饮',14.8,'奶茶'],[18,'ali','地铁出行',4,'乘车码'],
    [19,'ali','远方书店',79.9,'图书',1],[19,'wx','晨光早餐',14,'烧卖'],
    [20,'wx','电力服务',178.2,'电费',1],[21,'wx','南山音乐厅',380,'音乐会',1],
    [22,'ali','青山便利店',34.8,'零食'],[22,'wx','桥头面馆',26,'午餐'],
    [23,'wx','悦动运动馆',85,'羽毛球场'],[24,'ali','生活超市',129.6,'日用百货',1],
    [25,'wx','山隐火锅',219,'聚餐',1],[26,'ali','地铁出行',6,'乘车码'],
    [27,'ali','城市公交',2,'乘车码'],[27,'wx','叁木花店',67,'购物'],
    [28,'wx','山谷咖啡',28,'拿铁',1],[29,'ali','青山生鲜超市',126.8,'蔬菜水果',1],
    [30,'wx','松果咖啡',22,'燕麦拿铁'],[30,'ali','地铁出行',5.5,'乘车码']
  ];
  for(const [i,[day,src,peer,value,desc,card]] of data.entries()){
    const stamp=demoMonth+'-'+pad(day)+' '+pad(8+i*7%13)+':'+pad(5+i*11%54)+':00';
    if(card) linked(src,stamp,peer,value,desc,'out','商户消费',peer==='漫游百货'?'SHOP-A':'',peer==='漫游百货'?'已退款(¥128.00)':'支付成功');
    else add(src,src==='cmb'?stamp.slice(0,10):stamp,peer,value,desc,src==='wx'?'零钱':src==='ali'?'余额':'');
  }
  linked('ali','2026-11-29 11:10:15','漫游百货',128,'退回一件商品','in','商品退款','SHOP-A','退款成功');
  linked('wx','2026-11-30 18:14:25','一禾小馆',68,'晚餐');
  linked('wx','2026-11-15 09:12:16','零钱',500,'充值到零钱','neutral','零钱充值');
  sources.cmb.at(-1).flow='out';
  add('cmb','2026-11-05','星河设计工作室',12500,'工资入账','','in');
  add('ali','2026-11-18 16:08:00','杂志社',650,'稿费','余额','in');
  add('cmb','2026-11-16','青禾公寓',1800,'房租代扣');
  add('wx','2026-11-27 19:15:20','小林',120,'周末聚会','零钱','out','转账');
  add('wx','2026-11-25 21:15:00','小乔',109.50,'火锅 AA','零钱','in','转账');
  add('wx','2026-11-23 11:20:12','拐角面包房',35,'餐饮美食','银行卡','out','商户消费');
  add('cmb','2026-11-23','财付通-拐角面包房',35,'快捷支付');
  for (const [i,sum] of [4760,5225,6710,3912,4500,5710,3982,6120,5450,4690,5719].entries()) {
    const m=monthAdd(demoMonth,i-11);
    add('cmb',m+'-05','星河设计工作室',12500,'工资入账','','in');
    add('cmb',m+'-16','青禾公寓',1800,'房租代扣');
    const labels=['日用百货','餐饮美食','影视娱乐','交通出行'];
    for(let j=0;j<4;j++) add(j%2?'ali':'wx',m+'-'+pad(j*6+4)+' 14:02:00',labels[j],(sum-1800)/4,labels[j],['中国建设银行信用卡(3068)','余额','零钱','中国农业银行储蓄卡(0120)'][j]);
  }
  for(const [source,rows] of Object.entries(sources)) state.batches.push({
    id:uuid(),source,rows,when:'2026-12-01T01:30:00.000Z',skipped:0,name:'演示数据',issues:[],issueCount:0,warnings:[]
  });
  return state;
}
