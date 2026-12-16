import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createForcePreview} from './preview-force-prototype.mjs';
import {fullRigCompetition} from './force-prototype-fixture.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';
const output=resolve(process.argv[2]??'build/force-prototype-client');await mkdir(output,{recursive:true});
const world=fullRigCompetition({cluster:true});world.phase='harbor';world.participants=[];for(const a of world.crew){a.playerId=null;a.bot=true;}
const app=createForcePreview({expeditionFactory:()=>world});let browser;
try{
 const address=await app.listen(0,'127.0.0.1');browser=await reviewBrowser(output,{profileDirectory:process.env.NAVAL_REVIEW_PROFILE});await browser.navigate(`http://127.0.0.1:${address.port}/`);await browser.wait(()=>browser.evaluate("window.game?.state?.phase==='harbor'"));
 await browser.evaluate(`(async()=>{await game.transport.command('ready',{ready:true});await game.transport.command('start',{});game.renderer.configurePresentation({quality:'balanced'});})()`);await browser.wait(()=>browser.evaluate("game.state.phase==='live'"));
 const report={fixture:'real client, HUD and SSE; five clustered competition ships, 25 crew, 47 existing animals, 60 initial control/towing cables and five nets; balanced quality',views:[]};
 for(const mode of ['p45','third']){
  await browser.evaluate(`game.renderer.setCameraMode('${mode}')`);await browser.wait(()=>browser.evaluate(`!game.renderer.cameraController.transition&&game.renderer.cameraController.mode==='${mode}'`));
  const data=await browser.evaluate(`(async()=>{const r=game.renderer,cpu=[],intervals=[];let prior;for(let i=0;i<90;i++){const time=await new Promise(requestAnimationFrame);if(i>=30){cpu.push(r.frameMs);if(prior!==undefined)intervals.push(time-prior);}prior=time;}const q=(a,p)=>a.sort((x,y)=>x-y)[Math.floor((a.length-1)*p)];return{rendererCpu:{p50:q(cpu,.5),p99:q(cpu,.99)},displayInterval:{p50:q(intervals,.5),p99:q(intervals,.99)},ships:game.state.ships.length,cables:game.state.cables.length,storage:r.sternNetVisuals.stats,gpu:r.perspective?.stats(),heapBytes:performance.memory?.usedJSHeapSize,failed:Boolean(r.cameraFailed)};})()`);
  assert.equal(data.failed,false);assert.equal(data.ships,5);report.views.push({mode,...data});await browser.screenshot('five-rigs-'+mode);
 }
 report.exceptions=browser.events.filter(e=>e.method==='Runtime.exceptionThrown');assert.equal(report.exceptions.length,0);await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{await browser?.close();await app.close();}
