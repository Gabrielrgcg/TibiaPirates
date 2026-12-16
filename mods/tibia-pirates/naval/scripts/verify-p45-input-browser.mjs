import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
import {loadMainland} from '../mainland.mjs';
import {OBJECTIVES} from '../src/lantern/catalog.mjs';
import {objectById} from '../src/simulation.mjs';
import {reviewBrowser} from './review-browser.mjs';

const output=resolve(process.argv[2]??'build/p45-fix-review');await mkdir(output,{recursive:true});
const app=await createPiratesDev({directory:resolve(output,'saves'),mainland:loadMainland({enabled:true}),lanternEnabled:true});
const report={phases:[]};let browser,deadline;
const pause=ms=>new Promise(ok=>setTimeout(ok,ms));
try{
 const address=await app.listen(0);browser=await reviewBrowser(output,{args:['--disable-component-update','--disable-background-networking','--disk-cache-size=1048576','--disable-gpu-shader-disk-cache']});deadline=setTimeout(()=>void browser.close(),5*60000);
 await browser.send('Page.addScriptToEvaluateOnNewDocument',{source:"window.addEventListener('pirates:ready',e=>window.qa=e.detail)"});
 await browser.navigate('http://127.0.0.1:'+address.port+'/lantern');await browser.wait(()=>browser.evaluate("Boolean(document.querySelector('[data-hero=adventurer]'))"));
 await browser.evaluate("document.querySelector('[data-hero=adventurer]').click();document.querySelector('[data-confirm-hero]').click()");await browser.wait(()=>browser.evaluate('Boolean(window.qa?.game)'));
 await browser.evaluate(`(()=>{const r=qa.game.renderer,frame=r.frame;window.frames=[];r.frame=function(now,dt){const start=performance.now();try{return frame.call(this,now,dt)}finally{frames.push({at:start,cpu:performance.now()-start});}};window.begin=()=>{frames=[];window.begun=performance.now();};window.result=()=>{const p=a=>{a.sort((a,b)=>a-b);return {p50:a[Math.floor(a.length*.5)]??0,p95:a[Math.floor(a.length*.95)]??0,max:a.at(-1)??0}};return {frames:frames.length,fps:1000*frames.length/(performance.now()-begun),cpu:p(frames.map(f=>f.cpu)),gap:p(frames.slice(1).map((f,i)=>f.at-frames[i].at))};};})()`);
 report.backing=await browser.evaluate('qa.game.renderer.ctx.getContextAttributes()');assert.equal(report.backing.willReadFrequently,true);
 const input=(type,key,repeat=false)=>browser.send('Input.dispatchKeyEvent',{type,key,code:'Key'+key.toUpperCase(),autoRepeat:repeat});
 async function sample(label,key){
  console.log(label);await browser.evaluate('begin()');if(key)await input('keyDown',key);
  const until=Date.now()+3000;while(Date.now()<until){await pause(40);if(key)await input('keyDown',key,true);}
  if(key)await input('keyUp',key);const phase={label,...await browser.evaluate('result()')};report.phases.push(phase);console.log(JSON.stringify(phase));assert.ok(phase.frames>10,label+' continues drawing during input');await pause(300);
 }
 await pause(1500);await sample('P45 idle');await sample('P45 held walking','d');await browser.screenshot('01-p45-walking');
 const world=app.lantern.world,actor=world.crew.find(a=>!a.bot),ship=world.ships.find(s=>s.team===actor.team);
 for(const objective of OBJECTIVES.filter(o=>o.chapter==='rookgaard'))app.lantern.store.complete(actor.profileId,objective.id);
 world.restoreShip(actor.team,app.lantern.store.load(actor.profileId));
 const bay=world.sites.find(s=>s.id==='trial-buoy');assert.ok(bay);Object.assign(ship,{x:bay.x,y:bay.y,heading:0,vx:1.5,vy:0,throttle:.6});
 for(const ally of world.crew.filter(a=>a.bot&&a.team===actor.team)){world.releaseActor(ally);ally.crewJob='repair';}
 world.board(actor);world.step(1/30);actor.local={...objectById('helm',ship).stand};assert.ok(world.interact(actor.playerId,'helm'));assert.equal(actor.stationId,'helm');
 await browser.wait(()=>browser.evaluate("qa.game.state.crew.find(a=>a.id===qa.game.session.seatId).stationId==='helm'"));
 const initial=ship.heading;await sample('P45 held rudder','a');report.turnRadians=Math.abs(Math.atan2(Math.sin(ship.heading-initial),Math.cos(ship.heading-initial)));assert.ok(report.turnRadians>.02,'actual boat heading changes under held steering');
 await input('keyDown','d');
 const rect=await browser.evaluate("(()=>{const r=document.querySelector('[data-journal]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
 const clickAt=Date.now();await browser.send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...rect});await browser.send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...rect});
 await browser.wait(()=>browser.evaluate("Boolean(document.querySelector('.lantern-dialog[open]'))"));report.buttonResponseMs=Date.now()-clickAt;await input('keyUp','d');
 await browser.evaluate("document.querySelector('.lantern-dialog').close()");await browser.screenshot('02-p45-steering');
 await browser.evaluate("qa.game.renderer.setCameraMode('third')");await browser.wait(()=>browser.evaluate('Boolean(qa.game.renderer.perspective)||Boolean(qa.game.renderer.cameraFailed)'));assert.equal(await browser.evaluate('Boolean(qa.game.renderer.cameraFailed)'),false);
 await pause(1500);await sample('3D held rudder','d');await browser.screenshot('03-third-person');
 await browser.evaluate("qa.game.renderer.setCameraMode('p45')");await pause(1000);await sample('P45 after camera return','a');
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);assert.deepEqual(report.errors,[]);report.passed=true;console.log(JSON.stringify(report,null,2));
}catch(error){report.failure=error.stack;await browser?.screenshot('failure').catch(()=>{});throw error;}
finally{clearTimeout(deadline);await browser?.close();await app.close();await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));}
