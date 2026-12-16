import {pinFramePlacements} from './frame-placements.mjs';
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {gzipSync} from 'node:zlib';
import {createPiratesDev} from '../../dev.mjs';
import {loadMainland} from '../../naval/mainland.mjs';
import {mintWorldTicket} from '../tickets.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';

const pairedFloorCache=process.env.WORLD_LAG_FOCUS==='floor-cache';
const frameBudget=pairedFloorCache||process.env.WORLD_LAG_FOCUS==='frame-budget';
const maxFps=Number(process.env.WORLD_LAG_FPS??30);
assert([30,60].includes(maxFps),'Set WORLD_LAG_FPS to 30 or 60');
const output=resolve(process.argv[2]??'build/render-lag-review');await mkdir(output,{recursive:true});
const directory=resolve(output,'saves-'+Date.now()),placementRevision=frameBudget?await pinFramePlacements(directory):null,app=await createPiratesDev({directory,mainland:loadMainland({enabled:true}),worldEnabled:true}),report={maxFps,placementRevision,scenarios:[],server:{},note:'Isolated native Edge, 1920x1080 DPR1. Client cap recorded in maxFps. Baseline timings exclude detailed wrappers; profile/ablation samples are separate diagnostics.'};let browser,deadline,progress;
const pause=ms=>new Promise(ok=>setTimeout(ok,ms)),world=app.world.world;
for(const key of['step','snapshot']){const original=world[key];world[key]=function(...args){const at=performance.now();try{return original.apply(this,args);}finally{if(report.phase){const row=report.server[report.phase]??={step:[],snapshot:[]};row[key].push(performance.now()-at);}}};}
const summary=values=>{values.sort((a,b)=>a-b);return {calls:values.length,p50:values[values.length*.5|0]??0,p99:values[values.length*.99|0]??0,max:Math.max(0,...values)};};
async function startFrameTrace(browser){
 await browser.send('Tracing.start',{categories:'devtools.timeline,cc,gpu,disabled-by-default-skia',transferMode:'ReturnAsStream'});
}
async function finishFrameTrace(browser){
 const from=browser.events.length;
 await browser.send('Tracing.end');
 let complete;
 for(let attempt=0;attempt<100&&!complete;attempt++){
  complete=browser.events.slice(from).find(event=>event.method==='Tracing.tracingComplete');
  if(!complete)await pause(100);
 }
 assert(complete,'Browser trace timed out');
 const handle=complete.params.stream,parts=[];let bytes=0;
 try{
  for(;;){
   const part=await browser.send('IO.read',{handle,size:131072});
   const buffer=Buffer.from(part.data,part.base64Encoded?'base64':'utf8');
   bytes+=buffer.length;assert(bytes<32*1048576,'Trace exceeded 32 MiB');parts.push(buffer);
   if(part.eof)break;
  }
 }finally{await browser.send('IO.close',{handle});}
 return Buffer.concat(parts);
}
async function walkFixedRoute(world,actor){
 const original=world.step,points=[];
 let done;
 const finished=new Promise(resolve=>{done=resolve;});
 world.step=function(dt){
  const direction=Math.floor(points.length/16)%2===0?1:-1;
  // Drive one simulation tick while the browser keeps ownership of its input sequence.
  const liveInput=actor.input,liveTime=actor.inputTime;
  actor.input={...liveInput,moveX:direction,moveY:0,run:false};actor.inputTime=world.time;
  try{original.call(world,dt);}finally{actor.input=liveInput;actor.inputTime=liveTime;}
  const p=world.point(actor);
  points.push([p.x,p.y,p.z]);
  if(points.length===128){world.step=original;done();}
 };
 let timer;
 try{
  await Promise.race([finished,new Promise((_,reject)=>{
   timer=setTimeout(()=>reject(Error('Fixed walking route timed out')),45000);
  })]);
 }finally{
  clearTimeout(timer);world.step=original;
 }
 return points;
}

