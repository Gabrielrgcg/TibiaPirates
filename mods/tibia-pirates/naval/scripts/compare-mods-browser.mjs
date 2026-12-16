import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Session} from 'node:inspector/promises';
import {spawn,spawnSync} from 'node:child_process';
import {openSync,closeSync} from 'node:fs';
import {createShipWarsServer} from '../server.mjs';
import {createBountyCampaignServer} from '../bounties-server.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
import {BOUNTY_ACTS} from '../src/bounty-rules.mjs';
import {SnapshotEncoder} from '../src/snapshot-codec.mjs';
import {terrainBody} from '../src/bounty-map.mjs';
import {icePlacement} from '../src/iceberg-models.mjs';
import {breachAuditSnapshot} from './breach-audit-fixture.mjs';
import {createFishingServer} from '../../fishing/server.mjs';
import {navalFixture,fishingFixture,configureStress,commonSnapshot,NAVAL_SCENES,FISHING_SCENES} from './mod-audit-fixtures.mjs';
import {distribution,summarizeFrames,auditHtml,validateAuditView} from './performance-audit.mjs';

const output=resolve(process.argv[2]??'build/test-results/mod-audit');await mkdir(output,{recursive:true});
const reference=process.env.AUDIT_REFERENCE_DIR&&resolve(process.env.AUDIT_REFERENCE_DIR);
const group=process.env.AUDIT_GROUP??'native',modes=(process.env.AUDIT_CAMERAS??'p45,third').split(','),duration=Number(process.env.AUDIT_SECONDS??8),warmup=Number(process.env.AUDIT_WARMUP??3);
const configs=[];
const add=(game,scene,profile='matched',act=0)=>configs.push({game,scene,profile,act,dpr:profile==='high-dpr'?1.5:1});
if(group==='native')for(const game of ['arcade','naval','fishing'])add(game,game==='arcade'?'route':'default','native');
else if(group==='arcade')for(const act of (process.env.AUDIT_ACTS??'0,1,2,3,4,5').split(',').map(Number))for(const scene of ['route','battle-stress'])add('arcade',scene,'matched',act);
else if(group==='naval')for(const scene of NAVAL_SCENES)add('naval',scene);
else if(group==='fishing')for(const scene of (process.env.AUDIT_SCENES??FISHING_SCENES.join(',')).split(','))add('fishing',scene);
else if(group==='common')for(const game of ['arcade','naval','fishing'])add(game,game==='arcade'?'route':game==='naval'?'calm-2':'shallows','common');
else if(group==='high-dpr'){add('arcade','battle-stress','high-dpr',5);add('naval','turning-combat-3','high-dpr');add('fishing','kraken','high-dpr');}
else throw Error('Unknown audit group: '+group);
const cases=configs.flatMap(c=>modes.map(camera=>({...c,camera}))).filter(c=>(!process.env.AUDIT_GAMES||process.env.AUDIT_GAMES.split(',').includes(c.game))&&(!process.env.AUDIT_SCENES||process.env.AUDIT_SCENES.split(',').includes(c.scene)));
if(!process.env.AUDIT_CHILD&&cases.length>1){
 const batch={group,node:process.version,browser:null,viewport:{width:1920,height:960},durationSeconds:duration,warmupSeconds:warmup,isolatedCamera:true,isolatedBrowser:true,isolatedNode:true,profiled:process.env.AUDIT_PROFILE==='1',started:new Date().toISOString(),results:[],errors:[],failures:[]};
 for(const [index,config]of cases.entries()){
  const directory=resolve(output,`case-${index+1}-${config.game}-${config.act}-${config.scene}-${config.camera}`);await mkdir(directory,{recursive:true});
  const log=openSync(resolve(directory,'run.log'),'w');console.log('Case '+(index+1)+'/'+cases.length+' '+JSON.stringify(config));
  const child=spawn(process.execPath,[resolve(process.argv[1]),directory],{env:{...process.env,AUDIT_CHILD:'1',AUDIT_GAMES:config.game,AUDIT_ACTS:String(config.act),AUDIT_SCENES:config.scene,AUDIT_CAMERAS:config.camera},stdio:['ignore',log,log],windowsHide:true});
  let forced=false;const timeout=setTimeout(()=>{forced=true;if(process.platform==='win32')spawnSync('taskkill',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});else child.kill('SIGKILL');},120000);
  const code=await new Promise((ok,fail)=>{child.once('exit',ok);child.once('error',fail);});clearTimeout(timeout);closeSync(log);
  let result;try{result=JSON.parse(await readFile(resolve(directory,'results.json'),'utf8'));}catch{}
  if(code===0&&result?.finished&&result.results.length===1&&!result.errors.length){batch.browser??=result.browser;batch.results.push({...result.results[0],artifactDirectory:directory.slice(output.length+1)});}
  else batch.failures.push({...config,exitCode:code,forced,directory:directory.slice(output.length+1),reason:result?.errors?.join('; ')||'Case did not complete before its deadline; see run.log'});
  await writeFile(resolve(output,'results.json'),JSON.stringify(batch,null,2));await writeFile(resolve(output,'report.html'),auditHtml(batch));
 }
 batch.finished=new Date().toISOString();await writeFile(resolve(output,'results.json'),JSON.stringify(batch,null,2));await writeFile(resolve(output,'report.html'),auditHtml(batch));console.log(JSON.stringify({measured:batch.results.length,failed:batch.failures.length}));process.exit(batch.failures.length?1:0);
}
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const launch=()=>chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{}),args:['--disk-cache-size=1048576','--disable-gpu-shader-disk-cache']});
let browser;
const report={group,node:process.version,browser:null,viewport:{width:1920,height:960},durationSeconds:duration,warmupSeconds:warmup,isolatedCamera:true,isolatedBrowser:true,profiled:process.env.AUDIT_PROFILE==='1',started:new Date().toISOString(),results:[],errors:[]};
let activeServer;
const encode=SnapshotEncoder.prototype.encode;
SnapshotEncoder.prototype.encode=function(...args){const start=performance.now();try{return encode.apply(this,args);}finally{if(activeServer?.active)activeServer.encode.push(performance.now()-start);}};

