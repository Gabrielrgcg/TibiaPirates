import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile,readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {FishingExpedition} from '../src/simulation.mjs';
import {createCoastPreview} from './preview-coast.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';
import {directoryBytes,watchReviewBudget} from './review-disk-budget.mjs';

const output=resolve(process.argv[2]??'build/coast-lazy-review'),profile=JSON.parse(await readFile('assets/map/coasts/thais.json','utf8'));
await mkdir(output,{recursive:true});const world=new FishingExpedition({seed:860,bots:false,forcePrototype:true,coastalMap:profile}),actor=world.join('profile',{heroId:'quartermaster'});world.start();
const fixture={state:world.snapshot(),selected:actor.id};assert.ok(fixture.state.map.coast?.raster,'The diagnostic must use the native coastal map.');
const app=createCoastPreview(),handler=app.server.listeners('request')[0];app.server.removeAllListeners('request');
app.server.on('request',(req,res)=>{
 if(req.url==='/__p45-fixture'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});return res.end(JSON.stringify(fixture));}
 if(req.url==='/__p45-profile'){
  res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'});return res.end(`<!doctype html><link rel="icon" href="data:,"><style>html,body{margin:0;overflow:hidden}canvas{width:100vw;height:100vh}</style><canvas></canvas><script type=module>
  import {FishingRenderer} from '/modules/fishing/src/renderer.mjs';import {loadShipModels} from '/modules/naval/src/renderer.mjs';import {loadHeroAppearances} from '/modules/naval/src/hero-appearance.mjs';
  try{
   // Simulate an active foreground view even when headless Chromium marks its target hidden.
   Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});
   const [fixture,ships,creatures,painter]=await Promise.all([fetch('/__p45-fixture').then(r=>r.json()),loadShipModels(),fetch('/modules/fishing/assets/creatures.json').then(r=>r.json()),loadHeroAppearances()]);
   window.state=fixture.state;window.r=new FishingRenderer(document.querySelector('canvas'),ships,creatures,{outfitPainter:painter});
   r.configurePresentation({quality:'balanced',adaptive:false,cinematic:false,edgeScroll:false});await r.loadEquipment();await r.prepareMap(state);await r.enableCameras(message=>{window.failure=message;});r.update(state,fixture.selected);r.walker.sample=()=>null;r.snapshots.sample=()=>({state,before:state,alpha:1});
   window.clock=30000;window.draws=0;window.step=()=>{clock+=1000/60;state.time=clock/1000;const start=performance.now();r.drawFrame(clock,1/60);draws++;return performance.now()-start;};
   window.measure=async()=>{const cpu=[],before=r.outfitPainter.renders;for(let i=0;i<48;i++){const cost=step();if(i>=12)cpu.push(cost);await new Promise(resolve=>setTimeout(resolve,8));}cpu.sort((a,b)=>a-b);return {cpuMs:{p50:cpu[18],p95:cpu[34]},actualDraws:48,actualZoom:r.camera.zoom,heroRenders:r.outfitPainter.renders-before,native:r.nativeCoastView.stats};};window.ready=true;
  }catch(error){window.failure=error.stack;}
  </script>`);
 }
 return handler(req,res);
});
const report={fixture:'Controlled presentation-only renderer; no game/network tick, fixed 60 Hz animation clock, explicit foreground visibility and real drawFrame calls. CPU costs only, not FPS.'};let browser,deadline,monitor;
try{
 const address=await app.listen(0,'127.0.0.1'),profileName=(await readdir(output,{withFileTypes:true})).find(e=>e.isDirectory()&&(e.name==='browser'||e.name.startsWith('browser-')))?.name??'browser';browser=await reviewBrowser(output,{profileDirectory:resolve(output,profileName),args:['--disable-component-update','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows','--disable-features=OptimizationHints,OptimizationGuideModelDownloading,msEdgeEntityExtraction','--disk-cache-size=1048576','--media-cache-size=1','--disable-gpu-shader-disk-cache']});monitor=watchReviewBudget(output,browser,report);
 deadline=setTimeout(()=>void browser.close(),8*60000);await browser.navigate('http://127.0.0.1:'+address.port+'/__p45-profile');await browser.wait(()=>browser.evaluate('window.ready||window.failure'));assert.equal(await browser.evaluate('window.failure??null'),null);
 report.population=await browser.evaluate('({crew:state.crew.length,creatures:state.creatures.length,ships:state.ships.length})');
 const point=async(target,zoom)=>browser.evaluate(`r.navigation.reset();r.pan=r.navigation.offset;r.cinematicTarget=${JSON.stringify(target)};r.cinematicZoom=${zoom};r.camera.zoom=${zoom};r.cameraReady=false;`);
 const boat=fixture.state.ships.find(s=>s.team===actor.team),city={x:profile.ports[0].x+40,y:profile.ports[0].y+30};
 console.log('Controlled P45: animated entities');await point({x:boat.x,y:boat.y},1);report.idle=await browser.evaluate('measure()');
 await browser.evaluate('state.crew.forEach(a=>{if(!a.stationId){a.moving=true;a.running=true;}})');await browser.send('Profiler.enable');await browser.send('Profiler.start');report.animated=await browser.evaluate('measure()');const {profile:cpu}=await browser.send('Profiler.stop');
 const hits=cpu.nodes.reduce((n,r)=>n+(r.hitCount??0),0);report.animated.selfSamples=cpu.nodes.filter(n=>n.hitCount).sort((a,b)=>b.hitCount-a.hitCount).slice(0,18).map(n=>({function:n.callFrame.functionName||'(anonymous)',file:n.callFrame.url.replace(/^http:\/\/127\.0\.0\.1:\d+\//,''),percent:100*n.hitCount/hits}));
 await browser.evaluate('state.crew.forEach(a=>a.moving=a.running=false)');report.zoom=[];
 for(const zoom of [1,.5,.25]){console.log('Controlled P45: dense coast zoom '+zoom);await point(city,zoom);const result=await browser.evaluate('measure()');assert.ok(Math.abs(result.actualZoom-zoom)<.001);assert.equal(result.native.error,null);assert.ok(result.native.bytes<=8*1048576);report.zoom.push({zoom,...result});}
 assert.ok(report.zoom[2].native.drawn>report.zoom[0].native.drawn);assert.ok(report.animated.heroRenders>0);assert.equal(await browser.evaluate('Boolean(r.perspective)'),false);
 await browser.screenshot('03-controlled-p45');report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);assert.deepEqual(report.errors,[]);report.passed=true;console.log(JSON.stringify(report,null,2));
}catch(error){report.failure=error.stack;throw error;}
finally{monitor?.();clearTimeout(deadline);await browser?.close();await app.close();report.artifactBytes=await directoryBytes(output);await writeFile(resolve(output,'p45-profile.json'),JSON.stringify(report,null,2));}
