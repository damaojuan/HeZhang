// Pass a tiny, synthetic encrypted backup to the isolated native --check.
import {randomUUID} from 'node:crypto';
import {addManual,emptyLedger} from '../ui/ledger.js';
import {encryptCopy} from '../ui/storage.js';

export async function backupFixture(encode=encryptCopy){
  const password=randomUUID();
  const ledger=addManual(emptyLedger(),{day:'2030-01-03',time:'12:00:00',cents:1100,
    peer:'合账本自检书店',kind:'expense',category:'其他支出',note:'迁移演练'});
  return JSON.stringify({contents:await encode(ledger,password),password});
}

// Neither a copied statement nor a tracked PDF. The CJK face deliberately
// needs the reader's packaged UniGB and Adobe-GB1 maps (no embedded ToUnicode).
export function cmbPdfFixture(){
  const ascii=value=>Buffer.from(value,'ascii');
  const hex=s=>Buffer.from(s,'utf16le').swap16().toString('hex');
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [6 0 R 8 0 R] /Count 2 >>',
    '<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H /DescendantFonts [4 0 R] >>',
    '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 4 >> /FontDescriptor 10 0 R /DW 1000 >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
  ];
  const accountPages=[
    [['2030-02-04','CNY','-26.38','100.00','快捷支付','花店'],
     ['2030-02-05','CNY','20.00','120.00','朝朝宝转出','投资']],
    [['2030-02-06','CNY','+12.38','132.38','商户退款','花店']]
  ];
  for(const [page,rows] of accountPages.entries()){
    const content=[];
    const write=(x,y,s,pt=10)=>{
      const latin=/^[A-Za-z0-9.+,-]+$/.test(s);
      const font=latin?'L':'C', text=latin?'('+s+')':'<'+hex(s)+'>';
      content.push(`BT /${font} ${pt} Tf ${x} ${y} Td ${text} Tj ET`);
    };
    write(38,790,'招商银行交易流水',16);
    write(38,752,'一卡通号 ****2389');
    write(38,726,'交易日期范围：2030-02-01 至 2030-02-28');
    write(385,790,'模拟账单 仅供程序测试',11);
    const headings=['记账日期','币种','交易金额','联机余额','交易摘要','对手信息'];
    const x=[38,131,189,278,371,463];
    for(const [i,cells] of [headings,...rows].entries()){
      cells.forEach((value,n)=>write(x[n],697-28*i,value));
    }
    const stream=content.join('\n')+'\n';
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /C 3 0 R /L 5 0 R >> >> /Contents '+(7+page*2)+' 0 R >>',
      '<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream');
  }
  objects.push('<< /Type /FontDescriptor /FontName /STSong-Light /Flags 6 /FontBBox [-25 -254 1000 880] /Ascent 880 /Descent -120 /ItalicAngle 0 /CapHeight 710 /StemV 80 >>');
  let out='%PDF-1.5\n';
  const refs=['0000000000 65535 f '];
  for(const [i,obj] of objects.entries()){
    refs.push(String(out.length).padStart(10,'0')+' 00000 n ');
    out+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';
  }
  const start=out.length;
  out+='xref\n0 '+refs.length+'\n'+refs.join('\n')+'\ntrailer\n<< /Root 1 0 R /Size '+refs.length+' >>\nstartxref\n'+start+'\n%%EOF\n';
  return ascii(out);
}
