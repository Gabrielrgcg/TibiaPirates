import {SurfacePainter} from '/modules/naval/src/renderer.mjs';
import {RigPrototype,localPoint} from '/modules/fishing/src/rig-prototype.mjs';
import {rigPreviewModels} from '/modules/fishing/src/rig-models.mjs';
import {WaterBodyRenderer} from '/modules/naval/src/water-body-renderer.mjs';
import {WaterSurface} from '/modules/naval/src/water-surface.mjs';

const q=s=>document.querySelector(s),canvas=q('#stage'),ctx=canvas.getContext('2d');
export const rig=new RigPrototype();
const samples={solver:[],raster:[],frames:[]},push=(a,v)=>{if(Number.isFinite(v)){a.push(v);if(a.length>600)a.shift();}};
export const percentiles=values=>{const sorted=[...values].sort((a,b)=>a-b);return [.5,.95,.99].map(p=>sorted[Math.min(sorted.length-1,Math.floor(sorted.length*p))]??0);};
let models,painter,paused=false,last=performance.now(),accumulator=0,lastSkin=-Infinity,lastMetrics=0,poses=[],frame,drag=null,autoOffset=0,disposed=false;
let waterBodies;
const rigWater=new WaterSurface(),waterView=()=>({width:canvas.width,height:canvas.height,unit:scale*16,camera:{x:-20/(scale*16),y:0,zoom:1,offsetY:420-canvas.height*.53},time:rig.time,current:{x:0,y:0}});
const keys=new Set(),origin={x:570,y:420},scale=1.55;
export const project=p=>({x:origin.x+(p.x-p.z*.5)*scale,y:origin.y+(-p.y-p.z*.5)*scale});
const unproject=(p,z)=>({x:(p.x-origin.x)/scale+z*.5,y:-(p.y-origin.y)/scale-z*.5,z});
const fetchJSON=async url=>{const r=await fetch(url);if(!r.ok)throw Error('Could not load '+url);return r.json();};
function makePainter(){
  painter?.dispose();waterBodies?.dispose();waterBodies=new WaterBodyRenderer();poses=[];lastSkin=-Infinity;
  painter=new SurfacePainter(models,!q('#sync-render').checked,{onRaster:(ms,result)=>{if(result.kind==='rig-arm')push(samples.raster,ms);}});
  painter.onSurface=(key,result)=>waterBodies.capture(key,result);
}
function resetMeasurements(){for(const values of Object.values(samples))values.length=0;}
function syncControls(){
  for(const [id,value] of [['ship-x',rig.ship.x],['ship-y',rig.ship.y],['ship-heading',rig.ship.heading*180/Math.PI],['player-x',rig.player.x],['player-y',rig.player.y],['tip-height',rig.freeTarget.z]])q('#'+id).value=value;
  q('#automatic').checked=rig.automatic;q('#looseness').value=rig.looseness;q('#looseness-value').textContent=rig.looseness.toFixed(1)+'×';
  q('#pause').textContent=paused?'Resume':'Pause';q('#pause').setAttribute('aria-pressed',String(paused));
  for(const b of document.querySelectorAll('[data-arms]'))b.setAttribute('aria-pressed',String(Number(b.dataset.arms)===rig.arms.length));
}
function manual(){rig.automatic=false;q('#automatic').checked=false;}
function sampleSkin(now){
  if(now-lastSkin<1000/12&&poses.length===rig.arms.length)return;
  lastSkin=now;
  poses=rig.arms.map(arm=>({kind:'tentacle',clip:'rig',time:0,revision:`${autoOffset}:${arm.id}:${rig.revision}`,
    points:arm.points.map(p=>({x:p.x-arm.root.x,y:p.y-arm.root.y,z:p.z-arm.root.z}))}));
}
function water(){
  const gradient=ctx.createLinearGradient(0,0,0,canvas.height);gradient.addColorStop(0,'#102b39');gradient.addColorStop(.6,'#1a4651');gradient.addColorStop(1,'#102c37');ctx.fillStyle=gradient;ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.strokeStyle='#589697';ctx.lineWidth=1;ctx.globalAlpha=.13;
  for(let y=65;y<650;y+=34){ctx.beginPath();for(let x=0;x<=1100;x+=15){const v=y+Math.sin(x*.017+rig.time*.7+y)*3;x?ctx.lineTo(x,v):ctx.moveTo(x,v);}ctx.stroke();}ctx.globalAlpha=1;
  ctx.fillStyle='#7fa9ad';ctx.font='10px Segoe UI';ctx.fillText('DRAG THE BODY OR FREE TIP',26,30);ctx.textAlign='right';ctx.fillText('TIBIA OBLIQUE · LINKED RIG',1074,30);ctx.textAlign='left';
}
function marker(point,color,label,radius=7){
  const p=project(point);ctx.strokeStyle=color;ctx.fillStyle='#102b39';ctx.lineWidth=2;ctx.beginPath();ctx.arc(p.x,p.y,radius,0,Math.PI*2);ctx.fill();ctx.stroke();
  if(label){ctx.font='11px Segoe UI';ctx.fillStyle=color;ctx.fillText(label,p.x+radius+6,p.y+4);}
}
function keyboard(dt){
  if(!keys.size)return;manual();const direction=(positive,negative)=>Number(keys.has(positive))-Number(keys.has(negative));
  rig.ship.x+=direction('d','a')*dt*45;rig.ship.y+=direction('w','s')*dt*45;rig.ship.heading+=direction('e','q')*dt;
  rig.player.x=Math.max(-24,Math.min(24,rig.player.x+direction('ArrowRight','ArrowLeft')*dt*25));
  rig.player.y=Math.max(-9,Math.min(9,rig.player.y+direction('ArrowUp','ArrowDown')*dt*18));
}
function drawSkeleton(arm,index){
  const points=arm.points.map(project);ctx.lineWidth=1.3;ctx.strokeStyle=index?'#c1a6d5':'#efd5a5';ctx.globalAlpha=q('#skeleton-only').checked?1:.65;
  ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.stroke();
  for(let i=0;i<points.length;i+=2){ctx.fillStyle='#e5d6c0';ctx.beginPath();ctx.arc(points[i].x,points[i].y,2,0,Math.PI*2);ctx.fill();}ctx.globalAlpha=1;
}
function drawScene(now){
  water();sampleSkin(now);
  rigWater.paintReflections(ctx,waterView());
  const ship=project(rig.ship);
  const make=(id,kind,point,drawScale,degrees=0,pose=null)=>{
    const p=project(point);return {id,kind,family:kind==='rig-arm'?'rig-animation':kind,x:p.x,y:p.y,z:point.z/16,scale:drawScale,worldScale:models[kind].options.scale*drawScale/scale/16,degrees,opacity:1,pose,plane:{height:Number(q('#water-level').value)/16,dx:0,dy:0}};
  };
  const bodies=[make('body','rig-body',rig.body,scale*.85/models['rig-body'].options.scale,rig.body.heading*180/Math.PI)];
  if(!q('#skeleton-only').checked)for(const arm of rig.arms)bodies.push(make('arm:rig:'+arm.id,'rig-arm',arm.root,scale/models['rig-arm'].options.scale,0,poses[arm.id]));
  for(const b of bodies)waterBodies.request(painter,ctx,b);
  waterBodies.prepare(bodies,waterBodies.reflectionView(rigWater,waterView()),rig.time);for(const b of bodies)waterBodies.draw(ctx,b,'under');
  painter.draw(ctx,'rig-ship',rig.ship.heading*180/Math.PI,ship.x,ship.y,scale,1,'ship','rig-ship');
  for(const b of bodies.sort((a,b)=>a.y-b.y))waterBodies.draw(ctx,b,'above');
  if(q('#skeleton').checked||q('#skeleton-only').checked)rig.arms.forEach(drawSkeleton);
  for(const arm of rig.arms)marker(arm.root,'#c69de2','',4);
  marker(rig.body,'#c69de2','BODY',9);marker(rig.arms[0].points.at(-1),'#eac989',rig.mode==='free'?'FREE TIP':'HELD TIP');
  marker(localPoint(rig.ship,rig.shipGrip),'#eac989','HULL',5);
  const player=localPoint(rig.ship,rig.player),p=project(player);ctx.fillStyle='#87d8ce';ctx.fillRect(p.x-4,p.y-9,8,12);ctx.beginPath();ctx.arc(p.x,p.y-13,4,0,Math.PI*2);ctx.fill();marker(player,'#87d8ce','PLAYER',8);
  if(!rig.arms[0].reachable){marker(rig.freeTarget,'#f29c89','OUT OF REACH',6);}
  painter.flush();
}
function metrics(now){
  if(now-lastMetrics<250)return;lastMetrics=now;
  const solver=percentiles(samples.solver),raster=percentiles(samples.raster),frames=percentiles(samples.frames);
  q('#fps').textContent=frames[0]?(1000/frames[0]).toFixed(0):'—';q('#solver').textContent=solver[0].toFixed(2);q('#raster').textContent=samples.raster.length?raster[0].toFixed(2):'—';
  q('#error').textContent=rig.arms[0].error.toFixed(3);q('#segments').textContent=rig.arms.length*28;
  q('#solver-percentiles').textContent=solver.map(n=>n.toFixed(3)).join(' / ')+` · ${samples.solver.length} samples`;
  q('#raster-percentiles').textContent=samples.raster.length?raster.map(n=>n.toFixed(3)).join(' / ')+` · ${samples.raster.length} samples`:'No detailed-arm raster samples';
  q('#message').textContent=rig.message;q('#attachment').textContent=rig.mode==='free'?'Free tip':rig.mode==='ship'?'Attached · hull-relative point':'Attached · player on moving deck';
  q('#render-status').textContent=(q('#skeleton-only').checked?'Skeleton only':painter.worker?'Surface worker':'Synchronous Surface')+(paused?' · paused':' · live');syncControls();
}
function tick(now){
  if(disposed)return;
  const frameSeconds=(now-last)/1000,elapsed=Math.min(.1,frameSeconds);last=now;push(samples.frames,frameSeconds*1000);
  if(!paused){accumulator+=elapsed;while(accumulator>=1/60){keyboard(1/60);const start=performance.now();rig.step(1/60);push(samples.solver,performance.now()-start);accumulator-=1/60;}}
  drawScene(now);metrics(now);frame=requestAnimationFrame(tick);
}
export function inspect(){return {mode:rig.mode,arms:rig.arms.length,segments:rig.arms.length*28,error:rig.arms[0].error,reachable:rig.arms[0].reachable,
  solver:percentiles(samples.solver),raster:percentiles(samples.raster),frames:percentiles(samples.frames),worker:Boolean(painter?.worker),cache:painter?.tentacleKeys.size,fallbacks:painter?.fallbacks.size,
  rasterSamples:samples.raster.length,solverSamples:samples.solver.length,body:rig.body,tip:rig.arms[0].points.at(-1),target:rig.arms[0].target,message:rig.message,paused};}

