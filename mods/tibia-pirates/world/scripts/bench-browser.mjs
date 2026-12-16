import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';import {resolve} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';import {loadMainland} from '../../naval/mainland.mjs';import {mintWorldTicket} from '../tickets.mjs';import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';
const args=process.argv.slice(2),thaisDusk=args.includes('--thais-dusk');
const output=resolve(args.find(arg=>arg!=='--thais-dusk')??'build/pirates-mmo-review/browser-performance');await mkdir(output,{recursive:true});const directory=resolve(output,'saves-'+Date.now()),app=await createPiratesDev({directory,mainland:loadMainland({enabled:true}),worldEnabled:true});let browser,progress;const report={};const pause=ms=>new Promise(ok=>setTimeout(ok,ms));
try{const {port}=await app.listen(0),base='http://127.0.0.1:'+port,c=app.world.store.createCharacter('benchmark',{name:'Frame Mariner',sex:'male'}),secret=await readFile(resolve(directory,'world/local-secret'),'utf8'),ticket=mintWorldTicket({account:'benchmark',scope:'world',characterId:c.id},secret,Math.floor(Date.now()/1000)),entry=await(await fetch(base+'/world/api/enter',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket})})).json();assert(entry.token);
 browser=await reviewBrowser(output,{profileDirectory:resolve(output,'chromium'),args:['--disable-component-update','--disable-features=OptimizationHints,OptimizationGuideModelDownloading','--disk-cache-size=1048576','--disable-gpu-shader-disk-cache']});progress=setInterval(()=>console.log('Browser benchmark: '+(report.phase??'loading')),15000);await browser.send('Network.enable');await browser.send('Performance.enable');await browser.navigate(base+'/');await browser.wait(()=>browser.evaluate("Boolean(document.querySelector('.world-login'))"));await browser.evaluate(`window.qaPromise=import('/pirates/modules/world/web/client.mjs').then(m=>m.mountWorld({element:document.body,token:${JSON.stringify(entry.token)},characterId:${JSON.stringify(c.id)},onExit(){},onGames(){}})).then(async h=>{window.qa=h;await h.renderer.setCameraMode('third');});true`);await browser.wait(()=>browser.evaluate('Boolean(window.qa?.renderer.perspectiveActive)'));report.phase='warming';await pause(10000);
 report.before=await browser.send('Performance.getMetrics');await browser.evaluate("(()=>{const r=qa.renderer,draw=r.frame.bind(r);window.qaFrames=[];window.qaPhase='idle';let last,previousCost;r.frame=(now,dt)=>{const at=performance.now(),gap=last===undefined?null:at-last;last=at;draw(now,dt);const cost=performance.now()-at;qaFrames.push({phase:qaPhase,at,cost,gap,previousCost});previousCost=cost;};r.canvas.focus();return true;})()");
 if(thaisDusk){
  report.phase='Thais arrival at dusk';
  await browser.evaluate("window.qaPhase='arrival';true");
  const world=app.world.world,city=world.atlas.cities.find(c=>c.id==='thais');
  const street={x:city.point.x-4,y:city.point.y-1,z:city.point.z,floor:7};
  assert.ok(world.land.support(street)&&world.land.clearance(street));
  const started=world.time,effectsAt=world.environment.effectsAt.bind(world.environment);
  world.environment.effectsAt=(...args)=>{
   const effects=effectsAt(...args);
   return {...effects,palette:{...effects.palette,phase:.22+Math.min(.10,(world.time-started)/110)}};
  };
  world.place(world.active(c.id),street);
  await browser.wait(()=>browser.evaluate(`Math.abs(qa.state.crew.find(a=>a.id===qa.renderer.selected).worldPosition.x-${street.x})<1`));
  await pause(6000);
  report.arrival=await browser.evaluate(`(()=>{
   const frames=qaFrames.filter(f=>f.phase==='arrival'&&f.gap!=null),gaps=frames.map(f=>f.gap).sort((a,b)=>a-b);
   const worst=frames.reduce((a,b)=>a.gap>=b.gap?a:b),crab=[...qa.renderer.outfitPainter.creatureModels.assets].find(([def])=>def.file==='Scarlet_Reef_Crab-game.glb')?.[1];
   let triangles=0;crab?.scene.traverse(m=>{if(m.isMesh)triangles+=(m.geometry.index?.count??m.geometry.attributes.position.count)/3;});
   return {frames:gaps.length,previousRenderMs:worst.previousCost,otherTimeMs:worst.gap-worst.previousCost,peakAtMs:worst.at-frames[0].at,crabReady:Boolean(crab),crabTriangles:triangles,gapP95:gaps[Math.floor(gaps.length*.95)],gapMax:gaps.at(-1),
    actors:qa.state.crew.length,crabs:qa.state.monsters.filter(m=>m.looktype===112).length,lights:qa.state.fixedLights.length};
  })()`);
  assert.ok(report.arrival.frames>0);
  report.arrival.mortarRequests=browser.events.filter(e=>e.method==='Network.requestWillBeSent'&&new URL(e.params.request.url).pathname.endsWith('/pirate-heavy-mortar.glb')).length;
  assert.equal(report.arrival.mortarRequests,0,'A cold Thais street must not request the heavy mortar');
  if(report.arrival.crabs){
   assert.ok(report.arrival.crabReady,'Cold arrival must present the private crab model');
   assert.ok(report.arrival.crabTriangles>0&&report.arrival.crabTriangles<2000,'Game crab exceeds its triangle budget');
  }
  await browser.evaluate("window.qaPhase='idle';true");
 }
 report.phase='idle sample';await pause(5000);await browser.evaluate("window.qaPhase='walking';true");report.phase='walking sample';for(let i=0;i<4;i++)for(const [key,code,vk]of [['d','KeyD',68],['a','KeyA',65]]){await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key,code,windowsVirtualKeyCode:vk});await pause(500);await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode:vk});}await pause(800);
 report.frames=await browser.evaluate("(()=>{const percentile=(a,p)=>a.sort((x,y)=>x-y)[Math.floor(a.length*p)],rows=phase=>{const values=qaFrames.filter(f=>f.phase===phase),cost=values.map(f=>f.cost),gaps=values.filter(f=>f.gap).map(f=>f.gap);return {frames:values.length,cpuP50:percentile(cost,.5),cpuP99:percentile(cost,.99),gapP50:percentile(gaps,.5),gapP99:percentile(gaps,.99),fps:1000/(gaps.reduce((a,b)=>a+b,0)/gaps.length)};},r=qa.renderer,p=r.perspective,gl=p.renderer.getContext(),debug=gl.getExtension('WEBGL_debug_renderer_info');return {idle:rows('idle'),walking:rows('walking'),gpu:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):null,renderer:p.stats(),land:r.landClient.geometry.bytes,world:p.coast.world.stats};})()");const stats=report.frames.world;assert(stats.bytes<=24*1048576);assert(stats.textureBytes<=64*1048576);assert(stats.scenery.bytes<=8*1048576);assert(stats.scenery.textureBytes<=24*1048576);assert(report.frames.land<=4*1048576);
 report.phase='return to aligned camera';
 await browser.evaluate("window.benchView=qa.renderer.perspective;document.querySelector('[data-view]').click();true");
 await browser.wait(()=>browser.evaluate("qa.renderer.cameraController.mode==='aligned'&&!qa.renderer.cameraController.transition"));
 assert(await browser.evaluate('qa.renderer.perspective===benchView'));
 report.phase='leave world';
 await browser.evaluate("document.querySelector('[data-exit]').click();true");
 await browser.wait(async()=>app.world.world.crew.length===0);
 await browser.evaluate('qa.dispose();window.qa=null;true');
 await browser.wait(()=>browser.evaluate('benchView.disposed&&benchView.renderer.getContext().isContextLost()'));
 report.released3D=true;
 await browser.send('HeapProfiler.collectGarbage');
 report.afterExit=await browser.send('Performance.getMetrics');report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);report.resources=browser.events.filter(e=>e.method==='Network.responseReceived'&&e.params.response.status>=400).map(e=>({url:e.params.response.url,status:e.params.response.status}));assert.deepEqual(report.errors,[]);assert.deepEqual(report.resources,[]);report.passed=true;
}catch(error){report.error=error.stack;process.exitCode=1;console.error(error.message);}finally{clearInterval(progress);await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));await browser?.close();await app.close();}console.log(JSON.stringify(report));