function replaceOnce(source,before,after){assert.equal(source.split(before).length,2,'Instrumentation anchor drift: '+before);return source.replace(before,after);}
function commonControl(){const state=process.env.AUDIT_BREACH?breachAuditSnapshot(process.env.AUDIT_BREACH):commonSnapshot({crewCount:Number(process.env.AUDIT_CREW_COUNT??15),moving:process.env.AUDIT_IDLE_CREW!=='1'});if(process.env.AUDIT_NO_SPLASHES==='1')state.effects=[];
 if(process.env.AUDIT_LARGE_ICE==='1'){const ship=state.ships[0];state.map.islands=[terrainBody(icePlacement({id:'pixel-cap-ice',model:'iceberg-1',sizeM:50,x:ship.x+5,y:ship.y+24,heading:.42}))];state.icebergs=[];}
 return state;}
async function instrumentation(page,config){
 await page.route(/\/(?:src\/(?:frame-loop|arcade-client|snapshot-codec)|fishing\/src\/(?:client|perspective-renderer))\.mjs$/,async route=>{
  const path=new URL(route.request().url()).pathname;
  const entry=path.endsWith('/src/frame-loop.mjs')?'frame-loop':path.endsWith('/fishing/src/client.mjs')?'fishing':path.endsWith('/fishing/src/perspective-renderer.mjs')?'perspective':path.endsWith('/src/arcade-client.mjs')?'arcade':path.endsWith('/src/snapshot-codec.mjs')?'snapshot':null;
  if(!entry)return route.continue();
  const file=entry==='fishing'||entry==='perspective'?'mods/tibia-pirates/fishing/src/'+(entry==='fishing'?'client.mjs':'perspective-renderer.mjs'):'mods/tibia-pirates/naval/src/'+(entry==='frame-loop'?'frame-loop.mjs':entry==='snapshot'?'snapshot-codec.mjs':'arcade-client.mjs');
  let source;try{source=await readFile(reference?resolve(reference,file):file,'utf8');}catch(e){if(!reference||e.code!=='ENOENT')throw e;source=await readFile(file,'utf8');}
  if(entry==='frame-loop')source=replaceOnce(source,'try { frame(time); } finally { finished = now(); }','const auditStart=performance.now();try { frame(time); } finally { finished = now();globalThis.__modAudit?.tick(performance.now()-auditStart,auditStart); }');
  if(entry==='fishing')source=replaceOnce(source,'function animate(now){','function animate(now){const auditStart=performance.now();try{return auditAnimate(now);}finally{globalThis.__modAudit?.tick(performance.now()-auditStart,auditStart);}}\n  function auditAnimate(now){');
  if(entry==='arcade'&&config.profile!=='native'){
   const cap=source.match(/cinematic:false},maxFps:(?:30|60)\b/);assert.ok(cap,'Arcade render-cap instrumentation drift');
   source=replaceOnce(source,cap[0],'cinematic:false},maxFps:60');
  }
  if(entry==='snapshot')source=replaceOnce(source,'const state=decoder.receive(event,JSON.parse(data));onState(state);','const auditStart=performance.now();try{const state=decoder.receive(event,JSON.parse(data));onState(state);}finally{if(globalThis.__modAudit?.measuring)globalThis.__modAudit.receiveMs.push(performance.now()-auditStart);}');
  if(entry==='perspective')source=replaceOnce(source,'cinematic?.target??h.crewPosition(frame.player,frame.own,frame.alpha)','cinematic?.target??h.auditCameraAnchor?.(frame)??h.crewPosition(frame.player,frame.own,frame.alpha)');
  await route.fulfill({contentType:'text/javascript',body:source});
 });
 await page.addInitScript(()=>{
  const fetchOriginal=window.fetch;
  window.__auditNetwork={inputMs:[],errors:0};
  window.__auditWorkers=[];const OriginalWorker=window.Worker;
  window.Worker=class extends OriginalWorker{constructor(url,...args){super(url,...args);this.audit={url:String(url),started:performance.now(),readyMs:null,error:null,terminated:false};window.__auditWorkers.push(this.audit);this.addEventListener('message',e=>{if(e.data?.ready)this.audit.readyMs=performance.now()-this.audit.started;});this.addEventListener('error',e=>{this.audit.error=e.message??'worker error';});}terminate(){this.audit.terminated=true;return super.terminate();}};
  window.fetch=async function(input,...rest){const url=typeof input==='string'?input:input.url??String(input),isInput=url.endsWith('/api/input'),start=performance.now();try{const value=await fetchOriginal.call(this,input,...rest);if(isInput)window.__auditNetwork.inputMs.push(performance.now()-start);if(isInput&&!value.ok)window.__auditNetwork.errors++;return value;}catch(e){if(isInput)window.__auditNetwork.errors++;throw e;}};
 });
}
function serverMetrics(app,getWorld){
 const data={active:false,ticks:[],snapshots:[],encode:[],bytes:0,sseBytes:0,requests:0};
 app.server.on('request',(req,res)=>{
  const write=res.write,end=res.end;
  const count=chunk=>{if(data.active&&chunk){const bytes=Buffer.byteLength(chunk);data.bytes+=bytes;if(req.url.includes('/api/events'))data.sseBytes+=bytes;}};
  res.write=function(chunk,...rest){count(chunk);return write.call(this,chunk,...rest);};res.end=function(chunk,...rest){count(chunk);return end.call(this,chunk,...rest);};
  if(data.active)data.requests++;
 });
 let maintain=()=>{};
 return {data,setMaintain(fn){maintain=fn;},attach(){
  const world=getWorld(),step=world.step,snapshot=world.snapshot;
  world.step=function(dt){const start=performance.now();try{const result=step.call(this,dt);maintain(dt);return result;}finally{if(data.active)data.ticks.push(performance.now()-start);}};
  world.snapshot=function(){const start=performance.now();try{const value=snapshot.call(this);value.auditRevision=this.auditRevision;return value;}finally{if(data.active)data.snapshots.push(performance.now()-start);}};
 },start(){data.ticks=[];data.snapshots=[];data.encode=[];data.bytes=data.sseBytes=data.requests=0;data.start=performance.now();data.simStart=getWorld().time;data.active=true;activeServer=data;},stop(){data.active=false;const seconds=(performance.now()-data.start)/1000;return {seconds,tickMs:distribution(data.ticks),snapshotMs:distribution(data.snapshots),encodeMs:distribution(data.encode),ticks:data.ticks.length,snapshots:data.snapshots.length,simulationSeconds:getWorld().time-data.simStart,clockRatio:(getWorld().time-data.simStart)/seconds,sseKiBPerSecond:data.sseBytes/1024/seconds,responseKiBPerSecond:data.bytes/1024/seconds,requests:data.requests,snapshotBytes:Buffer.byteLength(JSON.stringify(getWorld().snapshot()))};}};
}
async function mount(page,config,address){
 await page.route('**/__mod_audit',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><style>html,body,#game{margin:0;width:100%;height:100%;overflow:hidden}</style><main id="game"></main>'}));
 await page.goto(`http://127.0.0.1:${address.port}/__mod_audit`);
 await page.evaluate(async game=>{
  const root=game==='fishing'?'/modules/naval':'';
  const {ShipWarsRenderer}=await import(root+'/src/renderer.mjs'),original=ShipWarsRenderer.prototype.frame;
  ShipWarsRenderer.prototype.frame=function(...args){window.__auditRenderer=this;return original.apply(this,args);};
  const element=document.querySelector('#game');
  if(game==='arcade')window.__auditClient=(await import('/src/arcade-client.mjs')).mountBountyCampaign({element});
  else window.__auditBoarding=(game==='fishing'?import('/modules/fishing/src/client.mjs').then(m=>m.mountFishing({element})):import('/src/avatar-client.mjs').then(m=>m.mountShipWars({element}))).then(h=>window.__auditClient=h);
 },config.game);
 if(config.game==='arcade'){await page.locator('#board').click();await page.locator('[data-slot="1"]').click();}
 else await page.locator('.naval-heroes-entry [data-hero="corsair"]').click();
 await page.waitForFunction(()=>Boolean(window.__auditRenderer?.state));
 if(config.game==='arcade')await page.waitForFunction(()=>Boolean(window.__auditRenderer.state.campaign?.profile?.id));
 if(config.game==='fishing')await page.waitForFunction(()=>window.__auditClient.state.phase==='live');
}
async function installProbe(page,config){
 await page.evaluate(config=>{
  const r=window.__auditRenderer;
  if(config.profile!=='native')r.configurePresentation({quality:'high',adaptive:false,cinematic:false,fov:70,waterPixelSize:config.waterPixelSize});
  const priorRaster=r.painter.onRaster;r.pixelAuditJobs=[];r.painter.onRaster=(ms,job)=>{priorRaster?.(ms,job);if(job.slots?.includes('island:pixel-cap-ice'))r.pixelAuditJobs.push({ms,width:job.width,height:job.height,density:job.sampling?.density??1});};
  if(config.noClip)r.clipAboveWaterHulls=()=>{};
  if(config.flatWater)r.water.paint=(ctx,view)=>{ctx.fillStyle='#134654';ctx.fillRect(0,0,view.width,view.height);};
  const anchored=config.profile!=='native'&&['battle-stress','vortex-fleet-5','turning-combat-3','sinking-2','storm-crowd','kraken','leviathan'].includes(config.scene);
  if(anchored)r.auditCameraAnchor=({player,own})=>{const local=player?.local??{x:-1,y:1},c=Math.cos(own.heading),s=Math.sin(own.heading);return {x:own.x+local.x*c-local.y*s,y:own.y+local.x*s+local.y*c,z:(own.heave??0)+.85};};
  const observe=r.cameraController.observe;
  r.cameraController.observe=function(input,now){const actor=input.actor;return observe.call(this,{...input,actor:actor?{...actor,water:null,krakenMotion:null,krakenGrab:false}:actor},now);};
  const audit=window.__modAudit={measuring:false,receiveMs:[],renderSerial:0,lastSerial:0,last:null,lastRead:0,lastBytes:0,reads:0,bytes:0,pickDuration:0,workerTimes:[],longTasks:[],methodTimes:{},samples:null,tick(full,start){
   if(this.armed){
    if(r.state.auditRevision!==this.targetRevision||r.cameraController.mode!==this.targetCamera||r.cameraController.transition){this.readyAt=null;return;}
    this.readyAt??=performance.now();if(performance.now()-this.readyAt<config.warmup*1000)return;
    this.armed=false;this.measuring=true;this.started=performance.now();this.lastRead=this.reads;this.lastBytes=this.bytes;this.pickDuration=0;this.rasterStart=r.painter.renders;this.crewStart=r.outfitPainter.renders;
    window.__auditNetwork.inputMs=[];window.__auditNetwork.errors=0;this.receiveMs=[];void window.__auditStarted();return;
   }
   if(!this.measuring)return;const s=this.samples;
   if(this.renderSerial===this.lastSerial){s.extraTicks.push(full);return;}this.lastSerial=this.renderSerial;
   if(this.last!==null)s.intervals.push(start-this.last);this.last=start;
   s.full.push(full);s.render.push(r.frameMs);s.readbacks.push(this.reads-this.lastRead);s.bytes.push(this.bytes-this.lastBytes);s.pick.push(this.pickDuration);this.pickDuration=0;this.lastRead=this.reads;this.lastBytes=this.bytes;
   const mode=r.perspectiveActive?'third':'p45',phase=(r.viewState??r.state)?.campaign?.phase;s.cameraModes[mode]=(s.cameraModes[mode]??0)+1;if(phase)s.campaignPhases[phase]=(s.campaignPhases[phase]??0)+1;
   const timer=r.perspective?.gpuTimer,ms=timer?.milliseconds;if(r.cameraController?.mode==='third'&&ms!==null&&Number.isFinite(ms)&&ms!==this.lastGpu){s.gpu.push(ms);this.lastGpu=ms;}
   const work=r.renderStats();for(const k of ['drawEntries','visibleCrew','culledProjectiles','culledSplashes'])if(Number.isFinite(work[k])){s.work[k]=(s.work[k]??0)+work[k];}
   const tiles=[...(r.waterBodies?.tiles.values()??[])],water=r.waterBodies?.stats();
   const fullPixels=tiles.reduce((n,t)=>n+t.width*t.height,0);
   for(const [key,value]of Object.entries({clipApplications:r.waterMasks?.applications??0,shadedPixels:water?.shadedPixels??fullPixels,uncroppedPixels:water?.uncroppedPixels??fullPixels}))s.composition[key]=(s.composition[key]??0)+value;
   s.maxPending=Math.max(s.maxPending,r.painter.pending.size);
   if(performance.now()-(this.progress??0)>5000){this.progress=performance.now();console.info('AUDIT: '+JSON.stringify({frames:s.full.length,elapsed:performance.now()-this.started,currentRenderer:r===window.__auditRenderer,cameras:s.cameraModes,phases:s.campaignPhases}));}
   if(performance.now()-this.started>=config.duration*1000&&s.full.length>=90||performance.now()-this.started>=20000){this.measuring=false;this.finished=true;this.resolve();}
  }};
  audit.canvasCopies={calls:0,bytes:0,ms:0,waterCalls:0,waterBytes:0};
  const storeRaster=r.painter.store;
  r.painter.store=function(key,raster){const start=performance.now(),image=storeRaster.call(this,key,raster);if(image instanceof HTMLCanvasElement){audit.canvasCopies.calls++;audit.canvasCopies.bytes+=raster.width*raster.height*4;audit.canvasCopies.ms+=performance.now()-start;if(raster.surface){audit.canvasCopies.waterCalls++;audit.canvasCopies.waterBytes+=raster.width*raster.height*4;}}return image;};
  const frame=r.frame;r.frame=function(...args){if(audit.finished)return;if(r.auditCameraAnchor){const state=window.__auditCommon??r.viewState??r.state,player=state?.crew.find(a=>a.id===r.selected),own=state?.ships.find(s=>s.team===player?.team);if(own)r.cinematicTarget=r.auditCameraAnchor({player,own});}audit.renderSerial++;return frame.apply(this,args);};
  audit.readbackSites={};
  for(const renderer of new Set([r.outfitPainter.renderer,r.perspective?.renderer].filter(Boolean))){const original=renderer.readRenderTargetPixels;renderer.readRenderTargetPixels=function(target,x,y,w,h,...rest){audit.reads++;audit.bytes+=w*h*4;const start=config.detailed&&audit.measuring?performance.now():null;try{return original.call(this,target,x,y,w,h,...rest);}finally{if(start!==null){const stack=new Error().stack.split('\n').slice(2,7).map(s=>s.replace(/http:\/\/127\.0\.0\.1:\d+/g,'')).join('\n');const site=audit.readbackSites[stack]??={calls:0,ms:0,bytes:0};site.calls++;site.ms+=performance.now()-start;site.bytes+=w*h*4;}}};}
  for(const method of ['aimAt','aimAtCreature','pickObject'])if(typeof r[method]==='function'){const original=r[method];r[method]=function(...args){const start=performance.now();try{return original.apply(this,args);}finally{if(audit.measuring)audit.pickDuration+=performance.now()-start;}};}
  const raster=r.painter.onRaster;r.painter.onRaster=(ms,job)=>{raster?.(ms,job);if(audit.measuring)audit.workerTimes.push({kind:job.kind,ms});};
  for(const method of config.detailed?['drawDeck','drawSplash','clipAboveWaterHulls','drawWake','drawWorldEntities','drawWaterEntities','drawBloodClouds','drawPennant','drawAnchors']:[])if(typeof r[method]==='function'){const original=r[method];r[method]=function(...args){const start=performance.now();try{return original.apply(this,args);}finally{if(audit.measuring)audit.methodTimes[method]=(audit.methodTimes[method]??0)+performance.now()-start;}};}
  try{audit.observer=new PerformanceObserver(list=>{if(audit.measuring)audit.longTasks.push(...list.getEntries().map(e=>e.duration));});audit.observer.observe({type:'longtask'});}catch{}
  const c=r.canvas,rect=c.getBoundingClientRect();c.dispatchEvent(new PointerEvent('pointerenter',{clientX:rect.width/2,clientY:rect.height/2,bubbles:true}));
  audit.pointer=setInterval(()=>{const b=c.getBoundingClientRect(),t=performance.now()/1000;c.dispatchEvent(new PointerEvent('pointermove',{clientX:b.x+b.width*(.5+.12*Math.sin(t)),clientY:b.y+b.height*(.45+.1*Math.cos(t)),bubbles:true}));},50);
 },{...config,waterPixelSize:Number(process.env.AUDIT_WATER_PIXEL_SIZE??1),duration,warmup,noClip:process.env.AUDIT_NO_WATER_CLIP==='1',flatWater:process.env.AUDIT_FLAT_WATER==='1',detailed:process.env.AUDIT_PROFILE==='1'});
}
async function measure(page,config,camera){
 return page.evaluate(async({config,camera,duration})=>{
  const r=window.__auditRenderer,a=window.__modAudit;
  a.samples={intervals:[],full:[],render:[],readbacks:[],bytes:[],gpu:[],pick:[],work:{},composition:{},cameraModes:{},campaignPhases:{},maxPending:0,extraTicks:[]};a.workerTimes=[];a.longTasks=[];a.methodTimes={};a.last=null;a.lastGpu=null;a.pickDuration=0;a.lastRead=a.reads;a.lastBytes=a.bytes;a.lastSerial=a.renderSerial;
  window.__auditNetwork.inputMs=[];window.__auditNetwork.errors=0;a.receiveMs=[];
  const common=window.__auditCommon,frame=r.frame;
  if(common){const started=performance.now();r.frame=function(now,dt){common.time=120+(performance.now()-started)/1000;return frame.call(this,now,dt);};}
  a.readbackSites={};a.finished=false;a.measuring=false;a.armed=true;a.readyAt=null;a.targetRevision=config.targetRevision;a.targetCamera=camera;
  const completion=new Promise((resolve,reject)=>{const timeout=setTimeout(()=>{a.measuring=false;a.finished=true;reject(Error('Audit game tick stalled'));},40000);a.resolve=()=>{clearTimeout(timeout);resolve();};});
  void window.__auditArmed();await completion;
  if(config.profiled)console.info('AUDIT: samples collected');
  if(common)r.frame=frame;
  const stats=r.perspective?.stats(),work=r.renderStats(),s=a.samples,gl=r.perspective?.renderer.getContext(),debug=gl?.getExtension('WEBGL_debug_renderer_info');
  const state=r.viewState??r.state;
  return {...s,pixelAudit:{jobs:r.pixelAuditJobs,waterOutput:{width:r.water.ocean?.accelerator?.canvas.width,height:r.water.ocean?.accelerator?.canvas.height},surfaces:[...r.waterBodies.frames.values()].map(f=>({width:f.width,height:f.height,density:f.surface.rasterDensity??1})),spriteCacheBytes:r.painter.cacheBytes,canvasCopies:a.canvasCopies,water:r.waterBodies.stats()},readbackSites:a.readbackSites,receiveMs:a.receiveMs,workerState:window.__auditWorkers,surfaceWorker:Boolean(r.painter.worker),workSums:s.work,workerTimes:a.workerTimes,longTasks:a.longTasks,methodTimes:a.methodTimes,rasters:r.painter.renders-a.rasterStart,crewRasters:r.outfitPainter.renders-a.crewStart,work,stats,input:window.__auditNetwork,
   context:{map:state.map.id,terrain:(state.map.islands??[]).length,ships:state.ships.length,crew:state.crew.length,movingCrew:state.crew.filter(a=>a.moving).length,creatures:state.creatures.length,arms:(r.viewArms??[]).length,shots:state.projectiles.length,effects:state.effects.length,
    rasterSize:r.outfitPainter.raster.size,quality:{...r.presentation.value},ratio:r.dpr,width:r.width,height:r.height,backingPixels:r.canvas.width*r.canvas.height,frameCapMs:r.targetFrameMs,graphics:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):null},
   failed:Boolean(r.cameraFailed),failureReason:r.failureReason};
 },{config,camera,duration});
}
function replaceWorld(old,fresh){
 const humans=old.crew.filter(a=>!a.bot).map(a=>({playerId:a.playerId,team:a.team,role:a.role,name:a.name,heroId:a.heroId})),id=old.id;
 Object.assign(old,fresh);old.id=id;
 for(const key of ['aftermath','marine','natureCall','krakenPlayers'])if(old[key])old[key].world=old;
 for(const human of humans)old.join(human.playerId,human);
}
try{
 for(const config of cases){
  browser=await launch();report.browser??=browser.version();config.profiled=report.profiled;
  let app,store;
  if(config.game==='arcade'){store=new BountyStore();app=createBountyCampaignServer({enabled:true,store});}
  else if(config.game==='naval')app=createShipWarsServer({matchFactory:()=>navalFixture('default')});
  else app=createFishingServer({dataPath:':memory:',development:true,experimentalCameras:true,expeditionFactory:options=>fishingFixture('default',options)});
  const address=await app.listen(0,'127.0.0.1'),page=await browser.newPage({viewport:report.viewport,deviceScaleFactor:config.dpr});page.setDefaultTimeout(60000);
  const session=await page.context().newCDPSession(page);await session.send('Performance.enable');
  if(report.profiled)await session.send('Profiler.enable');
  const localErrors=[];page.on('pageerror',e=>{localErrors.push(e.message);console.error('Browser error: '+e.stack);});page.on('console',m=>{if(m.type()==='error'){localErrors.push(m.text());console.error('Browser console: '+m.text());}else if(m.text().startsWith('AUDIT:'))console.log(m.text());});
  const getWorld=()=>config.game==='fishing'?[...app.rooms.values()][0].match:app.match;
  const server=serverMetrics(app,getWorld);
  let armed;await page.exposeFunction('__auditArmed',()=>armed?.());await page.exposeFunction('__auditStarted',()=>server.start());
  const watchdog=setTimeout(()=>{console.error('Private audit case exceeded 90 seconds: '+JSON.stringify(config));void browser.close();setTimeout(()=>process.exit(124),10000);},90000);
  try{
   if(reference)await page.route('**/*.mjs',async route=>{
    const path=new URL(route.request().url()).pathname,roots=[['/modules/ship-wars/','naval/'],['/modules/naval/','naval/'],['/modules/fishing/','fishing/'],['/fishing/','fishing/'],['/src/','naval/src/']];
    const entry=roots.find(([prefix])=>path.startsWith(prefix));
    if(entry){try{return route.fulfill({contentType:'text/javascript',body:await readFile(resolve(reference,'mods/tibia-pirates',entry[1]+path.slice(entry[0].length)))});}catch(e){if(e.code!=='ENOENT')throw e;}}
    return route.continue();
   });
   console.log('Mount '+JSON.stringify(config));await instrumentation(page,config);await mount(page,config,address);
   if(config.game==='arcade')for(let i=0;i<config.act;i++){const w=getWorld();store.clearCampaign(w.identity,w.profile.id,i,'standard','audit-unlock-'+i);}
   server.attach();await installProbe(page,config);
   if(config.game==='naval')await page.evaluate(teams=>{
    const host=document.querySelector('[data-hp="azure"]').parentElement,holder=document.createElement('div');holder.hidden=true;
    for(const team of teams)if(!document.querySelector('[data-hp="'+team+'"]'))for(const attribute of ['hp','hp-text','score']){const span=document.createElement('span');span.dataset[attribute==='hp-text'?'hpText':attribute]=team;holder.append(span);}
    host.append(holder);
   },navalFixture(config.scene).ships.map(s=>s.team));
   for(const camera of [config.camera]){
    console.log('Phase reset '+JSON.stringify({...config,camera}));
    let w=getWorld();
    if(config.game==='arcade'){
     w.campaignPhase='intro';const p=store.loadCampaign(w.identity,w.profile.id),actor=w.crew.find(a=>!a.bot);
     const result=w.campaignCommand(actor.playerId,{action:'sail',act:config.act,difficulty:'standard',seed:42,campaignId:p.id,revision:p.revision});assert.ok(result.ok,result.error);
    }
    w.auditRevision=(w.auditRevision??0)+1;
    console.log('Phase snapshot '+camera+' revision='+w.auditRevision);
    await page.waitForFunction(revision=>{const s=window.__auditRenderer.state;return s.auditRevision===revision&&['live','aftermath'].includes(s.phase)&&(!s.campaign||['approach','combat'].includes(s.campaign.phase));},w.auditRevision);
    await page.evaluate(({camera,common})=>{
     const r=window.__auditRenderer;r.snapshots.reset();r.update(r.state,r.selected,performance.now());r.cameraReady=false;r.setCameraMode(camera);r.skyMode='auto';
     if(common){common.crew.forEach((a,i)=>{a.id=i?'common-actor-'+i:r.selected;});window.__auditCommon=common;r.walker.sample=()=>null;r.snapshots.sample=()=>({state:common,before:common,alpha:1});}
    },{camera,common:config.profile==='common'?commonControl():null});
    console.log('Phase camera '+camera);
    await page.waitForFunction(camera=>{const r=window.__auditRenderer;return r.cameraController.mode===camera&&!r.cameraController.transition;},camera);
    console.log('Phase arm '+camera);
    console.log('Phase telemetry ready '+camera);
    const profiler=process.env.AUDIT_PROFILE==='1',serverProfiler=profiler?new Session():null;
    if(profiler){serverProfiler.connect();await serverProfiler.post('Profiler.enable');await serverProfiler.post('Profiler.start');await session.send('Profiler.start');}
    const heartbeat=process.env.AUDIT_DEBUG==='1'?setInterval(()=>{console.log('Probe requested');void page.evaluate(()=>({hidden:document.hidden,serial:window.__modAudit.renderSerial,frames:window.__modAudit.samples?.full.length,same:window.__auditRenderer===window.__auditClient?.renderer,mode:window.__auditRenderer.cameraController.mode,phase:window.__auditRenderer.state.campaign?.phase,errors:window.__auditRenderer.failureReason})).then(value=>console.log('Probe '+JSON.stringify(value)),error=>console.log('Probe error '+error.message));},10000):null;
    const ready=new Promise(ok=>armed=ok),targetRevision=w.auditRevision+1,measurement=measure(page,{...config,targetRevision},camera);await ready;
    if(config.game!=='arcade'){const fresh=config.game==='naval'?navalFixture(config.scene):fishingFixture(config.scene,{loadout:w.loadout,id:w.id});replaceWorld(w,fresh);if(config.game==='fishing')w.start();}
    const maintain=configureStress(w,config.scene,config.game);server.setMaintain(maintain);maintain(0);w.auditRevision=targetRevision;
    console.log('Phase scene published '+camera+' revision='+targetRevision);
    let raw;try{raw=await measurement;}finally{clearInterval(heartbeat);}const serverResult=server.stop();
    if(profiler){const name=`${config.game}-${config.act}-${config.scene}-${camera}-${config.profile}`;const {profile}=await session.send('Profiler.stop');await writeFile(resolve(output,name+'.cpuprofile'),JSON.stringify(profile));const backend=await serverProfiler.post('Profiler.stop');serverProfiler.disconnect();await writeFile(resolve(output,name+'.server.cpuprofile'),JSON.stringify(backend.profile));}
    const {metrics:browserMetrics}=await session.send('Performance.getMetrics');await session.detach();
    validateAuditView({camera,...raw},config.game==='arcade'&&config.profile!=='common'?(config.scene==='route'?'approach':'combat'):null);
    const metrics=summarizeFrames(raw),map=config.game==='arcade'?BOUNTY_ACTS[config.act].title:config.game==='fishing'?({shallows:'Sunlit Shoals',open:'Bluewater Reach',deep:'The Black Trench'}[config.scene]??'Deepwater Hunting Grounds'):'The Sundered Sea';
    const result={game:config.game,map,scenario:config.profile==='common'?'same-content-control':config.scene,camera,profile:config.profile,dpr:config.dpr,act:config.act,sampling:'prearmed',diagnosticOverrides:{noSplashes:process.env.AUDIT_NO_SPLASHES==='1',noWaterClip:process.env.AUDIT_NO_WATER_CLIP==='1',flatWater:process.env.AUDIT_FLAT_WATER==='1'},cameraFocus:['battle-stress','vortex-fleet-5','turning-combat-3','sinking-2','storm-crowd','kraken','leviathan'].includes(config.scene)&&config.profile!=='native'?'ship-local':'player',cameraModes:raw.cameraModes,campaignPhases:raw.campaignPhases,metrics,server:serverResult,
     work:raw.work,context:raw.context,pixelAudit:raw.pixelAudit,compositionPerFrame:Object.fromEntries(Object.entries(raw.composition).map(([k,v])=>[k,v/metrics.frames])),perspective:raw.stats,rasters:raw.rasters,crewRasters:raw.crewRasters,maxPending:raw.maxPending,meanWork:Object.fromEntries(Object.entries(raw.workSums).map(([k,v])=>[k,v/metrics.frames])),extraTickMs:distribution(raw.extraTicks),
     inputMs:distribution(raw.input.inputMs),inputErrors:raw.input.errors,receiveMs:distribution(raw.receiveMs),surfaceWorker:raw.surfaceWorker,workerState:raw.workerState,workerJobMs:distribution(raw.workerTimes.map(j=>j.ms)),workerJobs:raw.workerTimes.length,longTasks:{count:raw.longTasks.length,ms:distribution(raw.longTasks)},
     readbackSites:raw.readbackSites,methodMsPerTick:Object.fromEntries(Object.entries(raw.methodTimes).map(([k,v])=>[k,v/metrics.frames])),jsHeapMiB:(browserMetrics.find(m=>m.name==='JSHeapUsedSize')?.value??0)/2**20,failed:raw.failed,errors:[...localErrors]};
    report.results.push(result);console.log(JSON.stringify(result));
    await writeFile(resolve(output,'results.json'),JSON.stringify(report,null,2));
    const name=`${config.game}-${config.act}-${config.scene}-${camera}-${config.profile}`;
    if(process.env.AUDIT_SCREENSHOTS==='1')try{await page.screenshot({path:resolve(output,name+'.jpg'),type:'jpeg',quality:70,animations:'disabled',timeout:10000});}catch(error){result.screenshotError=error.message;console.warn('Screenshot unavailable: '+error.message);}
    await writeFile(resolve(output,'results.json'),JSON.stringify(report,null,2));await writeFile(resolve(output,'report.html'),auditHtml(report));
    assert.equal(raw.failed,false,raw.failureReason);assert.deepEqual(localErrors,[]);
   }
  }catch(error){report.errors.push(error.message);console.error('Audit case failed: '+JSON.stringify(config)+'\n'+error.stack);throw error;}
  finally{report.errors.push(...localErrors);await browser.close();await app.close();store?.close();clearTimeout(watchdog);}
 }
}finally{
 report.finished=new Date().toISOString();await writeFile(resolve(output,'results.json'),JSON.stringify(report,null,2));await writeFile(resolve(output,'report.html'),auditHtml(report));if(browser?.isConnected())await browser.close();
}