for(const id of ['ship','player'])q('#attach-'+id).addEventListener('click',()=>{rig.attach(id);rig.step(0);lastMetrics=0;});
q('#release').addEventListener('click',()=>rig.release());
q('#pause').addEventListener('click',()=>{paused=!paused;accumulator=0;syncControls();});
q('#reset').addEventListener('click',()=>{rig.reset();paused=false;autoOffset++;makePainter();resetMeasurements();syncControls();});
q('#automatic').addEventListener('change',e=>rig.automatic=e.target.checked);
q('#sync-render').addEventListener('change',()=>{makePainter();resetMeasurements();});
q('#skeleton-only').addEventListener('change',()=>{painter.pending.clear();resetMeasurements();});
q('#looseness').addEventListener('input',e=>{rig.looseness=Number(e.target.value);syncControls();});
for(const b of document.querySelectorAll('[data-arms]'))b.addEventListener('click',()=>{rig.setArmCount(Number(b.dataset.arms));rig.step(0);autoOffset++;makePainter();resetMeasurements();syncControls();});
for(const [id,object,key,factor] of [['ship-x','ship','x',1],['ship-y','ship','y',1],['ship-heading','ship','heading',Math.PI/180],['player-x','player','x',1],['player-y','player','y',1],['tip-height','freeTarget','z',1]])q('#'+id).addEventListener('input',e=>{manual();rig[object][key]=Number(e.target.value)*factor;rig.step(0);lastSkin=-Infinity;});
const pointer=e=>{const r=canvas.getBoundingClientRect();return {x:(e.clientX-r.left)*canvas.width/r.width,y:(e.clientY-r.top)*canvas.height/r.height};};
canvas.addEventListener('pointerdown',e=>{
  const p=pointer(e),body=project(rig.body),tip=project(rig.arms[0].points.at(-1));
  drag=Math.hypot(p.x-body.x,p.y-body.y)<34?'body':rig.mode==='free'&&Math.hypot(p.x-tip.x,p.y-tip.y)<34?'freeTarget':null;
  if(drag){manual();canvas.setPointerCapture(e.pointerId);canvas.focus();}
});
canvas.addEventListener('pointermove',e=>{if(drag){Object.assign(rig[drag],unproject(pointer(e),rig[drag].z));rig.step(0);lastSkin=-Infinity;}});
for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,()=>drag=null);
canvas.addEventListener('keydown',e=>{if(['w','a','s','d','q','e','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)){keys.add(e.key);e.preventDefault();}});
canvas.addEventListener('keyup',e=>keys.delete(e.key));canvas.addEventListener('blur',()=>keys.clear());
window.addEventListener('pagehide',()=>{disposed=true;cancelAnimationFrame(frame);painter?.dispose();waterBodies?.dispose();rigWater.dispose();});
try{
  const [tentacle,creatures,ships]=await Promise.all([fetchJSON('/modules/fishing/assets/kraken-tentacles/spiral.json'),fetchJSON('/modules/fishing/assets/creatures.json'),fetchJSON('/modules/naval/assets/models.json')]);
  models=rigPreviewModels(tentacle,creatures['sea-kraken'],ships);makePainter();syncControls();last=performance.now();frame=requestAnimationFrame(tick);
}catch(error){q('#error-message').hidden=false;q('#error-message').textContent=error.message;q('#render-status').textContent='Preview unavailable';}
