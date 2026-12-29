import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
import path from 'node:path';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const dir=path.dirname(fileURLToPath(import.meta.url));
export const root=path.join(dir,'..','ui');
export const url='https://hezhang.invalid/';
export const captures=path.join(dir,'..','work','screenshots');
const candidates=[process.env.HEZHANG_EDGE,...['ProgramFiles(x86)','ProgramFiles'].map(key=>
  process.env[key]&&path.join(process.env[key],'Microsoft','Edge','Application','msedge.exe'))].filter(Boolean);
export async function start(opts={}) {
  await fs.mkdir(captures,{recursive:true});
  const edge=await Promise.all(candidates.map(name=>fs.stat(name).then(s=>s.isFile()).catch(()=>false)));
  const executablePath=candidates[edge.indexOf(true)];
  if(!executablePath)throw Error('请安装 Microsoft Edge，或设置 HEZHANG_EDGE 指向 msedge.exe。');
  const browser=await chromium.launch({
    executablePath,
    headless:true,chromiumSandbox:true,args:['--disable-background-networking','--no-first-run']
  });
  const context=await browser.newContext({viewport:{width:1312,height:842},locale:'zh-CN',timezoneId:'Asia/Shanghai',...opts});
  const external=[],errors=[];
  await context.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin!==new URL(url).origin){ external.push(u.href);return route.abort(); }
    const file=decodeURIComponent(u.pathname.slice(1))||'index.html';
    if(file==='test') return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="zh"><body><input type="file" multiple></body></html>'});
    const full=path.resolve(root,file);
    if(!full.startsWith(root+path.sep)) return route.abort();
    try {
      const body=await fs.readFile(full);
      const contentType=({'js':'text/javascript','css':'text/css','html':'text/html','svg':'image/svg+xml','png':'image/png'})[path.extname(file).slice(1)]||'application/octet-stream';
      await route.fulfill({contentType,body});
    }catch(e){console.log('missing',file);await route.fulfill({status:404,body:'missing'});}
  });
  const page=await context.newPage();
  page.on('console',msg=>{if(['warning','error'].includes(msg.type())){console.log(msg.type(),msg.text().slice(0,380)); if(msg.type()==='error') errors.push(msg.text());}});
  page.on('pageerror',err=>{ console.log('Page error',String(err));errors.push(err.message);});
  page.setDefaultTimeout(8000);
  return {browser,context,page,external,errors};
}

