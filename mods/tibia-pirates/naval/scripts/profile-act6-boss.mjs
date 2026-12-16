import {botPlanningStats} from '../src/bot-planning.mjs';
import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile,statfs} from 'node:fs/promises';
import {resolve} from 'node:path';
import {Session} from 'node:inspector';
import {monitorEventLoopDelay} from 'node:perf_hooks';
import {createBountyCampaignServer} from '../bounties-server.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
import {SnapshotWriter} from '../src/snapshot-writer.mjs';
import {reviewBrowser} from './review-browser.mjs';
import {checkBoat} from '../src/campaign-shipyard.mjs';
import {hullContact} from '../src/ship-collision.mjs';
import {shipClass} from '../src/ship-classes.mjs';

const folder=resolve(process.argv[2]??'build/act6-boss');await mkdir(folder,{recursive:true});
assert.ok(process.env.NAVAL_BROWSER,'Set NAVAL_BROWSER to an installed Chromium executable.');
const disk=await statfs(folder);assert.ok(disk.bavail*disk.bsize>=3*2**30,'Keep at least 3 GiB free before profiling.');
const windows=Number(process.env.BOSS_WINDOWS??8);assert.ok(Number.isInteger(windows)&&windows>=0&&windows<=24,'BOSS_WINDOWS must be 0–24 five-second samples.');
assert.ok(['p45','third'].includes(process.env.BOSS_CAMERA??'p45'),'BOSS_CAMERA must be p45 or third.');
const delay=ms=>new Promise(r=>setTimeout(r,ms)),pct=(a,p)=>a.length?a.toSorted((a,b)=>a-b)[Math.min(a.length-1,Math.floor(a.length*p))]:null;
const summarize=a=>({count:a.length,p50:pct(a,.5),p95:pct(a,.95),p99:pct(a,.99),max:a.length?Math.max(...a):null});
if(process.env.BOSS_RANDOM_SEED){let seed=Number(process.env.BOSS_RANDOM_SEED)>>>0;Math.random=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)/4294967296;};}
const store=new BountyStore(),app=createBountyCampaignServer({enabled:true,store}),address=await app.listen(0);
const browser=await reviewBrowser(folder,{profileDirectory:process.env.BOSS_PROFILE,args:['--disk-cache-size=1048576','--disable-gpu-shader-disk-cache','--disable-component-update']});
const inspector=new Session();inspector.connect();const post=(method,params={})=>new Promise((ok,fail)=>inspector.post(method,params,(error,value)=>error?fail(error):ok(value)));
const histogram=monitorEventLoopDelay({resolution:10}),timings={},timeline=[];let active=false,wireBytes=0,wirePackets=0;
let profiling=false,tickStarted=null;const activeStreams=new Set();
async function saveProfiles(){
 if(!profiling)return;profiling=false;
 active=false;app.match.step=()=>{}; // Quiesce this private fixture before exporting profiles.
 await writeFile(resolve(folder,'server-timings.json'),JSON.stringify(Object.fromEntries(Object.entries(timings).map(([key,value])=>[key,summarize(value)])),null,2));
 await writeFile(resolve(folder,'last-server-state.json'),JSON.stringify(app.match.snapshot()));
 const server=await post('Profiler.stop');await writeFile(resolve(folder,'server.cpuprofile'),JSON.stringify(server.profile));
 const client=await browser.send('Profiler.stop');await writeFile(resolve(folder,'client.cpuprofile'),JSON.stringify(client.profile));
}
function instrument(object,key,label){const fn=object[key];if(typeof fn!=='function')return;object[key]=function(...args){if(!active)return fn.apply(this,args);const at=performance.now();if(key==='step'&&tickStarted===null){tickStarted=at;queueMicrotask(()=>{if(active)(timings.tickAndScheduledSnapshot??=[]).push(performance.now()-tickStarted);tickStarted=null;});}try{return fn.apply(this,args);}finally{(timings[label]??=[]).push(performance.now()-at);}};}
const send=SnapshotWriter.prototype.send;SnapshotWriter.prototype.send=function(...args){const at=performance.now();try{return send.apply(this,args);}finally{if(active)(timings.encodingAndWrite??=[]).push(performance.now()-at);}};
app.server.prependListener('request',(req,res)=>{if(req.url==='/api/events'){activeStreams.add(res);res.once('close',()=>activeStreams.delete(res));const write=res.write;res.write=function(chunk,...rest){if(active){wireBytes+=Buffer.byteLength(chunk);wirePackets++;}return write.call(this,chunk,...rest);};}});
const click=async selector=>{const point=await browser.evaluate(`(()=>{const b=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2};})()`);for(const type of ['mousePressed','mouseReleased'])await browser.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});};
try{
 console.log('phase: boarding private in-memory campaign');
 await browser.send('Performance.enable');await browser.navigate(`http://127.0.0.1:${address.port}/`);
 await browser.wait(()=>browser.evaluate("Boolean(document.querySelector('#board'))"));
 const instrumentClient=()=>browser.evaluate(`(async()=>{
  const {ShipWarsRenderer}=await import('/src/renderer.mjs'),frame=ShipWarsRenderer.prototype.frame;
  if(ShipWarsRenderer.prototype.bossProfiled)return;ShipWarsRenderer.prototype.bossProfiled=true;
  window.bossPerf={active:false,frames:[],updates:[],longTasks:[]};
  new PerformanceObserver(list=>{if(bossPerf.active)for(const entry of list.getEntries())bossPerf.longTasks.push({at:entry.startTime,ms:entry.duration});}).observe({type:'longtask'});
  ShipWarsRenderer.prototype.frame=function(now,...args){window.bossRenderer=this;
   if(!this.bossInstrumented){this.bossInstrumented=true;
    const wrap=(object,key,label)=>{const fn=object?.[key];if(typeof fn!=='function')return;object[key]=function(...args){if(!bossPerf.active)return fn.apply(this,args);const at=performance.now();if(key==='step'&&tickStarted===null){tickStarted=at;queueMicrotask(()=>{if(active)(timings.tickAndScheduledSnapshot??=[]).push(performance.now()-tickStarted);tickStarted=null;});}try{return fn.apply(this,args);}finally{bossPerf.stages[label]=(bossPerf.stages[label]??0)+performance.now()-at;}};};
    for(const key of ['prepareViewEntities','drawWaterEntities','drawWorldEntities','drawDeck','drawCrew','drawMinimap','drawLighting','drawMapBounds','clipAboveWaterHulls'])wrap(this,key,key);
    for(const [object,key,label]of [[this.water,'paint','water'],[this.painter,'draw','surfaceDraw'],[this.painter,'flush','surfaceDispatch'],[this.waterBodies,'prepare','waterBodiesPrepare'],[this.waterBodies,'draw','waterBodiesDraw'],[this.outfitPainter,'writeImage','crewPixels'],[this.outfitPainter,'prepareP45','crewPrepare']])wrap(object,key,label);
   }
   bossPerf.stages={};const at=performance.now();try{return frame.call(this,now,...args);}finally{if(bossPerf.active)bossPerf.frames.push({now,cpu:performance.now()-at,age:now-this.walker.received,time:this.state?.time,mode:this.cameraController?.mode,ragdoll:Boolean(this.cameraController?.ragdoll),forceSync:Boolean(this.outfitPainter?.p45Readback?.forceSync),projectiles:this.state?.projectiles?.length??0,effects:this.state?.effects?.length??0,creatures:this.state?.creatures?.length??0,holes:this.state?.ships.reduce((n,s)=>n+(s.deckHoles?.length??0),0)??0,...bossPerf.stages,worker:Boolean(this.painter.worker),waterBodies:this.waterInstances?.size??0,arms:this.viewArms?.length??0});}
  };
  const update=ShipWarsRenderer.prototype.update;ShipWarsRenderer.prototype.update=function(state,...args){if(bossPerf.active)bossPerf.updates.push({at:performance.now(),time:state.time,phase:state.campaign?.phase});return update.call(this,state,...args);};
 })()`);await instrumentClient();
 await click('#board');if(process.env.BOSS_LOADING_SCREENSHOT==='1'){await browser.wait(()=>browser.evaluate('Boolean(document.querySelector(".voyage-loading"))'));await browser.screenshot('loading');}await browser.wait(()=>browser.evaluate('Boolean(document.querySelector(\'[data-slot="1"]\'))'));await click('[data-slot="1"]');
 await browser.wait(()=>browser.evaluate("Boolean(document.querySelector('.cp-main-actions'))"));await click('.cp-main-actions button:last-child');
 await browser.wait(()=>browser.evaluate("document.querySelectorAll('.atlas-node').length===6"));
 let w=app.match;const player=()=>w.crew.find(a=>!a.bot);
 for(let index=0;index<5;index++)store.clearCampaign(w.identity,w.profile.id,index,'standard','act6-profile-'+index);
 let profile=store.loadCampaign(w.identity,w.profile.id);const seed=Number(process.env.BOSS_SEED??860);
 if(process.env.BOSS_FIXTURE){
  const fixture=JSON.parse(await readFile(process.env.BOSS_FIXTURE,'utf8')),checked=checkBoat(fixture.boat);assert.ok(checked.ready,checked.error??checked.reason);
  assert.equal(store.db.prepare('PRAGMA database_list').get().file,'','Only the private in-memory store may receive fixture data');
  const row=store.db.prepare('SELECT data FROM bounty_campaigns WHERE id=?').get(profile.id),data={...JSON.parse(row.data),boat:fixture.boat,crew:fixture.crew};
  store.db.prepare('UPDATE bounty_campaigns SET data=?,revision=revision+1 WHERE id=?').run(JSON.stringify(data),profile.id);profile=store.loadCampaign(w.identity,profile.id);
  // Load the populated profile in a fresh client, avoiding a test-induced empty-to-hired roster transition.
  w.restoreCampaign(profile);await browser.navigate(`http://127.0.0.1:${address.port}/`);
  await browser.wait(()=>browser.evaluate("Boolean(document.querySelector('#load-campaign'))"));await instrumentClient();await click('#load-campaign');
  await browser.wait(()=>browser.evaluate('Boolean(document.querySelector(\'[data-slot="1"]\'))'));await click('[data-slot="1"]');
  w=app.match; // Guest re-entry creates a new match; always instrument the live instance.
  await browser.wait(()=>browser.evaluate("Boolean(document.querySelector('.cp-main-actions'))"));await click('.cp-main-actions button:last-child');
  await browser.wait(()=>browser.evaluate("document.querySelectorAll('.atlas-node').length===6"));
 }
 console.log('phase: generate Act 6 and skip travel');
 assert.ok(w.campaignCommand(player().playerId,{action:'sail',act:5,difficulty:process.env.BOSS_DIFFICULTY??'standard',seed,campaignId:profile.id,revision:profile.revision}).ok);
 for(let n=0;w.campaignPhase==='approach'&&n<10;n++){Object.assign(w.ships[0],{x:w.waypoint.x,y:w.waypoint.y});w.step(1/30);}
 assert.equal(w.campaignPhase,'cinematic');assert.ok(w.campaignCommand(player().playerId,{action:'skip-intro'}).ok);
 // Only travel is skipped. The map, loadouts, durability, AI, weather and spell rolls stay normal.
 const own=w.ships[0],boss=w.ships[1];let spawn;
 for(const radius of [36,44,52,60,72]){for(let a=0;a<16;a++){
  const angle=-Math.PI/2+a*Math.PI/8,candidate={...own,x:boss.x+Math.cos(angle)*radius,y:boss.y+Math.sin(angle)*radius,heading:boss.heading};
  if(candidate.y<15||candidate.y>w.map.height-15||candidate.x<20||candidate.x>w.map.width-20)continue;
  if(!hullContact(candidate,boss)&&w.terrain.every(t=>!hullContact(candidate,t))){spawn=candidate;break;}
 }if(spawn)break;}
 assert.ok(spawn,'No clear encounter spawn without changing generated terrain');
 Object.assign(own,{x:spawn.x,y:spawn.y,heading:spawn.heading,vx:0,vy:0,omega:0,turnRate:0});
 await browser.wait(()=>browser.evaluate("document.querySelector('.bc-actions button')?.textContent.includes('ENGAGE')"));await click('.bc-actions button');
 await browser.wait(()=>browser.evaluate("window.bossRenderer?.state?.campaign?.phase==='combat'&&!document.querySelector('.bc-panel,.arcade-cinematic')"));
 const camera=process.env.BOSS_CAMERA??'p45';await browser.evaluate(`bossRenderer.setCameraMode(${JSON.stringify(camera)})`);await delay(500);
 const audioStart=await browser.evaluate(`import('/src/audio-engine.mjs').then(m=>m.getAudioEngine().stats())`);await writeFile(resolve(folder,'audio-start.json'),JSON.stringify(audioStart));
 const generated={seed,index:w.actIndex,difficulty:w.difficulty,map:w.map,ships:w.ships.map(s=>({id:s.id,x:s.x,y:s.y,length:shipClass(s).length,width:shipClass(s).beam,maxHp:s.maxHp})),crew:w.crew.map(a=>({id:a.id,team:a.team,enemyType:a.enemyType})),camera:process.env.BOSS_CAMERA??'p45'};
 await writeFile(resolve(folder,'generated-map.json'),JSON.stringify(generated));
 browser.events.length=0;console.log('phase: active fight capture');
 for(const key of ['step','snapshot','crewStep','stepWeaponProjectiles','stepTethers','resolveShipCollision','integrateAdditionalBodies'])instrument(w,key,key);
 for(const [object,key,label]of [[w.natureCall,'step','natureCall'],[w.marine,'step','marine'],[w.krakens,'step','krakens']])instrument(object,key,label);
 await post('Profiler.enable');await post('Profiler.start');await browser.send('Profiler.enable');await browser.send('Profiler.start');profiling=true;
 const task=async()=>(await browser.send('Performance.getMetrics')).metrics.find(m=>m.name==='TaskDuration').value;
 const taskStart=await task(),started=performance.now(),simStarted=w.time;histogram.enable();active=true;await browser.evaluate('bossPerf.active=true');
 for(let n=0;n<windows;n++){
  await delay(5000);const state=w.snapshot();await writeFile(resolve(folder,`fight-${n}.json`),JSON.stringify(state));
  const client=await browser.evaluate('({work:bossRenderer.renderStats(),settings:bossRenderer.presentation.value,scale:bossRenderer.presentation.scale,worker:Boolean(bossRenderer.painter.worker),bodies:bossRenderer.waterInstances?.size??0,arms:bossRenderer.viewArms?.length??0,cacheBytes:bossRenderer.waterBodies?.bytes,frames:bossPerf.frames.length,connected:bossRenderer.cameraConnected,clientTime:bossRenderer.state.time,ragdoll:bossRenderer.cameraController.ragdoll,inert:document.querySelector(".bc-game").inert})');
  const row={seconds:(performance.now()-started)/1000,simulationSeconds:w.time-simStarted,phase:w.campaignPhase,ships:w.ships.map(s=>({team:s.team,hp:s.hp,holes:s.deckHoles.length})),crew:w.crew.filter(a=>!a.dead).length,creatures:w.creatures.length,summons:w.creatures.filter(c=>c.summon).map(c=>({form:c.summon.form,phase:c.summon.phase})),encounters:state.encounters?.length??0,projectiles:w.projectiles.length,...client};
  timeline.push(row);await writeFile(resolve(folder,'timeline.json'),JSON.stringify(timeline,null,2));console.log(JSON.stringify(row));
  if(process.env.BOSS_SWITCH_CAMERAS==='1'&&[1,3].includes(n)&&w.campaignPhase==='combat'){
   await browser.evaluate('bossRenderer.canvas.focus()');
   await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key:'c',code:'KeyC',windowsVirtualKeyCode:67});await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key:'c',code:'KeyC',windowsVirtualKeyCode:67});
   await delay(500);const next=await browser.evaluate('({mode:bossRenderer.cameraController.mode,locked:Boolean(bossRenderer.cameraController.ragdoll)})');
   if(next.locked){assert.equal(next.mode,'third');console.log('phase: expected kraken/ragdoll camera lock');}
   else{assert.notEqual(next.mode,client.work.mode,'Camera key must remain responsive outside the existing ragdoll lock');console.log('phase: camera key switched to '+next.mode);}
  }
 }
 active=false;histogram.disable();const elapsed=(performance.now()-started)/1000,simulationSeconds=w.time-simStarted;const taskEnd=await task();
 const client=await browser.evaluate('bossPerf.active=false;JSON.parse(JSON.stringify(bossPerf))');
 await writeFile(resolve(folder,'client-frames.json'),JSON.stringify(client));
 let reconnect=null;
 if(process.env.BOSS_RECONNECT_TEST==='1'){
  const prior=w.time,received=await browser.evaluate('bossRenderer.received'),at=performance.now(),clockExpectedToAdvance=['approach','combat','ship-defeat'].includes(w.campaignPhase);
  assert.ok(activeStreams.size,'A stream must be open before testing reconnection');for(const stream of activeStreams)stream.destroy();
  await browser.wait(()=>browser.evaluate(`bossRenderer.cameraConnected&&bossRenderer.received>${received}`));
  reconnect={ms:performance.now()-at,serverAdvanced:w.time>prior,freshSnapshot:true,clockExpectedToAdvance};if(clockExpectedToAdvance)assert.ok(reconnect.serverAdvanced);console.log('phase: forced private stream reconnect verified');
 }
 const audioEnd=await browser.evaluate(`import('/src/audio-engine.mjs').then(m=>m.getAudioEngine().stats())`);await writeFile(resolve(folder,'audio-end.json'),JSON.stringify(audioEnd));
 const planning=botPlanningStats(w);w.step=()=>{};await saveProfiles();
 await writeFile(resolve(folder,'client-frames.json'),JSON.stringify(client));
 const resources=await browser.evaluate(`performance.getEntriesByType('resource').map(e=>({path:new URL(e.name).pathname,start:e.startTime,end:e.responseEnd,ms:e.duration,bytes:e.transferSize})).filter(e=>/\\.(glb|png|webp|ogg|wav|mp3|json)$/.test(e.path))`);
 await writeFile(resolve(folder,'asset-timeline.json'),JSON.stringify(resources,null,2));
 const stages={};for(const key of new Set(client.frames.flatMap(f=>Object.keys(f))))if(!['now','age','cpu','worker','arms','waterBodies','time','mode','ragdoll','forceSync','projectiles','effects','creatures','holes'].includes(key))stages[key]=summarize(client.frames.map(f=>f[key]??0));
 const report={planning,reconnect,seconds:elapsed,simulationSeconds,clockRatio:simulationSeconds/elapsed,server:Object.fromEntries(Object.entries(timings).map(([key,value])=>[key,summarize(value)])),eventLoopMs:{p95:histogram.percentile(95)/1e6,p99:histogram.percentile(99)/1e6,max:histogram.max/1e6},wireBytesPerSecond:wireBytes/elapsed,wirePackets,frames:summarize(client.frames.map(f=>f.cpu)),intervals:summarize(client.frames.slice(1).map((f,i)=>f.now-client.frames[i].now)),snapshotAge:summarize(client.frames.map(f=>f.age)),mainThreadMsPerSecond:(taskEnd-taskStart)*1000/elapsed,stages,longTasks:client.longTasks.length,errors:browser.events.filter(e=>e.method==='Runtime.exceptionThrown')};
 report.crewRows=await browser.evaluate('({expected:bossRenderer.state.crew.filter(a=>a.team===bossRenderer.state.crew.find(p=>p.id===bossRenderer.selected).team).length,actual:document.querySelector(".sw-crew-list").children.length})');assert.equal(report.crewRows.actual,report.crewRows.expected);
 await writeFile(resolve(folder,'live-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({complete:true,frames:report.frames,intervals:report.intervals,ticks:report.server.step,phase:w.campaignPhase,errors:report.errors.length,profile:browser.profile}));assert.equal(report.errors.length,0);
 if(process.env.BOSS_SCREENSHOTS==='1'){
  await browser.evaluate('bossRenderer.frame=()=>{}');await delay(500);await browser.screenshot('fight');
 }
}catch(error){await writeFile(resolve(folder,'failure.json'),JSON.stringify({message:error.stack,events:browser.events.filter(e=>e.method==='Runtime.exceptionThrown')},null,2));await saveProfiles().catch(async e=>writeFile(resolve(folder,'profile-failure.txt'),e.stack));await browser.evaluate('window.bossPerf&&JSON.parse(JSON.stringify(bossPerf))').then(value=>writeFile(resolve(folder,'client-frames.json'),JSON.stringify(value))).catch(()=>{});if(process.env.BOSS_SCREENSHOTS==='1')await browser.screenshot('failure').catch(()=>{});throw error;}
finally{active=false;histogram.disable();SnapshotWriter.prototype.send=send;inspector.disconnect();await browser.close();await app.close();store.close();}
