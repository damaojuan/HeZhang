import './compat.js';
import '../ui/vendor/pdf/pdf.worker.js';
import '../ui/app.js';

// No HTTP server and no unrestricted file access from the JavaScript runtime.
// The public CMaps and PDF fonts live in the bundle as a closed table.
const data=globalThis.__hzPDF;
delete globalThis.__hzPDF;
globalThis.hezhangPdfData=class {
  async fetch({kind,filename}){
    const dir=kind==='cMapUrl'?'cmaps':kind==='standardFontDataUrl'?'standard_fonts':'';
    const item=dir+'/'+filename;
    if(!dir||!Object.hasOwn(data,item))throw Error('找不到 PDF 字体或字符映射。');
    return Uint8Array.fromBase64(data[item]);
  }
};
