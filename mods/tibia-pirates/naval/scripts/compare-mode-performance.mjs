import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile,writeFile,mkdir,readdir,copyFile} from 'node:fs/promises';
import {resolve,dirname,extname,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {FishingExpedition} from '../../fishing/src/simulation.mjs';
import {BountyCampaign} from '../src/bounty-campaign.mjs';
import {OCEAN_EFFECTS,SEA_STATES} from '../src/ocean-effects.mjs';
import {reviewBrowser} from './review-browser.mjs';

const folder=resolve(process.argv[2]??'build/mode-performance'),root=resolve('mods/tibia-pirates');
const reference=resolve(folder,'reference');await mkdir(folder,{recursive:true});
const capture=process.argv.includes('--capture');
if(capture){
 const hashes=[];
 async function visit(path){for(const e of await readdir(path,{withFileTypes:true})){if(['node_modules','vendor','assets'].includes(e.name))continue;const p=resolve(path,e.name);if(e.isDirectory())await visit(p);else if(e.name.endsWith('.mjs')){const relative=p.slice(root.length+1),out=resolve(reference,relative);await mkdir(dirname(out),{recursive:true});await copyFile(p,out);hashes.push({path:relative,sha256:createHash('sha256').update(await readFile(p)).digest('hex')});}}}
 await visit(resolve(root,'naval/src'));await visit(resolve(root,'fishing/src'));await writeFile(resolve(folder,'sources.json'),JSON.stringify(hashes,null,2));
 const naval=new ShipWarsMatch({seed:42,bots:false}),fishing=new FishingExpedition({seed:42,bots:false});fishing.join('fixture');fishing.start();
 const worlds={naval,fishing,arcade:new BountyCampaign({seed:42}),final:new BountyCampaign({seed:42,index:5})};
 const fixtures={};for(const [name,w]of Object.entries(worlds)){const s=w.snapshot();s.phase='live';s.time=30;fixtures[name]=s;}
 await writeFile(resolve(folder,'fixtures.json'),JSON.stringify(fixtures));console.log('Captured reference sources and native fixtures.');process.exit();
}
const fixtures=JSON.parse(await readFile(resolve(folder,'fixtures.json'))),results=[];
const updated={naval:new ShipWarsMatch({seed:42,bots:false}),fishing:new FishingExpedition({seed:42,bots:false})};updated.fishing.join('fixture');updated.fishing.start();
const cases=(process.env.MODE_PERF_CASES??'fishing,matched-fishing,matched-naval,naval,naval-no-vortex,naval-near-vortex,naval-fish-crowd,naval-half-crowd,naval-no-fish,naval-large-bounds,naval-one-ship,naval-one-crew,naval-walking,arcade,arcade-no-terrain,arcade-capped,final,naval-third').split(',');
let current;const pixelReferences=new Map(),pixelChecks=[];
const experiment={water075:{scale:.75,oldCrew:true},water050:{scale:.5,oldCrew:true},crew:{scale:1},combined075:{scale:.75},combined050:{scale:.5},adaptive:{scale:1,auto:true}};
const mime={'.mjs':'text/javascript','.js':'text/javascript','.json':'application/json','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.glb':'model/gltf-binary'};
const server=http.createServer(async(req,res)=>{try{
 const url=new URL(req.url,'http://localhost');if(url.pathname==='/fixture'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify(current));}
 if(url.pathname==='/bench'){res.setHeader('Content-Type','text/html');return res.end(`<!doctype html><link rel="icon" href="data:,"><style>html,body{margin:0;overflow:hidden}canvas{width:100vw;height:100vh}.dw-perspective{position:fixed;inset:0;pointer-events:none}</style><canvas></canvas><script type="module">
 const f=await fetch('/fixture').then(r=>r.json()),prefix='/'+f.variant;
 const {hydrateSnapshot}=await import(prefix+'/naval/src/snapshot-codec.mjs');f.state=hydrateSnapshot(f.state);
 const {loadShipModels}=await import(prefix+'/naval/src/renderer.mjs'),{loadHeroAppearances}=await import(prefix+'/naval/src/hero-appearance.mjs');
 const Type=f.renderer==='fishing'?(await import(prefix+'/fishing/src/renderer.mjs')).FishingRenderer:(await import(prefix+'/naval/src/mythic-renderer.mjs')).MythicMarineRenderer;
 const r=window.renderer=new Type(document.querySelector('canvas'),await loadShipModels(),await fetch(prefix+'/fishing/assets/creatures.json').then(r=>r.json()),{outfitPainter:await loadHeroAppearances({enemies:f.renderer!=='fishing'}),maxFps:240});
 // Compare the same worker path; module startup and cold shader compilation are outside timing.
 if(r.painter.worker){clearTimeout(r.painter.workerTimer);await new Promise((ok,fail)=>{const worker=r.painter.worker,handler=worker.onmessage,timer=setTimeout(()=>fail(Error('Benchmark surface worker startup timeout')),20000);worker.onmessage=e=>{handler(e);if(e.data.ready){clearTimeout(timer);worker.onmessage=handler;ok();}};worker.addEventListener('error',()=>{clearTimeout(timer);fail(Error('Benchmark surface worker startup failed'));},{once:true});});}
 r.configurePresentation({quality:'high',adaptive:false,adaptiveWater:Boolean(f.auto),cinematic:false});if(r.presentation.water)r.presentation.water.scale=f.scale??1;await r.loadEquipment();if(f.camera==='third')await r.enableCameras(message=>{window.failure=message});
 r.update(f.state,f.state.crew.find(c=>c.team==='azure').id);r.walker.sample=()=>null;r.snapshots.sample=()=>({state:f.state,before:f.state,alpha:1});if(f.camera==='third')r.setCameraMode('third');
 const names=['prepareViewEntities','drawWaterEntities','drawWorldEntities','drawMinimap','drawDeck','drawCrew'],stages={};for(const name of names){const fn=r[name];if(fn)r[name]=function(...args){const at=performance.now();try{return fn.apply(this,args)}finally{stages[name]=(stages[name]??0)+performance.now()-at}};}
 for(const [object,key,label]of [[r.water,'paint','water'],[r.outfitPainter,'prepareP45','crewReadback']]){const fn=object[key];if(fn)object[key]=function(...args){const at=performance.now();try{return fn.apply(this,args)}finally{stages[label]=(stages[label]??0)+performance.now()-at}};}
 const write=r.outfitPainter.writeImage;r.outfitPainter.writeImage=function(...args){const old=this.pixelUploadBytes,result=write.apply(this,args);if(window.measure){window.uploadedBytes+=(old===undefined?this.raster.size**2*4:this.pixelUploadBytes-old);window.spriteCompletions++;}return result;};
 const epoch=performance.now(),headings=f.state.ships.map(s=>s.heading),facings=f.state.crew.map(a=>a.facing);let last=epoch;window.samples=[];window.running=true;function frame(now){if(!window.running)return;const dt=Math.min(.1,(now-last)/1000),elapsed=(now-epoch)/1000;last=now;f.state.time=30+elapsed;for(const [i,s]of f.state.ships.entries())s.heading=headings[i]+elapsed*.025;if(f.walking)for(const [i,a]of f.state.crew.entries()){a.moving=true;a.facing=facings[i]+elapsed*.15;}
 for(const key in stages)stages[key]=0;const at=performance.now();r.frame(now,dt);if(window.measure)window.samples.push({cpu:performance.now()-at,now,waterScale:r.presentation.water?.scale??1,...stages});}
 const {startFrameLoop}=await import(prefix+'/naval/src/frame-loop.mjs');window.stopFrames=startFrameLoop(frame,{maxFps:f.cap??240});window.ready=true;
 </script>`);}
 const m=/^\/(before|after|water075|water050|crew|combined075|combined050|adaptive)\/(.*)$/.exec(decodeURIComponent(url.pathname));if(!m){res.writeHead(404);return res.end();}const p=resolve(root,m[2]);assert.ok(p.startsWith(root+sep));let data;const old=m[1]==='before'||experiment[m[1]]?.oldCrew&&['hero-appearance.mjs','crew-readback.mjs','native-outline.mjs'].some(name=>p.endsWith(sep+name));if(old&&p.endsWith('.mjs'))try{data=await readFile(resolve(reference,m[2]));}catch(e){if(e.code!=='ENOENT')throw e;}data??=await readFile(p);res.setHeader('Content-Type',mime[extname(p)]??'application/octet-stream');res.end(data);
 }catch(e){res.writeHead(500);res.end(e.stack);}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await reviewBrowser(folder,{profileDirectory:process.env.MODE_PERF_PROFILE,args:['--disk-cache-size=1048576','--disable-gpu-shader-disk-cache','--disable-component-update']});
await browser.send('Performance.enable');
const delay=ms=>new Promise(r=>setTimeout(r,ms)),pct=(v,p)=>v.toSorted((a,b)=>a-b)[Math.min(v.length-1,Math.floor(v.length*p))];
try{
 const trials=Number(process.env.MODE_PERF_TRIALS??3),variants=(process.env.MODE_PERF_VARIANTS??'before,after').split(',');
 for(let trial=0;trial<trials;trial++)for(const name of trial%2?[...cases].reverse():cases)for(const variant of trial%2?[...variants].reverse():variants){
  const base=name.startsWith('matched')?'fishing':name.startsWith('naval')?'naval':name.startsWith('arcade')?'arcade':name.startsWith('final')?'final':name.startsWith('fishing')?'fishing':name;
  const sea=name.split('-').at(-1),controlledSea=Object.hasOwn(SEA_STATES,sea);
  const state=(name.endsWith('updated')||controlledSea)&&variant==='after'&&updated[base]?updated[base].snapshot():structuredClone(fixtures[base]);state.phase='live';state.time=30;if(name.startsWith('matched')){state.creatures=[];state.oceanEffects={waves:OCEAN_EFFECTS.waves,vortex:null};}
  if(controlledSea){const settings=SEA_STATES[sea];state.oceanEffects={waves:settings.waves,vortex:null,seaState:sea,weather:{automatic:false,next:sea,blend:0,darkness:settings.darkness,foam:settings.foam}};}
  if(name==='naval-no-vortex')state.oceanEffects.vortex=null;
  if(name==='naval-near-vortex'){state.oceanEffects.vortex=structuredClone(OCEAN_EFFECTS.vortex);state.oceanEffects.vortex.x=state.ships[0].x+8;state.oceanEffects.vortex.y=state.ships[0].y;}
  if(name==='naval-half-fish')state.creatures=state.creatures.filter((_,i)=>i%2===0);
  if(['naval-fish-crowd','naval-half-crowd'].includes(name)){for(const [i,c]of state.creatures.entries())Object.assign(c,{x:state.ships[0].x+4+Math.cos(i)*6,y:state.ships[0].y+Math.sin(i)*7,z:-.3});if(name==='naval-half-crowd')state.creatures=state.creatures.filter((_,i)=>i%2===0);}
  if(name==='naval-no-fish')state.creatures=[];
  if(name==='naval-large-bounds'){state.map.width*=10;state.map.height*=10;}
  if(name==='naval-one-ship'){state.ships=state.ships.slice(0,1);state.crew=state.crew.filter(c=>c.team==='azure');}
  if(name==='naval-one-crew')state.crew=state.crew.filter(c=>c.team==='coral'||c===state.crew[0]);
  if(name.endsWith('no-terrain'))state.map.islands=[];
  const cap=name==='arcade-capped'?Number(/maxFps:(\d+)/.exec(await readFile(resolve(variant==='before'?reference:root,'naval/src/arcade-client.mjs'),'utf8'))[1]):240;
  current={variant,state,cap,scale:experiment[variant]?.scale??1,auto:experiment[variant]?.auto??false,walking:name.includes('walking'),renderer:name.includes('fishing')?'fishing':'naval',camera:name.endsWith('third')?'third':'p45'};
  await browser.navigate('http://127.0.0.1:'+server.address().port+'/bench');await browser.wait(()=>browser.evaluate('window.ready===true'));await delay(Number(process.env.MODE_PERF_WARMUP??2000));
  const taskBefore=(await browser.send('Performance.getMetrics')).metrics.find(m=>m.name==='TaskDuration')?.value;
  await browser.evaluate('window.samples=[];window.uploadedBytes=window.spriteCompletions=0;window.measure=true');await delay(Number(process.env.MODE_PERF_DURATION??5000));
  const data=await browser.evaluate('window.measure=false;window.running=false;({samples:window.samples,uploadedBytes:window.uploadedBytes,spriteCompletions:window.spriteCompletions,work:{...renderer.renderStats(),sceneWidth:renderer.canvas.width,sceneHeight:renderer.canvas.height,characterRaster:renderer.outfitPainter.raster.size,surfaceWorker:Boolean(renderer.painter.worker),waterScale:renderer.presentation.water?.scale??1,waterWidth:renderer.water.ocean?.accelerator.canvas.width,waterHeight:renderer.water.ocean?.accelerator.canvas.height,waterGPU:Boolean(renderer.water.ocean?.accelerator.ready)},failure:window.failure??renderer.outfitPainter.error?.message})');assert.ok(data.samples.length>5);assert.equal(data.failure,undefined);assert.equal(data.work.sceneWidth,1440);assert.equal(data.work.sceneHeight,1000);
  const taskAfter=(await browser.send('Performance.getMetrics')).metrics.find(m=>m.name==='TaskDuration')?.value;
  const row={name,variant,trial,cap,samples:data.samples.length,callbackHz:(data.samples.length-1)*1000/(data.samples.at(-1).now-data.samples[0].now),ships:state.ships.length,crew:state.crew.length,creatures:state.creatures.length,islands:state.map.islands?.length??0,cpuP50:pct(data.samples.map(s=>s.cpu),.5),cpuP95:pct(data.samples.map(s=>s.cpu),.95),intervalP95:pct(data.samples.slice(1).map((s,i)=>s.now-data.samples[i].now),.95),stages:{},work:data.work};
  if(taskBefore!==undefined&&taskAfter!==undefined)row.mainThreadMsPerFrame=(taskAfter-taskBefore)*1000/data.samples.length;
  row.requestedCanvasUploadBytes=data.uploadedBytes;row.spriteCompletions=data.spriteCompletions;row.waterScales=[...new Set(data.samples.map(s=>s.waterScale))];
  assert.equal(data.work.surfaceWorker,true,'Worker fallback invalidates the paired comparison');
  for(const key of Object.keys(data.samples[0]).filter(k=>!['cpu','now','waterScale'].includes(k)))row.stages[key]=pct(data.samples.map(s=>s[key]??0),.5);
  results.push(row);await writeFile(resolve(folder,'results.json'),JSON.stringify({results,settings:{width:1440,height:1000,dpr:1,quality:'high',adaptive:false},note:'Renderer-only native and one-variable replay; not live network/input-to-display or display FPS.'},null,2));console.log(JSON.stringify(row));
  if(trial===0&&process.env.MODE_PERF_PIXELS==='1'&&current.camera==='p45'){
   const hashes=await browser.evaluate(`(async()=>{
    const {loadHeroAppearances}=await import('/${variant}/naval/src/hero-appearance.mjs');
    const old=renderer.outfitPainter;renderer.outfitPainter=await loadHeroAppearances({enemies:${current.renderer!=='fishing'}});
    try{const state=renderer.state;for(const s of state.ships)s.heading=0;const result=[];
     for(let facing=0;facing<8;facing++){state.time=30+facing*.1;for(const a of state.crew){a.facing=facing*Math.PI/4;a.moving=true;}renderer.cameraReady=false;renderer.frame(25000+facing*100,0);await renderer.outfitPainter.p45Readback?.pendingRead;renderer.outfitPainter.p45Readback?.drain?.();
      for(const [id,entry]of renderer.outfitPainter.entries){const raw=entry.image.getContext('2d').getImageData(0,0,entry.image.width,entry.image.height).data;const sha=[...new Uint8Array(await crypto.subtle.digest('SHA-256',raw))].map(v=>v.toString(16).padStart(2,'0')).join('');result.push({id,facing,width:entry.image.width,height:entry.image.height,sha});}}
     return result;
    }finally{renderer.outfitPainter.dispose();renderer.outfitPainter=old;}
   })()`);
   const key=trial+':'+name;if(variant==='before')pixelReferences.set(key,hashes);else if(pixelReferences.has(key)){assert.deepEqual(hashes,pixelReferences.get(key),'Native crew RGBA changed');pixelChecks.push({key,actors:hashes.length,identical:true});await writeFile(resolve(folder,'crew-pixels.json'),JSON.stringify(pixelChecks,null,2));}
  }
  if(process.env.MODE_PERF_PROFILE_CPU===name){await browser.send('Profiler.enable');await browser.send('Profiler.start');await browser.evaluate('window.running=true;requestAnimationFrame(()=>{});renderer.frame(performance.now(),1/60)');await browser.evaluate('for(let i=0;i<30;i++)renderer.frame(performance.now(),1/60)');const {profile}=await browser.send('Profiler.stop');await writeFile(resolve(folder,name+'-'+variant+'.cpuprofile'),JSON.stringify(profile));}
  if(trial===0&&process.env.MODE_PERF_SCREENSHOTS==='1')await browser.screenshot(name+'-'+variant);
  await browser.evaluate('window.running=false;window.stopFrames();renderer.dispose()');
 }
 const errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown');assert.deepEqual(errors,[]);
}catch(error){await writeFile(resolve(folder,'browser-failure.json'),JSON.stringify({message:error.stack,events:browser.events.filter(e=>e.method==='Runtime.exceptionThrown'||e.method==='Runtime.consoleAPICalled'&&e.params.type==='error'),probe:await browser.evaluate('({ready:window.ready,visibility:document.visibilityState,samples:window.samples?.length,failure:window.failure})').catch(()=>null)},null,2));throw error;}
finally{await browser.close();await new Promise(r=>server.close(r));}
