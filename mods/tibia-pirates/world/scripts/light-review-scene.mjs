// Installed into the isolated review page by verify-lighting.mjs.
export function installLightingReview(handle){
 const host=handle.renderer,field=host.worldLights.field,sample=host.snapshots.sample.bind(host.snapshots);
 let tick=0,enabled=false,routeOffset=0,paused=false;
 const position=host.crewPosition.bind(host);
 host.crewPosition=function(actor,...args){const p=position(actor,...args);return enabled&&actor?.id===host.selected?{...p,y:p.y+routeOffset}:p;};
 host.snapshots.sample=function(now){
  const frame=sample(now);if(!enabled)return frame;
  const s=frame.state,me=s.crew.find(a=>a.id===host.selected),p=me.worldPosition,t=tick++/30;
  routeOffset=paused?0:16*(1-Math.cos(t*Math.PI))/2;
  const crew=Array.from({length:24},(_,i)=>({...me,id:'qa-actor-'+i,name:'Mariner '+i,
   worldPosition:{x:p.x+(i%6-3)*1.45,y:p.y+routeOffset+(Math.floor(i/6)-1)*1.4,z:p.z},light:i%2?'left':'right'}));
  const fixtures=Array.from({length:32},(_,i)=>[p.x+i%8*1.6-5,p.y+Math.floor(i/8)*2-3,7,2059]);
  const e={id:10000+Math.floor(t*4),type:'spell-light',element:'fireball',position:{...p,x:p.x+2},origin:p,time:s.time-(t%.25)};
  const state={...s,fixedLights:fixtures,crew:[me,...crew],events:[e,{...e,id:e.id+1,element:'ice',position:{...p,y:p.y+2}}]};
  return {...frame,state,before:{...frame.before,crew:state.crew}};
 };
 const original=host.frame.bind(host),summarize=values=>{const a=values.slice().sort((x,y)=>x-y),q=p=>a[Math.min(a.length-1,Math.ceil(a.length*p)-1)];return {p50:q(.50),p95:q(.95),p99:q(.99)};};
 let collect=null,lightMs=0,standbyMs=0,shadowDraws=0,lastProxy;
 const standby=host.maintainPerspective.bind(host);
 host.maintainPerspective=function(...args){const at=performance.now();try{return standby(...args);}finally{standbyMs+=performance.now()-at;}};
 function canvasBytes(){const images=new Set([field.image,field.actorShade,field.playerShade,field.playerGround,field.p45Image,field.surface,...(field.layers??[]),...field.plain.values()]);for(const r of field.regions.values()){images.add(r.shade);images.add(r.receivers);}for(const e of field.cache.values())images.add(e.image);let n=0;for(const img of images)if(img)n+=img.width*img.height*4;return n;}
 const lights=host.worldLights;
 for(const key of ['p45','perspective']){const previous=lights[key].bind(lights);lights[key]=function(...args){const at=performance.now();try{return previous(...args);}finally{lightMs+=performance.now()-at;}};}
 host.frame=function(now,...rest){const at=performance.now();lightMs=standbyMs=0;try{return original(now,...rest);}finally{
  const proxy=lights.gpu?.proxy;if(proxy&&lastProxy!==proxy){lastProxy=proxy;const before=proxy.onBeforeShadow;proxy.onBeforeShadow=function(...args){shadowDraws++;before?.apply(this,args);};}
  if(collect){if(!(collect.calls.length%8))collect.peak=Math.max(collect.peak,canvasBytes());collect.calls.push(performance.now()-at);collect.lighting.push(lightMs);collect.standby.push(standbyMs);if(collect.last)collect.intervals.push(now-collect.last);collect.last=now;}
 }};
 return {async measure(on,frames=64){
  const nextFrame=()=>new Promise(ok=>requestAnimationFrame(ok));
  while(host.perspective?.programs.pending)await nextFrame();
  enabled=true;paused=true;tick=0;routeOffset=0;field.enabled=on;
  for(let i=0;i<24;i++)await nextFrame();
  while(host.perspectiveActive&&(host.perspective.programs.pending||!host.perspective.sceneReady))await nextFrame();
  paused=false;tick=0;shadowDraws=0;const record={calls:[],intervals:[],lighting:[],standby:[],peak:0};collect=record;
  try{while(record.calls.length<frames)await nextFrame();}
  finally{collect=null;paused=true;routeOffset=0;}
  return {frames:record.calls.length,cpuMs:summarize(record.calls),lightingCpuMs:summarize(record.lighting),standbyCpuMs:summarize(record.standby),frameIntervalMs:summarize(record.intervals),
   fixed:32,actors:25,spellBursts:2,peakCanvasBytes:record.peak,sunShadowDraws:shadowDraws,casters:host.perspectiveActive&&host.worldLights.gpu?.proxy.visible?host.worldLights.gpu.proxy.count:0,maskBytes:[...field.cache.values()].reduce((n,e)=>n+e.image.width*e.image.height*4,0),resolution:[host.canvas.width,host.canvas.height]};
 },restore(){enabled=false;field.enabled=true;host.snapshots.sample=sample;host.frame=original;host.maintainPerspective=standby;host.crewPosition=position;}};
}
