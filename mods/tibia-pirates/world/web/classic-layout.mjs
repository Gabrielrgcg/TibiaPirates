const clamp=(n,a,b)=>Math.max(a,Math.min(b,Number.isFinite(n)?n:a));
const WINDOW_LIMIT=64;
export function readClassicLayout(raw){
 const result={version:1,console:150,windows:{}};
 try{const v=typeof raw==='string'?JSON.parse(raw):raw;if(v?.version!==1)return result;result.console=clamp(v.console,100,400);
  for(const [id,w]of Object.entries(v.windows??{}).slice(0,WINDOW_LIMIT))if(/^[\w:.-]{1,180}$/.test(id)&&!['__proto__','constructor','prototype'].includes(id)&&w&&typeof w==='object')result.windows[id]={x:clamp(w.x,0,10000),y:clamp(w.y,0,10000),height:clamp(w.height,60,600),order:clamp(w.order,0,64),resized:w.resized===true,floating:w.floating===true,minimized:w.minimized===true};
 }catch{}return result;
}
export const clampWindow=(w,width,height)=>({...w,x:clamp(w.x,0,Math.max(0,width-192)),y:clamp(w.y,0,Math.max(0,height-32))});

export class ClassicWindows{
 constructor(root,{storage=localStorage,release=()=>{}}={}){
  this.root=root;this.storage=storage;this.release=release;this.key='pirates.world.windows.v1';this.layout=readClassicLayout(storage.getItem(this.key));this.sidebar=root.querySelector('.world-sidebar');this.listeners=[];
  this.on(root,'pointerdown',e=>this.down(e));this.on(root,'pointermove',e=>this.move(e));this.on(root,'pointerup',e=>this.up(e));this.on(root,'pointercancel',()=>this.cancelGesture());this.on(window,'blur',()=>this.cancelGesture());this.on(window,'resize',()=>this.scan());
  this.on(root,'click',e=>{const node=this.skipClick;this.skipClick=null;if(node&&e.detail>0&&!e.target.closest('button')&&e.target.closest('.rpg-window h2,.rpg-window summary')?.closest('[data-window]')===node){e.preventDefault();e.stopPropagation();}},true);
  this.on(root,'toggle',e=>{const node=e.target;if(node.matches?.('details[data-window]')){this.state(node).minimized=!node.open;node.classList.toggle('is-minimized',!node.open);this.save();}},true);
  this.observer=new MutationObserver(()=>this.scan());this.observer.observe(this.sidebar,{subtree:true,childList:true});this.scan();
  const splitter=document.createElement('button');splitter.type='button';splitter.className='world-console-splitter';splitter.setAttribute('role','separator');splitter.setAttribute('aria-label','Resize console');splitter.setAttribute('aria-orientation','horizontal');this.splitter=splitter;root.querySelector('.world-console').prepend(splitter);
  this.on(splitter,'keydown',e=>{if(!['ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();e.stopPropagation();this.layout.console=clamp(this.layout.console+(e.key==='ArrowUp'?20:-20),100,Math.min(400,Math.max(100,innerHeight-200)));this.applyConsole();this.save();});this.applyConsole();
 }
 on(node,type,fn,options){node.addEventListener(type,fn,options);this.listeners.push(()=>node.removeEventListener(type,fn,options));}
 save(){try{this.storage.setItem(this.key,JSON.stringify(this.layout));}catch{}}
 applyConsole(){this.root.style.setProperty('--console-height',clamp(this.layout.console,100,Math.min(400,Math.max(100,innerHeight-200)))+'px');}
 state(node){
  const id=node.dataset.window;
  if(!Object.hasOwn(this.layout.windows,id)){
   const keys=Object.keys(this.layout.windows);
   if(keys.length>=WINDOW_LIMIT){const active=new Set([...this.root.querySelectorAll('.rpg-window[data-window]')].map(n=>n.dataset.window));delete this.layout.windows[keys.find(key=>!active.has(key))??keys[0]];}
   this.layout.windows[id]={x:0,y:34,height:180,order:Math.min(keys.length,WINDOW_LIMIT-1),resized:false,floating:false,minimized:node.tagName==='DETAILS'&&!node.open};
  }
  return this.layout.windows[id];
 }
 apply(node){const w=clampWindow(this.state(node),innerWidth,innerHeight);Object.assign(this.state(node),w);node.classList.toggle('is-floating',w.floating);node.classList.toggle('is-minimized',w.minimized);node.style.order=w.order;node.style.left=w.floating?w.x+'px':'';node.style.top=w.floating?w.y+'px':'';if(this.resizing!==node)node.style.height=w.minimized?'auto':w.floating||w.resized?w.height+'px':'';if(node.tagName==='DETAILS')node.open=!w.minimized;}
 scan(){
  this.applyConsole();this.seen??=new WeakSet();for(const node of this.root.querySelectorAll('.rpg-window[data-window]')){
   if(this.seen.has(node)&&node.tagName==='DETAILS')this.state(node).minimized=!node.open;
   this.apply(node);this.seen.add(node);const header=node.querySelector('h2,summary');if(!header||header.querySelector('.classic-window-tools'))continue;
   const tools=document.createElement('span');tools.className='classic-window-tools';
   for(const [label,text,fn]of [['Minimize window','−',()=>{const w=this.state(node);w.minimized=!w.minimized;this.apply(node);this.save();}],['Dock or float window','↗',()=>{const w=this.state(node);w.floating=!w.floating;const r=node.getBoundingClientRect();if(w.floating){w.x=Math.min(r.left,innerWidth-192);w.y=r.top;}this.apply(node);this.save();}],['Move window up','↑',()=>{this.state(node).order=Math.max(0,this.state(node).order-1.5);this.normalize();}],['Move window down','↓',()=>{this.state(node).order+=1.5;this.normalize();}]]){const b=document.createElement('button');b.type='button';b.textContent=text;b.setAttribute('aria-label',label);b.onclick=e=>{e.preventDefault();e.stopPropagation();fn();};tools.append(b);}header.append(tools);
  }
 }
 normalize(){const nodes=[...this.root.querySelectorAll('.rpg-window[data-window]')].sort((a,b)=>this.state(a).order-this.state(b).order);nodes.forEach((n,i)=>{this.state(n).order=i;this.apply(n);});this.save();}
 down(e){
  this.skipClick=null;if(e.button!==0)return;
  if(e.target===this.splitter){e.preventDefault();this.release();this.drag={console:true,y:e.clientY,height:this.layout.console};this.root.setPointerCapture(e.pointerId);return;}
  if(e.target.closest('button,input,select'))return;
  const resized=e.target.closest('.rpg-window[data-window]'),bounds=resized?.getBoundingClientRect();
  if(resized&&e.clientX>bounds.right-16&&e.clientY>bounds.bottom-16&&!this.state(resized).minimized){this.release();this.resizing=resized;return;}
  const header=e.target.closest('.rpg-window h2,.rpg-window summary');if(!header)return;const node=header.closest('[data-window]');if(!node)return;this.release();const r=node.getBoundingClientRect();this.drag={node,x:e.clientX,y:e.clientY,left:r.left,top:r.top};this.root.setPointerCapture(e.pointerId);
 }
 move(e){if(Number.isInteger(e.buttons)&&!(e.buttons&1)){this.cancelGesture();return;}const d=this.drag;if(!d)return;if(d.console){this.layout.console=clamp(d.height+d.y-e.clientY,100,Math.min(400,Math.max(100,innerHeight-200)));this.applyConsole();return;}if(!d.moved&&Math.hypot(e.clientX-d.x,e.clientY-d.y)<5)return;e.preventDefault();d.moved=true;Object.assign(this.state(d.node),{floating:true,x:d.left+e.clientX-d.x,y:d.top+e.clientY-d.y});this.apply(d.node);}
 up(e){if(!this.drag&&!this.resizing)return;if(this.resizing){const node=this.resizing;Object.assign(this.state(node),{height:clamp(node.getBoundingClientRect().height,60,600),resized:true});this.resizing=null;}const d=this.drag;this.drag=null;if(d?.node&&d.moved){this.skipClick=d.node;const sidebar=this.sidebar.getBoundingClientRect();if(e.clientX>=sidebar.left){const w=this.state(d.node);w.floating=false;const other=[...this.root.querySelectorAll('.rpg-window[data-window]')].find(n=>n!==d.node&&!this.state(n).floating&&e.clientY<n.getBoundingClientRect().bottom);w.order=other?this.state(other).order-.5:64;this.normalize();}this.apply(d.node);}for(const n of this.root.querySelectorAll('.rpg-window.is-floating')){const h=n.getBoundingClientRect().height;if(!this.state(n).minimized)this.state(n).height=clamp(h,60,600);}if(d)this.root.releasePointerCapture?.(e.pointerId);this.save();}
 cancelGesture(){this.drag=null;this.resizing=null;}
 dispose(){this.observer.disconnect();this.listeners.forEach(off=>off());this.splitter.remove();}
}
