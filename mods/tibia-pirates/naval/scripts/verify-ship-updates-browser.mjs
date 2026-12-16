import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {reviewBrowser} from './review-browser.mjs';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const [length,width]=(process.env.SHIP_UPDATE_SIZE??'29x11').split('x').map(Number);
assert.ok(['7x5','15x9','29x11','25x13'].includes(length+'x'+width));
if(width===13){const {registerHooks}=await import('node:module');registerHooks({load(url,context,next){if(url.endsWith('/naval/src/ship-construction.mjs'))return {format:'module',source:readFileSync(fileURLToPath(url),'utf8').replace('width>SHIP_LIMITS.width','width>13'),shortCircuit:true};return next(url,context);}});}
const {ShipWarsMatch}=await import('../src/simulation.mjs'),{constructionHull}=await import('../src/ship-construction.mjs'),{defaultLayout}=await import('../src/ship-classes.mjs'),{FishingExpedition}=await import('../../fishing/src/simulation.mjs');

const folder=resolve(process.argv[2]??'build/ship-updates/browser');await mkdir(folder,{recursive:true});
const reference=resolve(process.env.SHIP_UPDATE_REFERENCE??'build/ship-updates/reference'),root=resolve('mods/tibia-pirates');
const mime={'.mjs':'text/javascript','.js':'text/javascript','.json':'application/json','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.wav':'audio/wav','.glb':'model/gltf-binary'};
const pixelReferences=new Map(),pixelChecks=[],pickReferences=new Map(),pickChecks=[];const reports=[],errors=[],browser=await reviewBrowser(folder,{args:['--disk-cache-size=1048576','--disable-gpu-shader-disk-cache']}),delay=ms=>new Promise(r=>setTimeout(r,ms));
let fixture;
const server=http.createServer(async(req,res)=>{try{
 const url=new URL(req.url,'http://localhost');
 if(url.pathname==='/fixture'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify(fixture));}
 if(url.pathname==='/bench'){res.setHeader('Content-Type','text/html');return res.end(`<!doctype html><link rel="icon" href="data:,"><style>html,body,#game{margin:0;width:100%;height:100%;overflow:hidden}</style><div id="game"></div><script type="module">
 const params=new URLSearchParams(location.search),prefix='/'+params.get('variant'),fishing=params.get('game')==='fishing';
 const {hydrateSnapshot}=await import(prefix+'/naval/src/snapshot-codec.mjs');
 const f=await fetch('/fixture').then(r=>r.json());f.state=hydrateSnapshot(f.state);
 const transport={sequence:0,capabilities:async()=>({heroUnlocks:[],experimentalCameras:true}),connect:async()=>({seatId:f.selected,team:'azure',role:'helm',state:f.state,room:{code:'fixture',captain:true,members:[],ready:[]},career:{coins:0,owned:[],loadout:{classId:'caravel',port:'rope',starboard:'chain',winch:'standard'},discoveries:{},records:{},voyages:0}}),input:async()=>{transport.sequence++;return {};},subscribe(cb,online){online?.(true);},dispose(){}};
 const mount=fishing?(await import(prefix+'/fishing/src/client.mjs')).mountFishing:(await import(prefix+'/naval/src/avatar-client.mjs')).mountShipWars;
 window.mounting=mount({element:document.querySelector('#game'),transport,maxFps:240,presentation:{quality:'high',adaptive:false,cinematic:false}}).then(game=>{
  window.game=game;const r=game.renderer;r.walker.sample=()=>null;
  const original=r.frame;r.frame=function(now,dt){if(window.fixtureMotion){for(let i=0;i<f.state.ships.length;i++){f.state.ships[i].heading=window.fixtureMotion==='turning'?Math.sin((now-window.epoch)/5000)*.4+i*.15:i*.15;if(window.fixtureMotion==='articulated')for(const w of [...f.state.ships[i].cannons,...f.state.ships[i].harpoons]){w.yaw=Math.sin((now-window.epoch)/700)*.3;w.pitch=Math.sin((now-window.epoch)/900)*.1;}}}
   window.shipCost=0;const start=performance.now();const result=original.call(this,now,dt);if(window.measure){window.measure.cpu.push(performance.now()-start);window.measure.timestamps.push(now);window.measure.geometry.push(r.perspective?.shipGeometryMs??window.shipCost??0);window.measure.uploads.push(r.perspective?.retainedShips?.uploadBytes??r.perspective?.stats().instanceUploadBytes??0);}return result;};
  r.snapshots.sample=()=>({state:f.state,before:f.state,alpha:1});
  const p=r.perspective,ship=p.ship;p.ship=function(...args){const start=performance.now(),result=ship.apply(this,args);window.shipCost=(window.shipCost??0)+performance.now()-start;return result;};
  window.epoch=performance.now();return true;
 }).catch(error=>{window.mountError=error.stack;});
 </script>`);}
 const match=/^\/(before|after)\/(naval|fishing)\/(.*)$/.exec(decodeURIComponent(url.pathname));if(!match){res.writeHead(404);return res.end();}
 const [,variant,mod,tail]=match,path=resolve(root,mod,tail);assert.ok(path.startsWith(root+sep));
 let source;if(variant==='before'&&path.endsWith('.mjs')){try{source=await readFile(resolve(reference,'mods/tibia-pirates',mod,tail));}catch(e){if(e.code!=='ENOENT')throw e;}}
 source??=await readFile(path);if(width===13&&path.endsWith(sep+'ship-construction.mjs'))source=String(source).replace('width>SHIP_LIMITS.width','width>13');res.setHeader('Content-Type',mime[extname(path)]??'application/octet-stream');res.end(source);
 }catch(e){res.writeHead(500);res.end(e.stack);}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}`;
async function wait(expression){const deadline=Date.now()+60000;while(Date.now()<deadline){if(await browser.evaluate(expression))return;const error=await browser.evaluate('window.mountError');if(error)throw Error(error);const failed=await browser.evaluate('window.game?.renderer?.cameraFailed');if(failed)throw Error('Camera failed: '+JSON.stringify(browser.events.filter(e=>e.method==='Runtime.exceptionThrown').slice(-2)));await delay(100);}throw Error('Wait timeout: '+expression);}
const pct=(values,p)=>{const a=values.toSorted((a,b)=>a-b);return a[Math.min(a.length-1,Math.floor(a.length*p))];};
try{
 const variants=(process.env.SHIP_UPDATE_VARIANTS??'before,after').split(','),counts=(process.env.SHIP_UPDATE_COUNTS??'1,3').split(',').map(Number),modes=(process.env.SHIP_UPDATE_CAMERAS??'third,p45').split(','),motions=(process.env.SHIP_UPDATE_MOTIONS??'stationary,turning').split(',');
 const game=process.env.SHIP_UPDATE_GAME??'naval';
 const trials=Number(process.env.SHIP_UPDATE_TRIALS??3),warmup=Number(process.env.SHIP_UPDATE_WARMUP??3000),duration=Number(process.env.SHIP_UPDATE_DURATION??10000);
 for(let trial=0;trial<trials;trial++)for(const count of counts)for(const variant of trial%2?[...variants].reverse():variants){
  const layout={...defaultLayout(),version:2,classId:'custom',...constructionHull(length,width,length<11?'open':'two-deck')},teams=['azure','coral','third'].slice(0,count);
  const world=new ShipWarsMatch({seed:42,bots:false,teams,shipLoadouts:Object.fromEntries(teams.map(t=>[t,{layout}]))});
  const actor=world.join('benchmark',{team:'azure',heroId:'adventurer'});
  for(const [i,s]of world.ships.entries())Object.assign(s,{x:100+(i===1?24:0),y:100+(i===2?24:0),heading:i*.15});
  if(count===3){world.ships[2].team='coral';for(const a of world.crew)if(a.team==='third')a.team='coral';}
  actor.local={x:0,y:0,z:length<11?.85:4};fixture={selected:actor.id,state:world.snapshot()};fixture.state.creatures=[];fixture.state.time=120;if(process.env.SHIP_UPDATE_FLOOR==='lower')actor.local.z=fixture.state.crew.find(a=>a.id===actor.id).local.z=.85;
  if(game==='fishing'){const e=new FishingExpedition({seed:42});e.join('fixture',{heroId:'adventurer'});e.start();fixture.state={...e.snapshot(),ships:fixture.state.ships,crew:fixture.state.crew,creatures:[],time:120,phase:'live'};}
  await browser.navigate(base+'/bench?variant='+(variant.startsWith('after')?'after':'before')+'&game='+game);await wait("Boolean(document.querySelector('[data-hero=corsair]'))");await browser.evaluate("document.querySelector('[data-hero=corsair]').click()");await wait("typeof window.game?.dispose==='function'");
  await browser.evaluate(`window.game.renderer.cameraController.yaw=-.65;window.game.renderer.cameraController.pitches.third=.45;window.game.renderer.cameraController.distance=12;if(window.game.renderer.perspective.retainedShips)window.game.renderer.perspective.retainedShips.chunkSize=${(variant.split(':')[1]??process.env.SHIP_UPDATE_CHUNK??'floor')==='floor'?'Infinity':Number(variant.split(':')[1]??process.env.SHIP_UPDATE_CHUNK??8)}`);
  for(const camera of modes)for(const motion of motions){
   if(motion==='damaged')await browser.evaluate(`(()=>{for(const s of window.game.state.ships){s.deckHoles.push({x:3,y:1,z:4,progress:0});s.deckRevision++;s.damageRevision++;const c=s.components.find(c=>c.id.includes('hull-wall'));if(c){c.hp=0;c.destroyed=true;}}})()`);
   await browser.evaluate(`window.game.renderer.setCameraMode(${JSON.stringify(camera)});window.fixtureMotion=${JSON.stringify(motion)};`);await wait('!window.game.renderer.cameraController.transition');await delay(warmup);
   await browser.evaluate('window.shipCost=0;window.measure={cpu:[],timestamps:[],geometry:[],uploads:[]}');await delay(duration);
   const result=await browser.evaluate('(()=>{const m=window.measure;window.measure=null;return {...m,stats:window.game.renderer.perspective.stats(),failed:window.game.renderer.cameraFailed,reason:window.game.renderer.failureReason,work:window.game.renderer.renderStats?.()};})()');
   assert.equal(Boolean(result.failed),false,result.reason);assert.ok(result.cpu.length>0);
   const intervals=result.timestamps.slice(1).map((v,i)=>v-result.timestamps[i]);reports.push({game,length,width,stressOnly:width>11,trial,count,variant,camera,motion,chunk:variant.split(':')[1]??process.env.SHIP_UPDATE_CHUNK??'floor',samples:result.cpu.length,cpuP50:pct(result.cpu,.5),cpuP95:pct(result.cpu,.95),cpuP99:pct(result.cpu,.99),intervalP95:pct(intervals,.95),geometryP50:pct(result.geometry,.5),geometryP95:pct(result.geometry,.95),uploads:result.uploads,stats:result.stats,work:result.work});console.log(JSON.stringify({...reports.at(-1),uploads:undefined,stats:undefined,work:undefined}));
   if(process.env.SHIP_UPDATE_VERIFY==='1'&&camera==='third'){
    const hits=await browser.evaluate(`(()=>{window.fixtureMotion=null;const r=window.game.renderer;for(const s of window.game.state.ships)s.heading=0;r.cameraReady=false;r.frame(25000,0);return [[.5,.55],[.3,.65],[.7,.65],[.5,.8]].map(([x,y])=>{const hit=r.perspective.pick(x*r.width,y*r.height);return hit?{type:hit.type,shipId:hit.shipId,objectId:hit.object?.id,point:hit.point}:null;});})()`);
    const key=count+':'+camera+':'+motion;if(variant==='before')pickReferences.set(key,hits);else if(pickReferences.has(key)){const old=pickReferences.get(key);for(let i=0;i<hits.length;i++){assert.equal(hits[i]?.type,old[i]?.type);assert.equal(hits[i]?.shipId,old[i]?.shipId);assert.equal(hits[i]?.objectId,old[i]?.objectId);if(hits[i])for(const axis of ['x','y','z'])assert.ok(Math.abs(hits[i].point[axis]-old[i].point[axis])<1e-4);}pickChecks.push({key,hits});}
   }
   if(process.env.SHIP_UPDATE_PIXELS==='1'&&camera==='p45'){
    const hash=await browser.evaluate(`(async()=>{
      window.fixtureMotion=null;const r=window.game.renderer,old=r.painter,draw=r.outfitPainter.draw;
      const models=Object.fromEntries([...old.models].map(([key,value])=>[key,value.model]));
      r.painter=new old.constructor(models,false,{deferSync:false});r.outfitPainter.draw=()=>false;
      try{for(const s of window.game.state.ships)s.heading=0;r.navigation.reset();r.pan=r.navigation.offset;r.cameraReady=false;r.hoveredObjectId=null;r.frame(25000,0);
       const data=r.canvas.getContext('2d').getImageData(0,0,r.canvas.width,r.canvas.height).data;
       return [...new Uint8Array(await crypto.subtle.digest('SHA-256',data))].map(v=>v.toString(16).padStart(2,'0')).join('');
      }finally{r.painter.dispose();r.painter=old;r.outfitPainter.draw=draw;}
    })()`);

    const key=count+':'+camera+':'+motion;if(variant==='before')pixelReferences.set(key,hash);else if(pixelReferences.has(key)){pixelChecks.push({key,before:pixelReferences.get(key),after:hash});assert.equal(hash,pixelReferences.get(key),'P45 pixels changed: '+key);}

   }
   if(trial===0)await browser.screenshot(`${variant.replaceAll(':','-')}-${count}-${camera}-${motion}`);
  }
  await browser.evaluate('window.game.dispose();window.game=null;');
 }
 errors.push(...browser.events.filter(e=>e.method==='Runtime.exceptionThrown'||e.method==='Runtime.consoleAPICalled'&&e.params.type==='error').map(e=>e.params));assert.deepEqual(errors,[]);
}catch(e){errors.push(e.stack,...browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails));await browser.screenshot('failure').catch(()=>{});throw e;}
finally{await writeFile(resolve(folder,'results.json'),JSON.stringify({reports,pixelChecks,pickChecks,errors,node:process.version,note:'Real Naval client HUD/input/render loop with deterministic in-memory transport; no live network latency claim.'},null,2));await browser.close();await new Promise(r=>server.close(r));}
