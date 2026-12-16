import http from 'node:http';
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {reviewBrowser} from './review-browser.mjs';

const folder=resolve(process.argv[2]??'build/leviathan-triggers/layers');await mkdir(folder,{recursive:true});
const root=resolve('mods/tibia-pirates'),state=await readFile(resolve(process.env.BOSS_STATE??'build/leviathan-triggers/audio/fight-5.json'));
const mime={'.mjs':'text/javascript','.js':'text/javascript','.json':'application/json','.css':'text/css','.png':'image/png','.webp':'image/webp','.glb':'model/gltf-binary'};
const server=http.createServer(async(req,res)=>{try{
 const path=new URL(req.url,'http://localhost').pathname;
 if(path==='/state'){res.setHeader('Content-Type','application/json');return res.end(state);}
 if(path==='/'){res.setHeader('Content-Type','text/html');return res.end(`<!doctype html><link rel="stylesheet" href="/naval/web/arcade.css"><style>body{margin:0;overflow:hidden;background:#0a2632}canvas{width:100vw;height:100vh}.dw-perspective{position:fixed;inset:0}</style><canvas></canvas><div class="arcade-rain" style="opacity:.2475"></div><script type="module">
 const {hydrateSnapshot}=await import('/naval/src/snapshot-codec.mjs'),{loadShipModels}=await import('/naval/src/renderer.mjs'),{loadHeroAppearances}=await import('/naval/src/hero-appearance.mjs'),{MythicMarineRenderer}=await import('/naval/src/mythic-renderer.mjs');
 const s=hydrateSnapshot(await fetch('/state').then(r=>r.json())),player=s.crew.find(a=>a.team==='azure'&&!a.bot)??s.crew[0];
 Object.assign(player,{dead:false,water:null,ragdoll:null,knockdown:null,krakenMotion:null,krakenGrab:null,lift:0});
 const r=window.r=new MythicMarineRenderer(document.querySelector('canvas'),await loadShipModels(),await fetch('/fishing/assets/creatures.json').then(r=>r.json()),{outfitPainter:await loadHeroAppearances({enemies:true}),maxFps:60});
 r.configurePresentation({quality:'balanced',adaptive:false,cinematic:false});await r.loadEquipment();await r.water.ready;await r.enableCameras();r.update(s,player.id);r.walker.sample=()=>null;r.snapshots.sample=()=>({state:s,before:s,alpha:1});r.setCameraMode('p45');
 const originals={paint:r.water.paint,crew:r.drawCrew,prepare:r.outfitPainter.prepareP45,perspective:r.outfitPainter.perspective,light:r.drawLighting,vignette:r.drawVignette},shots=s.projectiles;
 let origin=performance.now(),last=origin;window.frames=[];window.running=true;window.measuring=false;
 window.configure=variant=>{measuring=false;frames=[];origin=performance.now();last=origin;
  r.water.paint=variant==='water-off'?function(ctx,view){ctx.fillStyle='#0a2632';ctx.fillRect(0,0,view.width,view.height);}:originals.paint;
  r.drawCrew=variant==='crew-off'?()=>{}:originals.crew;r.outfitPainter.prepareP45=variant==='crew-off'?()=>{}:originals.prepare;r.outfitPainter.perspective=variant==='crew-off'?()=>null:originals.perspective;
  r.drawLighting=variant==='lighting-off'?()=>{}:originals.light;r.drawVignette=variant==='lighting-off'?()=>{}:originals.vignette;
  document.querySelector('.arcade-rain').style.display=variant==='rain-off'?'none':'';s.projectiles=variant==='shots-off'?[]:shots;
  r.configurePresentation({quality:'balanced',adaptive:false,cinematic:false,waterPixelSize:variant==='water-2px'?2:1});
 };
 function frame(now){if(!running)return;const dt=Math.min(.1,(now-last)/1000);last=now;s.time=${JSON.parse(state).time}+(now-origin)/1000;const at=performance.now();r.drawFrame(now,dt);if(measuring)frames.push({now,cpu:performance.now()-at});requestAnimationFrame(frame);}requestAnimationFrame(frame);window.ready=true;
 </script>`);}
 const file=resolve(root,decodeURIComponent(path).slice(1));if(!file.startsWith(root+sep)){res.writeHead(403);return res.end();}
 res.setHeader('Content-Type',mime[extname(file)]??'application/octet-stream');res.end(await readFile(file));
}catch(error){res.writeHead(500);res.end(error.message);}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await reviewBrowser(folder,{profileDirectory:process.env.BOSS_PROFILE,args:['--disk-cache-size=1048576','--disable-gpu-shader-disk-cache']});
const delay=ms=>new Promise(r=>setTimeout(r,ms)),pct=(a,p)=>a.toSorted((a,b)=>a-b)[Math.floor(a.length*p)],rows=[];
try{
 await browser.navigate('http://127.0.0.1:'+server.address().port);await browser.wait(()=>browser.evaluate('window.ready===true'));
 if(process.env.BOSS_WARMUP_CHECK==='1'){
  const result=await browser.evaluate(`(async()=>{running=false;const painter=r.outfitPainter,gl=painter.renderer.getContext(),original=gl.getProgramInfoLog;let calls=0;gl.getProgramInfoLog=function(...args){calls++;return original.apply(this,args);};const release=()=>{for(const id of [...painter.entries.keys()])painter.release(id);};const image=()=>{const a={id:'shader-check',heroId:'corsair',itemSlot:1,deathTime:0,facing:0};painter.clock=1000;const canvas=painter.image(a,1000);const bytes=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;let hash=2166136261;for(const n of bytes)hash=Math.imul(hash^n,16777619);return hash>>>0;};release();image();release();calls=0;const before=image(),coldCalls=calls;release();const available=typeof painter.warmupPrograms==='function';if(available)await painter.warmupPrograms();calls=0;const after=image(),warmCalls=calls;release();calls=0;image();const replacementCalls=calls;gl.getProgramInfoLog=original;const {mountVoyageLoading}=await import('/naval/src/voyage-loading.mjs');let exited=false;const loading=mountVoyageLoading(document.body,()=>exited=true);loading.stage('Preparing crew',1);const progress=document.querySelector('.voyage-loading progress').value;document.querySelector('.voyage-loading button').click();let cancelled=false;try{loading.stage('Next',2);}catch(error){cancelled=error.name==='AbortError';}loading.dispose();return {available,before,after,coldCalls,warmCalls,replacementCalls,retainedPrograms:painter.renderer.info.programs.length,cameraFailed:Boolean(r.cameraFailed),perspective:Boolean(r.perspective),loading:{progress,exited,cancelled,removed:!document.querySelector('.voyage-loading')}};})()`);
  await writeFile(resolve(folder,'shader-check.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));assert.equal(result.before,result.after,'Warmup must not change crew pixels');if(result.available)assert.equal(result.replacementCalls,0,'Actor replacement must retain its prepared program');assert.equal(result.cameraFailed,false);assert.equal(result.perspective,true);assert.deepEqual(result.loading,{progress:1,exited:true,cancelled:true,removed:true});await browser.evaluate('r.dispose()');
 }else{
 const variants=['baseline','water-2px','water-off','crew-off','lighting-off','rain-off','shots-off'];
 for(let trial=0;trial<3;trial++)for(const variant of trial%2?variants.toReversed():variants){
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1920,height:960,deviceScaleFactor:1,mobile:false});await browser.evaluate(`configure(${JSON.stringify(variant)})`);await delay(3000);await browser.evaluate('frames=[];measuring=true');await delay(5000);
  const result=await browser.evaluate('measuring=false;({frames,work:r.renderStats(),programs:r.outfitPainter.renderer.info.programs.length})');assert.ok(result.frames.length>10,'Too few rendered frames');
  const cpu=result.frames.map(f=>f.cpu),intervals=result.frames.slice(1).map((f,i)=>f.now-result.frames[i].now);
  rows.push({trial,variant,width:1920,height:960,cpuP50:pct(cpu,.5),cpuP95:pct(cpu,.95),cpuP99:pct(cpu,.99),intervalP95:pct(intervals,.95),frames:cpu.length,programs:result.programs,work:result.work});
  await writeFile(resolve(folder,'layers.json'),JSON.stringify(rows,null,2));console.log(JSON.stringify(rows.at(-1)));
 }
 await browser.evaluate('configure("baseline")');await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});await delay(3000);await browser.evaluate('frames=[];measuring=true');await delay(5000);
 const frames=await browser.evaluate('measuring=false;frames');rows.push({variant:'baseline-1440',cpuP50:pct(frames.map(f=>f.cpu),.5),cpuP95:pct(frames.map(f=>f.cpu),.95),frames:frames.length});await writeFile(resolve(folder,'layers.json'),JSON.stringify(rows,null,2));
 await browser.evaluate('running=false');await browser.screenshot('scene');await browser.evaluate('r.dispose()');
 const errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown');await writeFile(resolve(folder,'errors.json'),JSON.stringify(errors));assert.equal(errors.length,0);
 }
}finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
