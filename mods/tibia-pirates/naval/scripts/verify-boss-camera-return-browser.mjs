import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createBountyCampaignServer} from '../bounties-server.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
import {reviewBrowser} from './review-browser.mjs';

const folder=resolve(process.argv[2]??'build/test-results/boss-camera-return');await mkdir(folder,{recursive:true});
const store=new BountyStore(),app=createBountyCampaignServer({enabled:true,store}),address=await app.listen(0),browser=await reviewBrowser(folder);
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const wait=async predicate=>{for(let n=0;n<200;n++){if(await predicate())return;await pause(200);}throw Error('Camera handoff UI timeout: '+predicate);};
const click=async selector=>{await wait(()=>browser.evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`));await browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);};
const key=async(key,down)=>browser.send('Input.dispatchKeyEvent',{type:down?'keyDown':'keyUp',key,code:'Key'+key.toUpperCase(),windowsVirtualKeyCode:key.toUpperCase().charCodeAt(0)});
const sample=()=>browser.evaluate(`(()=>{const r=window.cameraReview,p=r.audioPose.position;return {mode:r.cameraController.mode,zoom:r.zoom,error:Math.hypot(r.camera.x-p.x,r.camera.y-p.y),position:p,override:Boolean(r.cinematicTarget||r.cinematicView||r.cinematicZoom),pan:{...r.pan}};})()`);
const report={checks:[],errors:[]};
try{
 await browser.navigate(`http://127.0.0.1:${address.port}/`);await wait(()=>browser.evaluate("Boolean(document.querySelector('#board'))"));
 await browser.evaluate(`(async()=>{const {ShipWarsRenderer}=await import('/src/renderer.mjs'),frame=ShipWarsRenderer.prototype.frame;ShipWarsRenderer.prototype.frame=function(...args){const result=frame.apply(this,args);window.cameraReview=this;return result;};})()`);
 await click('#board');await click('[data-slot="1"]');await click('.cp-main-actions button:last-child');await click('[data-difficulty="story"]');await click('.atlas-launch');
 await wait(()=>app.match.campaignPhase==='approach');app.match.bots=false;
 // Bound this camera check's native held key by simulation time, even when software rendering delays key-up.
 let walkBudget=0;const crewStep=app.match.crewStep.bind(app.match);
 app.match.crewStep=(actor,ship,dt)=>{if(!actor.bot){if(walkBudget<=0)actor.input.moveX=actor.input.moveY=0;else if(Math.hypot(actor.input.moveX,actor.input.moveY)>.01)walkBudget-=dt;}return crewStep(actor,ship,dt);};
 for(const mode of ['p45','third'])for(const exit of ['skip','complete']){
  if((await sample()).mode!==mode){await browser.evaluate("document.querySelector('.sw-ocean').focus()");await key('c',true);await key('c',false);await wait(async()=>(await sample()).mode===mode);}
  await browser.evaluate('window.cameraReview.zoom=.95');
  app.match.campaignPhase='cinematic';app.match.cutsceneElapsed=0;
  await wait(()=>browser.evaluate("Boolean(document.querySelector('.arcade-cinematic'))"));await pause(900);
  assert.equal((await sample()).mode,'p45');
  if(exit==='skip')await click('.cinema-top button');else{app.match.cutsceneElapsed=100;app.match.step(.1);}
  await wait(()=>browser.evaluate("document.querySelector('.bc-actions button')?.textContent.includes('ENGAGE')"));await click('.bc-actions button');
  await wait(()=>app.match.campaignPhase==='combat');await pause(650);
  const before=await sample();assert.equal(before.mode,mode);assert.equal(before.zoom,.95);assert.equal(before.override,false);assert.ok(before.error<.15,JSON.stringify(before));
  walkBudget=.18;await browser.evaluate("document.querySelector('.sw-ocean').focus()");await key('d',true);await pause(450);await key('d',false);await pause(800);
  const after=await sample(),actor=app.match.crew.find(a=>!a.bot);assert.ok(Math.hypot(after.position.x-before.position.x,after.position.y-before.position.y)>.1,'real walking input moves the player after the cutscene');assert.ok(after.error<.2,JSON.stringify(after));
  assert.equal(actor.dead,false);assert.equal(after.mode,mode);assert.equal(after.override,false);await browser.screenshot(`${mode}-${exit}-following`);report.checks.push({expectedMode:mode,exit,...after});
 }
 app.match.damage(app.match.ships[1],999999,'azure');app.match.settle();
 await wait(()=>app.match.campaignPhase==='reward');await pause(500);
 const victory=await sample();assert.equal(victory.override,false);assert.equal(victory.mode,'third');assert.equal(victory.zoom,.95);assert.ok(victory.error<.2);report.checks.push({exit:'boss-defeat',...victory});
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails.text);assert.deepEqual(report.errors,[]);console.log(JSON.stringify(report,null,2));
}catch(error){report.failure=error.stack;await browser.screenshot('failure').catch(()=>{});throw error;}
finally{await writeFile(resolve(folder,'report.json'),JSON.stringify(report,null,2));await browser.close();await app.close();store.close();}
