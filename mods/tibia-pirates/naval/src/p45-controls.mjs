/** DOM input is shared by all three clients; the camera itself uses logical viewport units. */
export function mountP45Controls({root,canvas,renderer,enabled,dragging=()=>false}){
 let pointer=null;
 const listeners=[],on=(target,event,fn,options)=>{target.addEventListener(event,fn,options);listeners.push(()=>target.removeEventListener(event,fn,options));};
 const clear=()=>{pointer=null;};
 on(root,'pointermove',event=>{pointer=event.pointerType==='touch'?null:{x:event.clientX,y:event.clientY};},true);
 on(root,'pointerleave',clear);on(window,'blur',clear);on(document,'visibilitychange',()=>{if(document.hidden)clear();});
 const sample=()=>{
  const blocked=!enabled()||document.hidden||!root.isConnected||Boolean(document.querySelector('dialog[open],[aria-modal="true"]')||root.querySelector('details[open]'));
  const overCanvas=pointer&&document.elementFromPoint(pointer.x,pointer.y)===canvas;
  const bounds=canvas.getBoundingClientRect();
  return {blocked,dragging:dragging(),pointer:!blocked&&overCanvas?{x:pointer.x-bounds.left,y:pointer.y-bounds.top}:null};
 };
 sample.clear=clear;
 renderer.p45Controls=sample;
 on(document.documentElement,'keydown',event=>{
  if(event.key!=='Home'||event.repeat||event.ctrlKey||event.metaKey||event.altKey||sample().blocked||event.target.closest?.('input,textarea,select,[contenteditable="true"]'))return;
  event.preventDefault();renderer.followPlayer();
 });
 return {dispose(){listeners.forEach(off=>off());if(renderer.p45Controls===sample)renderer.p45Controls=null;clear();}};
}
