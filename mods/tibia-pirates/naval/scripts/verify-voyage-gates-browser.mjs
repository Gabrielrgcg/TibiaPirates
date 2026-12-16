import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createBountyCampaignServer} from '../bounties-server.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
import {hullGeometry} from '../src/ship-collision.mjs';
import {MORTAR} from '../src/weapon-profile.mjs';
import {reviewBrowser} from './review-browser.mjs';

const folder=resolve(process.argv[2]??'build/test-results/voyage-gates');await mkdir(folder,{recursive:true});
const store=new BountyStore(),app=createBountyCampaignServer({enabled:true,store}),address=await app.listen(0),browser=await reviewBrowser(folder);
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const wait=async predicate=>{for(let n=0;n<200;n++){if(await predicate())return;await pause(200);}throw Error('Gate UI timeout: '+predicate);};
const click=async selector=>{await wait(()=>browser.evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`));await browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);};
const key=async value=>{await browser.evaluate("document.querySelector('.sw-ocean').focus()");for(const type of ['keyDown','keyUp'])await browser.send('Input.dispatchKeyEvent',{type,key:value,code:'Key'+value.toUpperCase(),windowsVirtualKeyCode:value.toUpperCase().charCodeAt(0)});};
const report={checks:[],errors:[]};
try{
 await browser.navigate(`http://127.0.0.1:${address.port}/`);await wait(()=>browser.evaluate("Boolean(document.querySelector('#board'))"));
 await browser.evaluate(`(async()=>{const {ShipWarsRenderer}=await import('/src/renderer.mjs'),frame=ShipWarsRenderer.prototype.frame;ShipWarsRenderer.prototype.frame=function(...args){const result=frame.apply(this,args);window.gateReview=this;return result;};})()`);
 await click('#board');await click('[data-slot="1"]');await click('.cp-main-actions button:last-child');await click('[data-difficulty="story"]');await click('.atlas-launch');
 await wait(()=>app.match.campaignPhase==='approach');const w=app.match,step=w.step.bind(w);w.step=()=>{};w.bots=false;w.terrain=[];
 await wait(()=>browser.evaluate("document.querySelectorAll('.arcade-checkpoint-lines:not([hidden]) line').length===4"));
 await key('m');await wait(()=>browser.evaluate('window.gateReview.overview'));await pause(1000);
 const lines=await browser.evaluate("[...document.querySelectorAll('.arcade-checkpoint-lines line')].map(l=>({x1:+l.getAttribute('x1'),x2:+l.getAttribute('x2'),y1:+l.getAttribute('y1'),y2:+l.getAttribute('y2')}))");
 assert.equal(lines.length,4);assert.ok(lines.every(l=>Math.abs(l.x1-l.x2)<.001&&l.y1>l.y2));await browser.screenshot('01-chart-lines');
 await key('m');await wait(()=>browser.evaluate('!window.gateReview.overview'));
 Object.assign(w.ships[0],{x:w.waypoint.x-2,y:24,vx:0,vy:0,throttle:0});await pause(1400);await browser.screenshot('02-p45-line');
 await key('c');await wait(()=>browser.evaluate("window.gateReview.cameraController.mode==='third'"));await pause(1000);await browser.screenshot('03-third-person-guide');
 for(let checkpoint=1;checkpoint<w.route.length;checkpoint++){
  const gate=w.waypoint,ship=w.ships[0],y=checkpoint%2?24:168;
  Object.assign(ship,{x:gate.x-.05,y,vx:3,vy:0,heading:0,turnRate:0,throttle:0});step(.1);
  assert.ok(ship.x>=gate.x);assert.equal(w.routeIndex,Math.min(checkpoint+1,w.route.length-1));
  report.checks.push({checkpoint,y,crossedX:ship.x,gateX:gate.x});
  await wait(()=>browser.evaluate(`window.gateReview.state.campaign.checkpoint===${w.routeIndex}&&window.gateReview.state.campaign.phase===${JSON.stringify(w.campaignPhase)}`));
 }
 assert.equal(w.campaignPhase,'cinematic');const [own,boss]=w.ships;
 const clearance=Math.hypot(boss.x-own.x,boss.y-own.y)-hullGeometry(own).radius-hullGeometry(boss).radius;assert.ok(clearance>MORTAR.range);
 await wait(()=>browser.evaluate("Boolean(document.querySelector('.arcade-cinematic'))"));await browser.screenshot('04-distant-boss-intro');
 w.step=step;await click('.cinema-top button');await wait(()=>browser.evaluate("document.querySelector('.bc-actions button')?.textContent.includes('ENGAGE')"));await click('.bc-actions button');
 await wait(()=>browser.evaluate("window.gateReview.state.campaign.phase==='combat'&&!window.gateReview.cinematicTarget&&window.gateReview.cameraController.mode==='third'"));await pause(700);await browser.screenshot('05-combat-camera-return');
 report.clearance=clearance;report.mortarRange=MORTAR.range;report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails.text);assert.deepEqual(report.errors,[]);console.log(JSON.stringify(report,null,2));
}catch(error){report.failure=error.stack;await browser.screenshot('failure').catch(()=>{});throw error;}
finally{await writeFile(resolve(folder,'report.json'),JSON.stringify(report,null,2));await browser.close();await app.close();store.close();}
