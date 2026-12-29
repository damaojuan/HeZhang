// Safari 17 (macOS 14) predates a few helpers used by the bundled PDF reader.
// Restrict these shims to the private WKWebView document.
function add(o,k,value){
  if(typeof o[k]!=='function')Object.defineProperty(o,k,{value,configurable:true,writable:true});
}
// Some WKWebView builds implement ReadableStream.getReader(), but not
// asynchronous iteration. PDF.js reads page text with 'for await ... of'.
// Only fill in the missing API inside the application's nonpersistent page.
add(ReadableStream.prototype,Symbol.asyncIterator,async function*(){
  const reader=this.getReader();
  let finished=false;
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done){finished=true;return;}
      yield value;
    }
  }finally{
    if(!finished)await reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
});
add(Promise,'withResolvers',function(){
  let resolve,reject;
  const promise=new this((yes,no)=>{resolve=yes;reject=no;});
  return {promise,resolve,reject};
});
add(Promise,'try',function(fn,...args){return new this(resolve=>resolve(fn(...args)));});
add(URL,'parse',function(s,base){try{return new URL(s,base);}catch{return null;}});
for(const proto of [Map.prototype,WeakMap.prototype]){
  add(proto,'getOrInsertComputed',function(k,create){
    if(!this.has(k))this.set(k,create(k));
    return this.get(k);
  });
  add(proto,'getOrInsert',function(k,v){
    if(!this.has(k))this.set(k,v);
    return this.get(k);
  });
}
add(Set.prototype,'union',function(other){
  const out=new Set(this);for(const x of other.keys())out.add(x);return out;
});
add(Blob.prototype,'bytes',async function(){return new Uint8Array(await this.arrayBuffer());});
add(Uint8Array,'fromBase64',text=>Uint8Array.from(atob(text),c=>c.charCodeAt(0)));
add(Uint8Array.prototype,'toBase64',function(){
  let s='';for(let i=0;i<this.length;i+=16384)s+=String.fromCharCode(...this.subarray(i,i+16384));
  return btoa(s);
});
add(Uint8Array.prototype,'toHex',function(){return Array.from(this,b=>b.toString(16).padStart(2,'0')).join('');});
add(ArrayBuffer.prototype,'transferToFixedLength',function(length=this.byteLength){
  const data=structuredClone(this,{transfer:[this]});
  if(length===data.byteLength)return data;
  const out=new Uint8Array(length);out.set(new Uint8Array(data,0,Math.min(length,data.byteLength)));
  return out.buffer;
});
add(ArrayBuffer.prototype,'transfer',ArrayBuffer.prototype.transferToFixedLength);
// Fallback for PDF geometry on earlier WebKit. Ledger amounts use integer cents.
add(Math,'sumPrecise',function(values){
  const partials=[];
  for(let x of values){
    let i=0;
    for(let y of partials){
      if(Math.abs(x)<Math.abs(y))[x,y]=[y,x];
      const sum=x+y,error=y-(sum-x);
      if(error)partials[i++]=error;
      x=sum;
    }
    partials.length=i;partials.push(x);
  }
  return partials.reduceRight((a,b)=>a+b,-0);
});
