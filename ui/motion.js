// Keep animations independent of persistence, focus and the lifetime of the view.
const running=new Set();
export function enabled(){
  return document.documentElement.dataset.motion!=='on' &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches &&
    !document.hidden && !document.querySelector('#screen-shield[open]');
}
export function stopMotion(){
  for(const animation of running)animation.cancel();
  running.clear();
}
export function animate(node,frames,duration=160,id='feedback',pseudoElement=null){
  if(!node?.isConnected||!enabled()||!node.getClientRects().length)return;
  for(const a of node.getAnimations())if(a.id===id)a.cancel();
  const animation=node.animate(frames,{duration,id,pseudoElement,easing:'cubic-bezier(.2,.75,.25,1)'});
  running.add(animation);
  animation.oncancel=animation.onfinish=()=>running.delete(animation);
  return animation;
}
export function highlight(node){
  animate(node,[{boxShadow:'inset 0 0 0 2px var(--tone)',backgroundColor:'var(--soft)'},{}],520,'highlight');
}
export function enter(node,x=0,y=3){
  animate(node,[{opacity:.65,translate:x+'px '+y+'px'},{opacity:1,translate:'0px 0px'}]);
}
// Measure a bounded set of rows before a reorder. Never copy record contents.
export function reflow(container,selector,key){
  if(!enabled()||!container.getClientRects().length)return ()=>{};
  const rows=()=>container.querySelectorAll(selector);
  const before=rows();
  if(before.length>100)return ()=>{};
  const rect=container.getBoundingClientRect(),positions=new Map();
  for(const row of before){
    const bounds=row.getBoundingClientRect();
    if(bounds.bottom>=rect.top&&bounds.top<=rect.bottom)
      positions.set(row.dataset[key],{top:bounds.top,unread:row.classList.contains('unread')});
  }
  return ()=>{
    if(!enabled())return;
    const after=rows();
    if(after.length>100)return;
    for(const row of after){
      const bounds=row.getBoundingClientRect();
      if(!bounds.height||bounds.bottom<rect.top||bounds.top>rect.bottom)continue;
      const old=positions.get(row.dataset[key]);
      if(!old){enter(row);continue;}
      if(old.unread&&!row.classList.contains('unread'))animate(row,[{backgroundColor:'var(--soft)'},{}],180,'read');
      const dy=old.top-bounds.top;
      if(Math.abs(dy)>1)animate(row,[{translate:'0 '+Math.max(-90,Math.min(90,dy))+'px'},{translate:'0 0'}]);
    }
  };
}
