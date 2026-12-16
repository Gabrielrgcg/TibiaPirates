import assert from 'node:assert/strict';
import {mkdir,writeFile,readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createCoastPreview} from './preview-coast.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';
import {directoryBytes,watchReviewBudget} from './review-disk-budget.mjs';

const output=resolve(process.argv[2]??'build/coast-lazy-review');await mkdir(output,{recursive:true});
const app=createCoastPreview(),report={fixture:'One ordinary-population coast snapshot, animated presentation clock, fixed balanced quality. Alternating P45 measurements with the optional renderer absent/resident; no authority changes.'};
let browser,monitor,deadline;
try{
 const address=await app.listen(0,'127.0.0.1'),profileName=(await readdir(output,{withFileTypes:true})).find(e=>e.isDirectory()&&(e.name==='browser'||e.name.startsWith('browser-')))?.name??'browser';
 browser=await reviewBrowser(output,{profileDirectory:resolve(output,profileName),args:['--disable-component-update','--disable-features=OptimizationHints,OptimizationGuideModelDownloading,msEdgeEntityExtraction','--disk-cache-size=1048576','--media-cache-size=1','--disable-gpu-shader-disk-cache']});
 monitor=watchReviewBudget(output,browser,report);deadline=setTimeout(()=>{report.timedOut=true;void browser.close();},9*60000);
 const wait=e=>browser.wait(()=>browser.evaluate(e)),click=async selector=>{await wait(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);await browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);};
 await browser.send('Network.enable');await browser.navigate('http://127.0.0.1:'+address.port+'/');await wait("window.game?.state?.phase==='harbor'");
 report.initial=await browser.evaluate('({perspective:Boolean(game.renderer.perspective),loading:game.renderer.cameraLoading,canvases:document.querySelectorAll(".dw-perspective").length,native:game.renderer.nativeCoastView.stats})');assert.equal(report.initial.perspective,false);assert.equal(report.initial.canvases,0);
 const before=browser.events.filter(e=>e.method==='Network.requestWillBeSent').map(e=>e.params.request.url);assert.ok(!before.some(u=>u.includes('/perspective-renderer.mjs')||u.includes('/world.json?')||u.includes('/world-atlas.png?')));
 await click('[data-harbor-content] [data-action=hero]');await click('[data-hero=quartermaster]');await browser.evaluate("document.querySelector('.naval-heroes[open] [data-utility]').value='glasses'");await click('[data-confirm-hero]');await click('[data-action=start]');await wait("game.state.phase==='live'");
 await browser.evaluate(`(()=>{const r=game.renderer;window.fixture=structuredClone(game.state);window.fixtureAt=performance.now();window.fixtureTime=fixture.time;r.walker.sample=()=>null;r.snapshots.sample=()=>{fixture.time=fixtureTime+(performance.now()-fixtureAt)/1000;return {state:fixture,before:fixture,alpha:1};};r.configurePresentation({quality:'balanced',adaptive:false,cinematic:false});window.p45Zoom=r.zoom;window.nativeAtlas=r.nativeCoastView.atlas;window.nativeCommands=r.nativeCoastView.commands;
 window.sampleFrames=async()=>{const values=[],intervals=[];let previous=0;for(let i=0;i<80;i++){const now=await new Promise(requestAnimationFrame);if(i>=20){values.push(r.frameMs);intervals.push(now-previous);}previous=now;}const stats=a=>{a.sort((x,y)=>x-y);return {p50:a[Math.floor(a.length*.5)],p95:a[Math.floor(a.length*.95)]};};return {cpuMs:stats(values),rafMs:stats(intervals),native:r.nativeCoastView.stats,heroRenders:r.outfitPainter.renders,perspective:Boolean(r.perspective)};};})()`);
 report.paired=[];console.log('Lazy QA: P45 without optional context');report.paired.push({variant:'lazy',...await browser.evaluate('sampleFrames()')});
 for(let i=0;i<2;i++){
  report['prepareMs'+i]=await browser.evaluate(`(async()=>{const r=game.renderer;window.release=r.releasePerspective;r.releasePerspective=()=>{};const at=performance.now();await r.perspectiveLifecycle.ensure();return performance.now()-at;})()`);
  assert.equal(await browser.evaluate('Boolean(game.renderer.perspective)'),true);report.paired.push({variant:'resident',...await browser.evaluate('sampleFrames()')});
  await browser.evaluate('game.renderer.releasePerspective=window.release;game.renderer.releasePerspective()');report.paired.push({variant:'lazy',...await browser.evaluate('sampleFrames()')});
 }
 console.log('Lazy QA: 3D entry, map disposal and re-entry');await browser.evaluate("game.renderer.setCameraMode('third')");await wait('game.renderer.cameraFailed||game.renderer.perspective?.coast?.world.stats.chunks>=10');assert.equal(await browser.evaluate('Boolean(game.renderer.cameraFailed)'),false);
 report.loaded=await browser.evaluate('({world:game.renderer.perspective.coast.world.stats,canvases:document.querySelectorAll(".dw-perspective").length})');await browser.screenshot('01-demand-loaded');
 await browser.evaluate("window.oldView=game.renderer.perspective;window.oldWorld=oldView.coast.world;game.renderer.setCameraMode('p45')");await wait('!game.renderer.perspective');
 report.released=await browser.evaluate('({disposed:oldView.disposed,world:oldWorld.stats,canvases:document.querySelectorAll(".dw-perspective").length,sameP45Atlas:nativeAtlas===game.renderer.nativeCoastView.atlas,sameCommands:nativeCommands===game.renderer.nativeCoastView.commands,heroError:game.renderer.outfitPainter.error?.message??null})');assert.equal(report.released.disposed,true);assert.equal(report.released.world.bytes,0);assert.equal(report.released.world.bitmapBytes,0);assert.equal(report.released.canvases,0);assert.ok(report.released.sameP45Atlas&&report.released.sameCommands);assert.equal(report.released.heroError,null);
 await browser.evaluate("game.renderer.setCameraMode('third')");await wait('game.renderer.perspective?.coast?.world.ready');await browser.evaluate('game.renderer.toggleChart()');await wait('!game.renderer.perspective');assert.equal(await browser.evaluate('game.renderer.overview'),true);await browser.evaluate('game.renderer.toggleChart()');await wait('game.renderer.perspective?.coast?.world.ready');await browser.evaluate("game.renderer.setCameraMode('p45')");await wait('!game.renderer.perspective');
 report.zoom=[];for(const zoom of [1,.5,.25]){await browser.evaluate(`game.renderer.cinematicZoom=${zoom};`);report.zoom.push({zoom,...await browser.evaluate('sampleFrames()')});}
 await browser.evaluate('game.renderer.cinematicZoom=null;fixture.crew.forEach(a=>{if(!a.stationId){a.moving=true;a.running=true;}})');
 await browser.send('Profiler.enable');await browser.send('Profiler.start');report.animated=await browser.evaluate('sampleFrames()');const {profile}=await browser.send('Profiler.stop'),hits=profile.nodes.reduce((n,r)=>n+(r.hitCount??0),0);
 report.animated.selfSamples=profile.nodes.filter(n=>n.hitCount).sort((a,b)=>b.hitCount-a.hitCount).slice(0,16).map(n=>({function:n.callFrame.functionName||'(anonymous)',file:n.callFrame.url.replace(/^http:\/\/127\.0\.0\.1:\d+\//,''),percent:100*n.hitCount/hits}));
 report.actors=await browser.evaluate('({crew:fixture.crew.length,creatures:fixture.creatures.length,ships:fixture.ships.length})');await browser.screenshot('02-p45-released');
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);assert.deepEqual(report.errors,[]);assert.equal(report.budgetExceeded,undefined);report.passed=true;console.log(JSON.stringify(report,null,2));
}catch(error){report.failure=error.stack;await browser?.screenshot('failure').catch(()=>{});throw error;}
finally{monitor?.();clearTimeout(deadline);await browser?.close();await app.close();report.artifactBytes=await directoryBytes(output);await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));}
