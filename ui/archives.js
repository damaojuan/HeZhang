// Only stream file contents into bounded buffers. No path from a ZIP is ever
// passed to the OS. The code never requests or stores a bank login.
import {mask} from './values.js';
import {ZipReader, Uint8ArrayReader, ERR_INVALID_PASSWORD, ERR_INVALID_CRC32, ERR_INVALID_AUTHENTICATION_CODE} from './vendor/zip.js';

const MiB=1024*1024;
export async function withArchive(bytes,consume,book=false) {
  const zip = new ZipReader(new Uint8ArrayReader(bytes),{
    useWebWorkers:false, useCompressionStream:true, checkSignature:true, strictness:'balanced',
    ...(book?{}:{filenameEncoding:'gb18030'})
  });
  try {
    const entries=[];
    let count=0;
    for await(const e of zip.getEntriesGenerator()){
      if(++count>(book?4096:200))throw Error('压缩包中的文件过多，请单独选择账单。');
      if(!e.directory) entries.push(e);
    }
    return await consume(entries);
  } catch(err) {
    if(/[\u4e00-\u9fff]/.test(err.message)) throw err;
    throw Error(book?'表格读取失败，请用本机表格软件另存为 XLSX 或 CSV。':'压缩包损坏或格式暂不支持，请先用本机工具解压，再选择里面的账单。');
  } finally {await zip.close().catch(()=>{});}
}
export async function readPart(entry,password,limit=64*MiB) {
  if(!Number.isSafeInteger(entry.uncompressedSize)||entry.uncompressedSize<0||entry.uncompressedSize>limit)
    throw Error('单个文件解压后过大，请分月导出。');
  const output=new Uint8Array(entry.uncompressedSize);
  let used=0;
  const sink=new WritableStream({write(block){
    if(used+block.length>output.length) throw Error('文件解压长度异常，已停止。');
    output.set(block,used);
    used+=block.length;
  }});
  await entry.getData(sink,{password,checkSignature:true,useWebWorkers:false,useCompressionStream:true});
  if(used!==output.length)throw Error('文件内容不完整，请重新导出。');
  return output;
}
function filename(e){
  let result=e.filename;
  if(e.filenameUTF8&&e.rawFilename)result=new TextDecoder('utf-8').decode(e.rawFilename);
  return result.split(/[\\/]/).at(-1);
}
export async function openZip(file,ask){
  const name=mask(file.name);
  if(file.size>24*MiB) throw Error('压缩包超过 24 MB，请按月导入。');
  return withArchive(new Uint8Array(await file.arrayBuffer()),async entries=>{
    const selected=entries.filter(e=>!/(^|\/)(__MACOSX|\.|~\$)/i.test(e.filename)&&/\.(csv|tsv|txt|xlsx|pdf)$/i.test(e.filename));
    if(!selected.length) throw Error('压缩包里没有可用的 CSV、XLSX、文本或招行 PDF 流水。请解压后检查文件格式。');
    if(selected.length>12||selected.reduce((a,e)=>a+e.uncompressedSize,0)>48*MiB) throw Error('单包最多支持 12 份账单，解压后合计不超过 48 MB。请分批导入。');
    const outputs=[];
    let pass;
    for(const entry of selected){
      let content;
      if(entry.encrypted) {
        let wrong=false;
        for(;;){
          if(!pass)pass=await ask?.(wrong,'ZIP',name);
          if(!pass) throw Error('已取消读取加密压缩包。');
          try{
            content=await readPart(entry,pass,24*MiB);break;
          } catch(err){
            if(![ERR_INVALID_PASSWORD,ERR_INVALID_CRC32,ERR_INVALID_AUTHENTICATION_CODE].includes(err.message)) throw err;
            pass=undefined;wrong=true;
          }
        }
      } else content=await readPart(entry,undefined,24*MiB);
      outputs.push(new File([content],filename(entry)));
    }
    pass=undefined;
    return outputs;
  });
}