function cpuSummary(profile){const nodes=new Map(profile.nodes.map(n=>[n.id,n])),parents=new Map();for(const n of profile.nodes)for(const c of n.children??[])parents.set(c,n.id);const self=new Map(),inclusive=new Map();for(let i=0;i<profile.samples.length;i++){const id=profile.samples[i],dt=profile.timeDeltas[i]??0;self.set(id,(self.get(id)??0)+dt);for(let p=id;p;p=parents.get(p))inclusive.set(p,(inclusive.get(p)??0)+dt);}const total=profile.timeDeltas.reduce((a,b)=>a+b,0),rows=source=>[...source].sort((a,b)=>b[1]-a[1]).slice(0,22).map(([id,us])=>{const f=nodes.get(id).callFrame;return {name:f.functionName||'(anonymous)',file:f.url.replace(/^http:\/\/127\.0\.0\.1:\d+/,'').replace(/\?.*/,''),line:f.lineNumber+1,ms:us/1000,percent:us/total*100};});return {self:rows(self),inclusive:rows(inclusive)};}
try{
 const{port}=await app.listen(0),base='http://127.0.0.1:'+port,account='lag-audit',c=app.world.store.createCharacter(account,{name:'Lag Explorer',sex:'male'}),start={x:219.5,y:364.5,z:1.205};app.world.store.change(account,c.id,d=>{d.position=start;});
 const key=await readFile(resolve(directory,'world/local-secret'),'utf8'),ticket=mintWorldTicket({account,scope:'world',characterId:c.id},key,Math.floor(Date.now()/1000)),entry=await(await fetch(base+'/world/api/enter',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket})})).json();assert(entry.token);
 browser=await reviewBrowser(output,{args:['--disable-component-update','--disable-features=OptimizationHints,OptimizationGuideModelDownloading','--disable-gpu-shader-disk-cache','--disk-cache-size=1048576','--media-cache-size=1']});deadline=setTimeout(()=>void browser.close(),8*60000);progress=setInterval(()=>console.log('Lag audit: '+report.phase),15000);await browser.send('Network.enable');await browser.send('Performance.enable');await browser.send('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false});await browser.navigate(base+'/');
 const wait=async expression=>{for(let i=0;i<400;i++){if(await browser.evaluate(expression))return;const failure=await browser.evaluate('window.auditError');if(failure)throw Error(failure);await pause(200);}throw Error('Timeout '+expression);};await wait("Boolean(document.querySelector('.world-login'))");report.phase='entry';const entered=performance.now();await browser.evaluate(`window.entryPromise=import('/pirates/modules/world/web/client.mjs').then(m=>m.mountWorld({element:document.body,maxFps:${maxFps},token:${JSON.stringify(entry.token)},characterId:${JSON.stringify(c.id)},onExit(){},onGames(){}})).then(h=>window.qa=h).catch(e=>window.auditError=e.stack);true`);await wait('Boolean(window.qa)');report.entryMs=performance.now()-entered;if(!frameBudget)assert(await browser.evaluate('!qa.renderer.cameraFailed'), 'Entry must prepare both camera modes successfully');assert(!await browser.evaluate('qa.renderer.modelsOnly'), 'This historical native P45 comparison needs a sprite renderer. Use world/scripts/bench-browser.mjs for the current model cameras.');await browser.evaluate((await readFile(new URL('./lag-probe.mjs',import.meta.url),'utf8')).replace('export function','function')+';installLagProbe(qa)');
 const actor=world.crew.find(a=>a.id===c.id),mode=async value=>{await browser.evaluate(`qa.renderer.setCameraMode(${JSON.stringify(value)});true`);await wait(`qa.renderer.cameraController.mode===${JSON.stringify(value)}&&!qa.renderer.cameraLoading&&!qa.renderer.cameraController.transition`);},sample=async(name,ms=3500,detailed=false,move=false)=>{report.phase=name;await browser.evaluate(`lagProbe.start(${JSON.stringify(name)},${detailed});true`);if(typeof move==='function')await move();else if(move){for(const k of['d','a','d','a']){await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key:k,code:'Key'+k.toUpperCase()});await pause(ms/4);await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key:k,code:'Key'+k.toUpperCase()});}}else await pause(ms);const result=await browser.evaluate('lagProbe.finish()');report.scenarios.push(result);await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({name,fps:result.fps,p99:result.gap.p99,cpu:result.cpu.p99,missing:result.missingFrames,nativeError:result.native.error}));return result;};

 if(frameBudget){
  report.browser=await browser.send('Browser.getVersion');
  report.presentation=await browser.evaluate('qa.renderer.presentation.value');
  assert(Math.abs(await browser.evaluate('qa.renderer.targetFrameMs')-1000/maxFps)<.001);
  report.entryCameraFallback=await browser.evaluate('Boolean(qa.renderer.cameraFailed)');
  for(const camera of ['p45','third']){
   report.phase='select-'+camera;
   if(camera==='third'){
    await browser.evaluate("qa.renderer.setCameraMode('third');true");
    await wait("!qa.renderer.cameraLoading&&!qa.renderer.cameraController.transition");
    if(!await browser.evaluate("qa.renderer.perspectiveActive&&qa.renderer.cameraController.mode==='third'")){
     report.thirdUnavailable=true;continue;
    }
   }
   world.place(actor,start);
   await wait("qa.renderer.landClient.world&&qa.renderer.landClient.stats.pending===0");
   await pause(2000);
   if(pairedFloorCache){
    // Compare the same stationary scene in one browser. Reverse the order on the second pair.
    for(const [index,enabled] of [false,true,true,false].entries()){
     await browser.evaluate('qa.renderer.floorVisibilityCache='+ (enabled?'{}':'undefined')+';true');
     await pause(500);
     const sampleName=camera+'-'+(enabled?'cached':'uncached')+'-'+index;
     await sample(sampleName,4000);
    }
    let controlPath;
    for(const enabled of (camera==='p45'?[false,true]:[true,false])){
     world.place(actor,start);
     await browser.evaluate('qa.renderer.floorVisibilityCache='+(enabled?'{}':'undefined')+';true');
     await pause(1500);
     let points;
     const row=await sample(camera+'-route-'+(enabled?'cached':'uncached'),0,false,async()=>{
      points=await walkFixedRoute(world,actor);
     });
     assert(points.some(p=>Math.abs(p[0]-start.x)>.5),'The replay must move the character');
     if(controlPath)assert.deepEqual(points,controlPath,'The paired runs must traverse identical positions on all 128 ticks');
     controlPath=points;
     row.route={ticks:points.length,waypoints:points.filter((_,i)=>(i+1)%16===0)};
    }
    await browser.evaluate('qa.renderer.floorVisibilityCache={};true');
    continue;
   }
   await pause(1500);
   await sample(camera+'-idle',4000);
   await sample(camera+'-walk',4500,false,true);
   await browser.send('Profiler.enable');await browser.send('Profiler.start');
   await sample(camera+'-diagnostic',2500,true);
   const profile=(await browser.send('Profiler.stop')).profile;
   await writeFile(resolve(output,camera+'.cpuprofile'),JSON.stringify(profile));
   report[camera+'Cpu']=cpuSummary(profile);
   await browser.send('HeapProfiler.enable');
   await browser.send('HeapProfiler.startSampling',{samplingInterval:32768,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true});
   await pause(1800);
   const allocations=(await browser.send('HeapProfiler.stopSampling')).profile;
   await writeFile(resolve(output,camera+'.heapprofile'),JSON.stringify(allocations));
   await startFrameTrace(browser);
   await pause(1500);
   await writeFile(resolve(output,camera+'-timeline.json.gz'),gzipSync(await finishFrameTrace(browser)));
   if(camera==='third')report.gpu=await browser.evaluate("(()=>{const gl=qa.renderer.perspective.renderer.getContext(),d=gl.getExtension('WEBGL_debug_renderer_info');return d?gl.getParameter(d.UNMASKED_RENDERER_WEBGL):null})()");
  }
 }else if(process.env.WORLD_LAG_FOCUS==='optimized'){
 await pause(1000);await sample('rook-optimized-idle',2000);await sample('rook-optimized-roof-walk',5000,true,true);await pause(600);const settled=await sample('rook-optimized-settled',2000,true);assert.equal(settled.missingFrames,0);assert.equal(settled.native.failedSectors.length,0);
 const toggleAt=performance.now();await mode('third');report.warmToggleMs=performance.now()-toggleAt;await sample('rook-optimized-3d',2000);await mode('p45');
 await browser.evaluate(`(()=>{const n=qa.renderer.nativeCoastView,original=n.fetch;window.nativeFault={calls:0,range:null};n.fetch=async(...args)=>{if(String(args[0]).includes('/sectors.bin')){nativeFault.range??=args[1].headers.Range;if(args[1].headers.Range===nativeFault.range&&nativeFault.calls++<3)throw new TypeError('Diagnostic interrupted burst');}return original(...args);};n.source(null);return true;})()`);
 await wait('nativeFault.calls>=3&&qa.renderer.nativeCoastView.sectorFailed.size>0');report.cooldownObserved=true;await pause(3500);const recovery=await sample('native-burst-recovered',2000);assert.equal(recovery.native.failedSectors.length,0);assert.equal(recovery.missingFrames,0);assert.equal(recovery.native.error,null);report.faultCalls=await browser.evaluate('nativeFault.calls');assert(report.faultCalls>3);
 await browser.screenshot('optimized-p45');
 }else if(process.env.WORLD_LAG_FOCUS==='followup'){
const city=world.atlas.cities.find(c=>c.id==='thais')??world.atlas.cities[1];world.place(actor,city.spawn??city.point);await pause(2200);await sample('city-p45-stationary',3500);
await browser.evaluate('window.savedMini=qa.renderer.drawMinimap;qa.renderer.drawMinimap=()=>{};true');await sample('city-p45-without-minimap-redraw',3500);await browser.evaluate('qa.renderer.drawMinimap=savedMini;true');
await browser.evaluate('qa.renderer.canvas.style.willChange="transform";qa.renderer.canvas.style.transform="translateZ(0)";true');await pause(500);await sample('city-p45-promoted-canvas',3500);await browser.evaluate('qa.renderer.canvas.style.willChange="";qa.renderer.canvas.style.transform="";true');
await mode('third');await pause(1500);await sample('city-3d-stationary',3500);
await mode('p45');world.place(actor,{x:226.5,y:362.5,z:-.65});await pause(2500);await sample('cave-p45-stationary',3500,true);assert(!actor.dead&&!actor.flight&&!actor.water,'Cave timing must retain grounded actor');await mode('third');await pause(1200);await sample('cave-3d-stationary',3500);assert(Math.abs(world.point(actor).z+.65)<.01,'Cave timing must remain underground');
}else{
 await pause(1500);await sample('rook-p45-idle');await sample('rook-p45-walk',4000,false,true);
 await browser.send('Profiler.enable');await browser.send('Profiler.start');await sample('rook-p45-profile',4500,true,true);let cpu=(await browser.send('Profiler.stop')).profile;report.p45Cpu=cpuSummary(cpu);await writeFile(resolve(output,'p45.cpuprofile'),JSON.stringify(cpu));
 await browser.evaluate('window.savedStandby=qa.renderer.maintainPerspective;qa.renderer.maintainPerspective=()=>{};true');await sample('rook-p45-no-standby',3500,false,true);await browser.evaluate('qa.renderer.maintainPerspective=savedStandby;true');
 await browser.evaluate('window.savedUpdate=qa.renderer.landClient.update;qa.renderer.landClient.update=function(p,s){this.point=p;this.state=s;if(!this.world||!p)return;this.world.applyDoors(s);for(let x=Math.max(0,Math.floor((p.x-36)/32));x<=Math.floor((p.x+36)/32);x++)for(let y=Math.max(0,Math.floor((p.y-36)/32));y<=Math.floor((p.y+36)/32);y++)this.geometry.get(x+":"+y);this.pump();};true');await sample('rook-p45-prefetch-without-shape-allocation',3500,false,true);await browser.evaluate('qa.renderer.landClient.update=savedUpdate;true');
 await browser.evaluate('window.savedNative=qa.renderer.nativeCoastView.draw;qa.renderer.nativeCoastView.draw=()=>{};true');await sample('rook-p45-no-terrain',3500,false,true);await browser.evaluate('qa.renderer.nativeCoastView.draw=savedNative;true');
 world.place(actor,start);await mode('third');await pause(1200);await sample('rook-3d-idle');await sample('rook-3d-walk',4000,false,true);await browser.send('Profiler.start');await sample('rook-3d-profile',3500,true,true);cpu=(await browser.send('Profiler.stop')).profile;report.thirdCpu=cpuSummary(cpu);
 report.gpu=await browser.evaluate("(()=>{const gl=qa.renderer.perspective.renderer.getContext(),d=gl.getExtension('WEBGL_debug_renderer_info');return {renderer:d?gl.getParameter(d.UNMASKED_RENDERER_WEBGL):null,visibility:document.visibilityState,canvas:qa.renderer.ctx.getContextAttributes?.(),presentation:qa.renderer.presentation.value};})()");
 await mode('p45');await pause(500);world.place(actor,{x:226.5,y:362.5,z:-.65});await pause(1500);await sample('sewer-p45-cold',4000,false,false);await sample('sewer-p45-warm',3500,true);assert(!actor.dead&&!actor.flight&&!actor.water&&Math.abs(world.point(actor).z+.65)<.01,'Sewer samples must retain the grounded cave fixture');
 await mode('third');await pause(1000);await sample('sewer-3d-warm');
 await mode('p45');const city=world.atlas.cities.find(c=>c.id==='thais')??world.atlas.cities[1];world.place(actor,city.spawn??city.point);await pause(800);await sample('city-p45-cold',4500,false,true);await sample('city-p45-warm',3500,true);await browser.screenshot('city-p45');
await startFrameTrace(browser);await sample('city-p45-native-trace',3000);const trace=await finishFrameTrace(browser),events=JSON.parse(trace).traceEvents,threads=new Map(events.filter(e=>e.name==='thread_name').map(e=>[e.pid+':'+e.tid,e.args.name])),groups=new Map();for(const e of events)if(e.ph==='X'&&e.dur){const k=(threads.get(e.pid+':'+e.tid)??e.tid)+':'+e.name,g=groups.get(k)??{name:e.name,thread:threads.get(e.pid+':'+e.tid),count:0,ms:0,max:0};g.count++;g.ms+=e.dur/1000;g.max=Math.max(g.max,e.dur/1000);groups.set(k,g);}report.nativeTrace={bytes:trace.length,note:'Nested native durations overlap; do not sum as exclusive CPU.',events:[...groups.values()].sort((a,b)=>b.ms-a.ms).slice(0,45)};await writeFile(resolve(output,'native-trace.json.gz'),gzipSync(trace));
await mode('third');await pause(1300);await sample('city-3d-warm');
 // One interrupted request in an isolated view reproduces recovery behavior without changing live assets.
 await mode('p45');await browser.evaluate(`(()=>{const n=qa.renderer.nativeCoastView;window.fetchFault={calls:0};const original=n.fetch;n.fetch=async(...args)=>{if(String(args[0]).includes('/sectors.bin')&&fetchFault.calls++===0)throw new TypeError('Diagnostic interrupted fetch');return original(...args);};n.source(null);return true;})()`);world.place(actor,start);await pause(3500);report.interruptedFetch=await sample('p45-one-interrupted-sector',4000,false);await browser.screenshot('interrupted-sector');

 }
 report.phase=null;report.server=Object.fromEntries(Object.entries(report.server).map(([k,v])=>[k,{step:summary(v.step),snapshot:summary(v.snapshot)}]));report.failures=browser.events.filter(e=>e.method==='Network.responseReceived'&&e.params.response.status>=400).map(e=>({status:e.params.response.status,url:e.params.response.url.replace(/\?.*/, '')}));report.exceptions=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails.text);if(frameBudget)assert(!report.exceptions.length&&!report.failures.length,'Frame benchmark recorded browser or HTTP errors');report.completed=true;await browser.evaluate('qa.dispose();true');
}catch(error){report.error=error.stack;process.exitCode=1;console.error(error.stack);}
finally{report.phase=null;await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));clearInterval(progress);clearTimeout(deadline);await browser?.close();await app.close();await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));}
