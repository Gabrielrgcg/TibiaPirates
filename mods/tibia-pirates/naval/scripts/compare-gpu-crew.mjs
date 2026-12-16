import http from 'node:http';
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {reviewBrowser} from './review-browser.mjs';

const folder=resolve(process.argv[2]??'build/gpu-crew/replay'),root=resolve('mods/tibia-pirates'),reference=resolve(process.env.BOSS_REFERENCE??'build/gpu-crew/reference');await mkdir(folder,{recursive:true});
const fixedCamera=process.env.BOSS_FIXED_CAMERA==='1',requestedModes=process.env.BOSS_REPLAY_MODES?.split(',');if(requestedModes)for(const mode of requestedModes)assert.ok(['p45','third'].includes(mode));
const equipmentOnly=process.env.BOSS_EQUIPMENT_ONLY==='1';
const state=await readFile(resolve(process.env.BOSS_STATE??'build/leviathan-triggers/audio/fight-5.json'));
const server=http.createServer(async(req,res)=>{try{
 const path=new URL(req.url,'http://localhost').pathname;
 if(path==='/state'){res.setHeader('Content-Type','application/json');return res.end(state);}
 if(path==='/'){
  const prefix=new URL(req.url,'http://localhost').searchParams.get('version')==='before'&&!equipmentOnly?'/before':'';
  res.setHeader('Content-Type','text/html');return res.end(`<!doctype html><style>body{margin:0;overflow:hidden;background:#0a2632}canvas{width:100vw;height:100vh}.dw-perspective{position:fixed;inset:0}</style><canvas></canvas><script type="module">
  const {hydrateSnapshot}=await import('${prefix}/naval/src/snapshot-codec.mjs'),{loadShipModels}=await import('${prefix}/naval/src/renderer.mjs'),{loadHeroAppearances}=await import('${prefix}/naval/src/hero-appearance.mjs'),{MythicMarineRenderer}=await import('${prefix}/naval/src/mythic-renderer.mjs');
  const s=hydrateSnapshot(await fetch('/state').then(r=>r.json())),baseTime=s.time,headings=s.ships.map(ship=>ship.heading),player=s.crew.find(a=>a.team==='azure'&&!a.bot)??s.crew[0];
  Object.assign(player,{dead:false,water:null,ragdoll:null,knockdown:null,krakenMotion:null,krakenGrab:null,lift:0});
  const r=window.r=new MythicMarineRenderer(document.querySelector('canvas'),await loadShipModels(),await fetch('/fishing/assets/creatures.json').then(r=>r.json()),{outfitPainter:await loadHeroAppearances({enemies:true}),maxFps:60});
  r.configurePresentation({quality:'balanced',adaptive:false,cinematic:false,waterPixelSize:1});await r.loadEquipment();await r.water.ready;await r.outfitPainter.warmupPrograms();await r.enableCameras();r.update(s,player.id);r.walker.sample=()=>null;r.snapshots.sample=()=>({state:s,before:s,alpha:1});
  if(${fixedCamera}){const T=await import('/naval/vendor/three/three.module.min.js'),x=(s.ships[0].x+s.ships[1].x)/2,y=(s.ships[0].y+s.ships[1].y)/2,camera=new T.Camera();camera.position.set(x+12,18,-y+18);camera.lookAt(x,2,-y);camera.updateMatrixWorld();
   const view={target:{x,y,z:2},position:{x:camera.position.x,y:-camera.position.z,z:camera.position.y},rotation:camera.quaternion,opacity:1},render=r.perspective.render;r.perspective.render=function(frame,pose){const saved=r.cinematicView;if(pose.mode==='third')r.cinematicView=view;try{return render.call(this,frame,pose);}finally{r.cinematicView=saved;}};}
  let origin=performance.now(),last=origin;window.frames=[];window.running=true;window.measuring=false;window.reads={sync:0,async:0};window.equipmentTimes=[];const prepare=r.equipment.prepareP45;r.equipment.prepareP45=function(...args){if(${equipmentOnly}&&this.readback)this.readback.asynchronous=window.equipmentAsync;const at=performance.now(),result=prepare.apply(this,args);if(measuring)equipmentTimes.push(performance.now()-at);return result;};
  for(const renderer of new Set([r.outfitPainter.renderer,r.perspective?.renderer].filter(Boolean)))for(const [name,key]of [['readRenderTargetPixels','sync'],['readRenderTargetPixelsAsync','async']])if(renderer[name]){const original=renderer[name];renderer[name]=function(...args){if(measuring)reads[key]++;return original.apply(this,args);};}
  window.configure=async(mode,equipmentAsync=true)=>{measuring=false;window.equipmentAsync=equipmentAsync;await r.equipment.readback?.pendingRead;r.equipment.readback?.drain();r.equipment.images.clear();r.equipment.completedImages?.clear();equipmentTimes=[];frames=[];reads={sync:0,async:0};origin=last=performance.now();r.setCameraMode(mode);};
  function frame(now){if(!running)return;const dt=Math.min(.1,(now-last)/1000);last=now;const elapsed=(now-origin)/1000;s.time=baseTime+elapsed;for(let i=0;i<s.ships.length;i++)s.ships[i].heading=headings[i]+.2*Math.sin(elapsed*.4);
   const at=performance.now();r.drawFrame(now,dt);if(measuring)frames.push({now,cpu:performance.now()-at});requestAnimationFrame(frame);}
  requestAnimationFrame(frame);window.ready=true;
  </script>`);
 }
 const previous=path.startsWith('/before/'),relative=decodeURIComponent(previous?path.slice(8):path.slice(1)),file=resolve(root,relative);if(!file.startsWith(root+sep)){res.writeHead(403);return res.end();}
 let data;if(previous&&extname(file)==='.mjs'){try{data=await readFile(resolve(reference,relative));}catch(error){if(error.code!=='ENOENT')throw error;}}
 res.setHeader('Content-Type',{'.mjs':'text/javascript','.js':'text/javascript','.json':'application/json','.css':'text/css','.png':'image/png','.webp':'image/webp','.glb':'model/gltf-binary'}[extname(file)]??'application/octet-stream');res.end(data??await readFile(file));
}catch(error){res.writeHead(500);res.end(error.message);}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await reviewBrowser(folder,{profileDirectory:process.env.BOSS_PROFILE,args:['--disk-cache-size=1048576','--disable-gpu-shader-disk-cache']});
const rows=[],delay=ms=>new Promise(r=>setTimeout(r,ms)),pct=(a,p)=>a.toSorted((a,b)=>a-b)[Math.floor(a.length*p)];
try{
 await browser.send('Emulation.setDeviceMetricsOverride',{width:1920,height:960,deviceScaleFactor:1,mobile:false});
 for(let trial=0;trial<3;trial++)for(const version of trial%2?['after','before']:['before','after']){
  await browser.navigate('http://127.0.0.1:'+server.address().port+'/?version='+version);await browser.wait(()=>browser.evaluate('window.ready===true'));
  for(const mode of requestedModes??(equipmentOnly?['p45']:trial%2?['third','p45']:['p45','third'])){
   await browser.evaluate('configure('+JSON.stringify(mode)+','+(!equipmentOnly||version==='after')+')');await delay(3000);await browser.evaluate('frames=[];equipmentTimes=[];reads={sync:0,async:0};measuring=true');await delay(5000);
   const result=await browser.evaluate('measuring=false;({frames,reads,equipmentTimes,work:r.renderStats(),camera:r.cameraController.mode})');assert.equal(result.camera,mode);assert.ok(result.frames.length>20);const cpu=result.frames.map(f=>f.cpu),intervals=result.frames.slice(1).map((f,i)=>f.now-result.frames[i].now);
   rows.push({trial,version,mode,fixedCamera,equipmentOnly,cpuP50:pct(cpu,.5),cpuP95:pct(cpu,.95),cpuP99:pct(cpu,.99),max:Math.max(...cpu),intervalP95:pct(intervals,.95),frames:cpu.length,reads:result.reads,equipmentP50:pct(result.equipmentTimes,.5),equipmentP95:pct(result.equipmentTimes,.95),equipmentMax:Math.max(...result.equipmentTimes),work:result.work});await writeFile(resolve(folder,'replay.json'),JSON.stringify(rows,null,2));console.log(JSON.stringify(rows.at(-1)));
   if(trial===2)await browser.screenshot(version+'-'+mode);
  }
  await browser.evaluate('running=false;r.dispose()');
 }
 const errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown');await writeFile(resolve(folder,'errors.json'),JSON.stringify(errors));assert.equal(errors.length,0);
 await writeFile(resolve(folder,'replay.csv'),'trial,version,mode,cpuP50,cpuP95,cpuP99,max,intervalP95,frames,syncReads,asyncReads\n'+rows.map(r=>[r.trial,r.version,r.mode,r.cpuP50,r.cpuP95,r.cpuP99,r.max,r.intervalP95,r.frames,r.reads.sync,r.reads.async].join(',')).join('\n')+'\n');
}finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
