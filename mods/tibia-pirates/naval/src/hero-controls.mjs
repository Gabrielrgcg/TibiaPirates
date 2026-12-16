import {pixelContext} from './pixel-canvas.mjs';
import {heroKit,equippedUtility} from './hero-loadout.mjs';
import {SlashGesture} from './slash-gesture.mjs';

export function mountHeroControls({root,canvas,renderer,actor,aim,send,enabled,utilityBlocked=()=>false}){
 const previewBlocked=()=>!enabled()||utilityBlocked()||/^(net-|cleat-)/.test(actor()?.stationId??'')||Boolean(document.querySelector('dialog[open]')||root.querySelector('details[open]'));renderer.netPreviewBlocked=previewBlocked;
 const gesture=new SlashGesture(),listeners=[];let jump=false,pressed=false,tap=false,cancel=false,pulses={},start=false,stroke=null;
 const preview=document.createElement('canvas');preview.className='pirates-slash-preview';preview.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:15';root.append(preview);
 const on=(node,event,fn,options)=>{node.addEventListener(event,fn,options);listeners.push(()=>node.removeEventListener(event,fn,options));};
 const allowed=e=>enabled()&&!renderer.overview&&!e.target.closest?.('input,textarea,select,[contenteditable=true]')&&!document.querySelector('dialog[open]')&&!root.querySelector('details[open]');
 function activate(slot){if(!enabled())return;if(slot===3&&['net','hammer'].includes(equippedUtility(actor()??{}))){clear();return;}if(slot===1&&heroKit(actor()?.heroId).skill==='slash'){gesture.start(aim()??{});renderer.gestureDrawing=true;start=true;}else pulses[slot===1?'innate':slot===2?'card':'utility']=true;send();}
 on(document.documentElement,'keydown',e=>{if(!allowed(e)||e.key!==' ')return;e.preventDefault();e.stopImmediatePropagation();if(e.repeat)return;jump=pressed=true;send();},true);
 on(document.documentElement,'keyup',e=>{if(e.key!==' ')return;if(!jump&&!pressed)return;e.preventDefault();e.stopImmediatePropagation();jump=false;if(pressed)tap=true;send();},true);
 const move=e=>{if(!gesture.active)return;gesture.move(e.movementX,e.movementY);draw();finish();};
 on(document,'mousemove',move);
 on(canvas,'pointerdown',e=>{if(gesture.active){e.preventDefault();e.stopImmediatePropagation();}},true);
 on(canvas,'pointerdown',e=>{
  if(utilityBlocked()||/^(net-|cleat-)/.test(actor()?.stationId??'')||e.button!==0||!allowed(e)||renderer.overview||renderer.refitting||renderer.selectedItemSlot?.()!==3||!['net','hammer'].includes(equippedUtility(actor()??{})))return;
  e.preventDefault();e.stopImmediatePropagation();
  const tool=equippedUtility(actor()??{});if(tool==='net'&&(actor()?.abilities?.netCharges??0)<=0)return;
  const r=canvas.getBoundingClientRect(),centered=renderer.cameraController?.mode==='third',x=centered?renderer.width/2:e.clientX-r.left,y=centered?renderer.height/2:e.clientY-r.top;
  const target=renderer.aimAtCreature?.(x,y)??renderer.aimAt(x,y);if(!target)return;
  gesture.cancel();renderer.gestureDrawing=false;preview.hidden=true;start=false;stroke=null;cancel=false;
  pulses={[tool==='net'?'utility':'hammer']:true,aimX:target.x,aimY:target.y,aimZ:target.z};send();
 });
 function draw(){const g=gesture.active;preview.hidden=!g;if(!g)return;const r=canvas.getBoundingClientRect();preview.width=Math.round(r.width);preview.height=Math.round(r.height);const ctx=pixelContext(preview);ctx.strokeStyle='#d4f9ff';ctx.lineWidth=4;ctx.shadowColor='#30cfff';ctx.shadowBlur=12;ctx.beginPath();g.points.forEach((p,i)=>ctx[i?'lineTo':'moveTo'](preview.width/2+p.x,preview.height/2+p.y));ctx.stroke();}
 function finish(){const result=gesture.finish();if(!result)return;stroke=result.points;renderer.gestureDrawing=false;preview.hidden=true;send();}
 const timer=setInterval(()=>{if((gesture.active||jump||pressed)&&(!enabled()||renderer.overview||document.querySelector('dialog[open]')||root.querySelector('details[open]')))clear();else if(gesture.active)finish();},30);
 function clear(){jump=pressed=tap=false;pulses={};gesture.cancel();renderer.gestureDrawing=false;preview.hidden=true;start=false;stroke=null;cancel=true;send();}
 on(window,'blur',clear);on(document,'visibilitychange',()=>{if(document.hidden)clear();});
 on(canvas,'pointercancel',clear);on(document.documentElement,'keydown',e=>{if(['c','escape','m'].includes(e.key.toLowerCase())&&(gesture.active||jump||pressed))clear();},true);
 return {activate,clear,fields(){const locked=start&&gesture.active?{aimX:gesture.active.aim.x,aimY:gesture.active.aim.y,aimZ:gesture.active.aim.z}:{};const result={jump,jumpTap:tap,gestureStart:start,gestureCancel:cancel,stroke,...pulses,...locked};pressed=false;tap=start=cancel=false;stroke=null;pulses={};return result;},dispose(){clearInterval(timer);listeners.forEach(fn=>fn());gesture.cancel();renderer.gestureDrawing=false;if(renderer.netPreviewBlocked===previewBlocked)renderer.netPreviewBlocked=null;preview.remove();}};
}
