// Turn the existing ES modules into a classic local script for WKWebView.
// Avoid ES module file:// CORS, localhost TCP listeners and private WebKit APIs.
import {readFileSync as read,writeFileSync as write,lstatSync,mkdirSync,readdirSync,copyFileSync,existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const repo=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
process.chdir(repo);
const bundler=process.env.ESBUILD_BINARY_PATH||'esbuild';
const out=path.resolve(process.argv[2]||'work/macos/ui');
const within=path.relative(path.join(repo,'work'),out);
assert(within&&!within.startsWith('..')&&!path.isAbsolute(within),'Output must use the isolated work directory');
const child=(...args)=>{
  const p=spawnSync(bundler,args,{encoding:'utf8',windowsHide:true});
  if(p.error||p.status!==0)throw Error(p.error?.message||p.stderr||'Failed to bundle');
  return p.stdout.trim();
};
assert.equal(child('--version'),'0.28.2','Use esbuild 0.28.2');
for(const name of ['work',...within.split(path.sep).map((v,i,a)=>path.join('work',...a.slice(0,i+1)))]){
  if(!existsSync(name))mkdirSync(name);
  assert(lstatSync(name).isDirectory()&&!lstatSync(name).isSymbolicLink());
}
function regular(file){
  const info=lstatSync(file);
  assert(info.isFile()&&!info.isSymbolicLink()&&info.nlink===1,'Only ordinary files: '+file);
  return file;
}
function to(file){
  assert(!file.includes('/')&&!file.includes('\\'));
  const dest=path.join(out,file);
  if(existsSync(dest))regular(dest);
  return dest;
}
const html=read('ui/index.html','utf8')
  .replace('<script type="module" src="app.js"></script>','<link rel="stylesheet" href="mac.css">\n  <script defer src="pdf-data.js"></script>\n  <script defer src="ledger.js"></script>')
  .replace("connect-src 'self'", "connect-src 'none'")
  .replace("worker-src 'self'", "worker-src 'none'");
assert(html.includes('defer src="ledger.js"'));
assert(!/type="module"/.test(html));
write(to('index.html'),html);
for(const name of ['mark.svg','wechat.png','alipay.png','palette.js',...Array.from(html.matchAll(/href="([\w-]+\.css)"/g),m=>m[1])]){
  copyFileSync(regular((name==='mac.css'?'macos/':'ui/')+name),to(name));
}
const fonts=Object.create(null);
for(const name of ['cmaps','standard_fonts']){
  const dir='ui/vendor/pdf/'+name;
  for(const file of readdirSync(dir).sort()){
    if(!/^[\w-]+\.(bcmap|ttf|pfb)$/.test(file))continue;
    fonts[name+'/'+file]=read(regular(dir+'/'+file)).toString('base64');
  }
}
assert(Object.keys(fonts).length>=180);
write(to('pdf-data.js'),'globalThis.__hzPDF='+JSON.stringify(fonts)+';\n');
child('macos/entry.js','--bundle','--platform=browser','--format=iife','--charset=utf8','--target=safari17',
  '--define:import.meta.url=location.href','--legal-comments=inline','--minify-syntax','--outfile='+to('ledger.js'));
console.log('Offline WebKit bundle ready. PDF assets:',Object.keys(fonts).length);
