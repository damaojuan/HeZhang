// Keep the user's place when a view is redrawn. No amount is cached for animation.
const reduced=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const one=(selector,root=document)=>root.querySelector(selector);
const rect=selector=>one(selector)?.getBoundingClientRect();
const markers=['nav .navItem.active','.tabs .on','.segment .chosen'];
const rowKey=el=>el.dataset.rowkey||one('[data-id]',el)?.dataset.id;
function reviewPositions(){
  const rows=new Map();
  for(const el of document.querySelectorAll('.stack > section')){
    const key=rowKey(el);
    const r=el.getBoundingClientRect();
    if(key&&r.top<innerHeight&&r.bottom>0)rows.set(key,r.top);
  }
  return rows;
}
function focusTarget(){
  const el=document.activeElement;
  if(!el?.closest('#app')||!el.matches(':focus-visible'))return '';
  if(el.id)return '#'+CSS.escape(el.id);
  if(!el.dataset.action)return '';
  const attrs=['data-action','data-tab','data-to','data-value','data-id','data-source','data-page','data-cat'];
  return attrs.filter(key=>el.hasAttribute(key)).map(key=>'['+key+'="'+CSS.escape(el.getAttribute(key))+'"]').join('');
}
export function snapshot(){
  return {
    view:one('main')?.dataset.view,month:one('.monthTitle')?.textContent,
    mode:one('.trendCard')?.dataset.mode,focus:focusTarget(),
    aside:one('aside')?.scrollTop,tab:one('.tabs .on')?.dataset.tab,tabX:one('.tabs')?.scrollLeft,
    markers:reduced()?[]:markers.map(rect),rows:reduced()?null:reviewPositions()
  };
}
export function settle(prev){
  const view=one('main')?.dataset.view, same=view===prev.view;
  if(prev.aside)one('aside').scrollTop=prev.aside;
  const tabs=one('.tabs');
  if(tabs&&same&&prev.tabX)tabs.scrollLeft=prev.tabX;
  if(tabs){
    const el=one('.on',tabs);
    if(el){
      const r=el.getBoundingClientRect(),t=tabs.getBoundingClientRect();
      if(r.left<t.left)tabs.scrollLeft+=r.left-t.left-12;
      if(r.right>t.right)tabs.scrollLeft+=r.right-t.right+12;
    }
  }
  if(prev.focus){
    const next=one(prev.focus,one('#app'));
    (next||one('main')).focus({preventScroll:true});
  }
  if(reduced())return;
  for(const [j,before] of prev.markers.entries()){
    if(!before||(j&&!same))continue;
    const el=one(markers[j]);
    if(!el)continue;
    const now=el.getBoundingClientRect();
    const offset=j?before.left-now.left:before.top-now.top;
    if(Math.abs(offset)<1||Math.abs(offset)>440)continue;
    el.style.setProperty('--from',offset+'px');
    el.style.setProperty('--stretch',String(before.width/now.width));
    el.classList.add('travelling');
  }
  const trend=one('.trendCard');
  const monthChanged=prev.month!==one('.monthTitle')?.textContent;
  if(trend&&(!same||monthChanged||prev.mode!==trend.dataset.mode))trend.classList.add('drawPlot');
  if(!same||monthChanged)one('.summaryGrid')?.classList.add('newMonth');
  if(!same&&prev.view)one('main')?.classList.add('newView');
  if(same&&prev.rows?.size&&!monthChanged&&prev.tab===one('.tabs .on')?.dataset.tab){
    for(const el of document.querySelectorAll('.stack > section')){
      const y=prev.rows.get(rowKey(el));
      if(y===undefined)continue;
      const dy=y-el.getBoundingClientRect().top;
      if(Math.abs(dy)>1&&Math.abs(dy)<320)el.animate(
        [{transform:'translateY('+dy+'px)',opacity:.7},{transform:'none',opacity:1}],
        {duration:230,easing:'cubic-bezier(.2,.8,.3,1)'});
    }
  }
}
function highlight(root,selected){
  if(!root)return;
  const label=one('.ringReadout',root);
  const cat=selected?.dataset.cat;
  for(const el of root.querySelectorAll('[data-cat]')){
    el.classList.toggle('isFocus',!!cat&&el.dataset.cat===cat);
  }
  root.classList.toggle('exploring',!!cat);
  one('b',label).textContent=cat?selected.dataset.percent:label.dataset.count;
  one('small',label).textContent=cat||'笔支出';
}
export function bindLegend(){
  const part=el=>el?.closest?.('.structure [data-cat]');
  for(const event of ['pointerover','focusin']){
    document.addEventListener(event,e=>{
      const el=part(e.target);
      if(el&&el!==part(e.relatedTarget))highlight(el.closest('.structure'),el);
    });
  }
  for(const event of ['pointerout','focusout']){
    document.addEventListener(event,e=>{
      const el=part(e.target);
      if(!el)return;
      const group=el.closest('.structure');
      if(group.contains(part(e.relatedTarget)))return;
      highlight(group,one('[data-cat]:focus-visible',group));
    });
  }
}
