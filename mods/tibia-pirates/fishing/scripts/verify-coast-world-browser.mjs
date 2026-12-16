import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile,readdir,stat} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createCoastPreview} from './preview-coast.mjs';
import {FishingExpedition} from '../src/simulation.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';

const output=resolve(process.argv[2]??'build/coast-world-review');await mkdir(output,{recursive:true});
const profile=JSON.parse(await readFile('assets/map/coasts/thais.json','utf8')),app=createCoastPreview({profile,expeditionFactory:options=>{
 const world=new FishingExpedition({...options,bots:false,seed:860,coastalMap:profile,oceanEffects:{waves:[],vortex:null}});world.krakens.close(world.time);world.leviathans.close(world.creatures);world.creatures=[];return world;
}}),report={checks:[]};let browser,monitor;
async function size(path){let total=0;for(const e of await readdir(path,{withFileTypes:true})){const p=resolve(path,e.name);total+=e.isDirectory()?await size(p):(await stat(p)).size;}return total;}
try{
 const address=await app.listen(0,'127.0.0.1');browser=await reviewBrowser(output,{args:['--disable-component-update','--disable-features=OptimizationHints,OptimizationGuideModelDownloading,msEdgeEntityExtraction','--disk-cache-size=1048576','--media-cache-size=1','--disable-gpu-shader-disk-cache']});
 monitor=setInterval(()=>{void size(output).then(n=>{report.artifactBytes=n;if(n>80*1048576){report.budgetExceeded=true;void browser.close();}});},5000);
 const wait=expression=>browser.wait(()=>browser.evaluate(expression)),click=async selector=>{await wait(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);await browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);};
 await browser.send('Network.enable');await browser.navigate('http://127.0.0.1:'+address.port+'/');await wait("window.game?.state?.phase==='harbor'");
 await click('[data-harbor-content] [data-action=hero]');await click('[data-hero=quartermaster]');await browser.evaluate("document.querySelector('.naval-heroes[open] [data-utility]').value='glasses'");await click('[data-confirm-hero]');await click('[data-action=start]');await wait("game.state.phase==='live'");
 await browser.evaluate("game.renderer.setCameraMode('third');game.renderer.cameraController.yaw=-Math.PI/2;game.renderer.cameraController.pitches.third=.18;game.renderer.cameraController.distance=10");
 await wait("game.renderer.cameraFailed||game.renderer.perspective?.coast?.world.ready");assert.equal(await browser.evaluate('Boolean(game.renderer.cameraFailed)'),false);
 await wait('game.renderer.perspective.coast.world.stats.chunks>=20');await browser.screenshot('01-textured-port');
 report.checks.push(await browser.evaluate('game.renderer.perspective.coast.world.stats'));
 // Separate presentation-only views; simulation positions and saved state are untouched.
 for(const [name,target,position]of [['02-city',{x:556,y:255,z:4},{x:534,y:230,z:20}],['03-roofs',{x:590,y:268,z:6},{x:567,y:236,z:32}],['04-floor-stack',{x:605,y:310,z:5},{x:588,y:288,z:20}]]){
  await browser.evaluate(`(async()=>{const T=await import('/modules/naval/vendor/three/three.module.min.js'),p=new T.Vector3(${position.x},${position.z},${-position.y}),m=new T.Matrix4().lookAt(p,new T.Vector3(${target.x},${target.z},${-target.y}),new T.Vector3(0,1,0));game.renderer.cinematicView={opacity:1,target:${JSON.stringify(target)},position:${JSON.stringify(position)},rotation:new T.Quaternion().setFromRotationMatrix(m)};})()`);
  await new Promise(r=>setTimeout(r,2500));await browser.screenshot(name);report.checks.push(await browser.evaluate('game.renderer.perspective.coast.world.stats'));
 }
 report.frames=await browser.evaluate(`(async()=>{const values=[];for(let i=0;i<30;i++){await new Promise(requestAnimationFrame);values.push(game.renderer.frameMs);}values.sort((a,b)=>a-b);const p=game.renderer.perspective;return {rendererCpuMs:{p50:values[15],p99:values[29]},draw:p.renderer.info.render,memory:p.renderer.info.memory};})()`);
 for(const check of report.checks){assert.equal(check.error,null);assert.ok(check.bytes<=24*1048576);assert.ok(check.records>40000);}
 const errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown');assert.deepEqual(errors,[]);assert.equal(report.budgetExceeded,undefined);
 report.worldRequests=browser.events.filter(e=>e.method==='Network.requestWillBeSent'&&/\/(world.json|world-atlas.png)\?/.test(e.params.request.url)).map(e=>e.params.request.url);assert.equal(report.worldRequests.length,2);
 report.passed=true;console.log(JSON.stringify(report,null,2));
}catch(error){report.failure=error.stack;await browser?.screenshot('failure').catch(()=>{});throw error;}
finally{clearInterval(monitor);await browser?.close();await app.close();report.artifactBytes=await size(output);await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));}
