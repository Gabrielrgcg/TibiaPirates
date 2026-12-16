import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createShipWarsServer} from '../server.mjs';
import {createFishingServer} from '../../fishing/server.mjs';
import {componentByRole} from '../src/component-damage.mjs';
import {shipObjects} from '../src/naval-core.mjs';
import {reviewBrowser} from './review-browser.mjs';
import {createPiratesDev} from '../../dev.mjs';

const output=resolve(process.argv[2]??'build/test-results/repair-hammer');await mkdir(output,{recursive:true});
const browser=await reviewBrowser(output),report=[];
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(expression){const at=Date.now();while(Date.now()-at<45000){if(await browser.evaluate(expression))return;await delay(150);}throw Error('Timed out: '+expression);}
async function click(selector){await wait(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);const p=await browser.evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);for(const type of ['mousePressed','mouseReleased'])await browser.send('Input.dispatchMouseEvent',{type,...p,button:'left',clickCount:1});}
async function textClick(text){await wait(`[...document.querySelectorAll('button')].some(b=>b.textContent.trim()===${JSON.stringify(text)})`);await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)}).setAttribute('data-review-click','true')`);await click('[data-review-click]');await browser.evaluate("document.querySelector('[data-review-click]')?.removeAttribute('data-review-click')");}
async function key(value){for(const type of ['keyDown','keyUp'])await browser.send('Input.dispatchKeyEvent',{type,key:value,code:/^[123]$/.test(value)?'Digit'+value:value==='Escape'?'Escape':'Key'+value.toUpperCase(),windowsVirtualKeyCode:value==='Escape'?27:value.toUpperCase().charCodeAt(0)});}
async function verifyStationUse(world,actor,ship,mode){
 const originalRepair=world.repairShip;let repairs=0;
 world.repairShip=function(...args){if(args[2]?.id===actor.id)repairs++;return originalRepair.apply(this,args);};
 try{
  const station=shipObjects(ship).find(o=>o.kind==='harpoon');world.releaseActor(actor);actor.local={...station.stand};actor.z=station.z;
  const hole={x:actor.local.x+.7,y:actor.local.y,z:station.z,progress:0};ship.deckHoles=[hole];ship.deckRevision++;ship.damageRevision++;
  for(const slot of [1,3]){
   await key(String(slot));await wait(`window.review.state.crew.some(a=>!a.bot&&a.itemSlot===${slot}&&!a.stationId)`);
   await browser.evaluate('window.review.renderer.canvas.focus()');hole.progress=0;ship.deckHoles=[hole];ship.damageRevision++;ship.deckRevision++;
   await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key:'e',code:'KeyE',windowsVirtualKeyCode:69});
   await wait(`window.review.state.crew.some(a=>!a.bot&&a.stationId===${JSON.stringify(station.id)})`);
   // The selected hammer may work before E is pressed. Only the station interval is tested here.
   const supply=ship.supplies,progress=hole.progress,repairCalls=repairs;await delay(350);
   assert.equal(actor.stationId,station.id);assert.equal(hole.progress,progress);assert.equal(repairs,repairCalls,'E never calls player repair while operating');assert.ok(ship.supplies>=supply,'natural supply regeneration may continue');assert.ok(!actor.repair&&!actor.hammer);
   assert.notEqual(await browser.evaluate("document.querySelector('[data-hud-target]').textContent"),'Deck breach');
   await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key:'e',code:'KeyE',windowsVirtualKeyCode:69});await browser.screenshot(`${mode}-slot-${slot}-E-station`);world.releaseActor(actor);
  }
  ship.deckHoles=[];ship.deckRevision++;ship.damageRevision++;await key('1');
  return {EUsesStationBesideDamage:true,EWorksWithHammerSelected:true,EConsumesNoSupplies:true};
 }finally{world.repairShip=originalRepair;}
}
try{for(const mode of process.argv.includes('--hub-only')?[]:['naval','fishing']){
 const app=mode==='naval'?createShipWarsServer({matchOptions:{bots:false,oceanEffects:{waves:[],vortex:null}}}):createFishingServer({development:true,experimentalCameras:true});
 const original=app.server.listeners('request')[0];app.server.removeAllListeners('request');
 const css=await readFile(new URL('../../../../lobby/src/screens/pirates/pirates.css',import.meta.url),'utf8');
 app.server.on('request',(req,res)=>{
  if(req.url==='/__hammer'){res.setHeader('Content-Type','text/html');res.end(`<!doctype html><link rel="icon" href="data:,"><link rel="stylesheet" href="/__lobby.css"><style>html,body,#game{margin:0;width:100%;height:100%;overflow:hidden}</style><div id="game" class="pirates-voyage"></div><script type="module">import {${mode==='naval'?'mountShipWars':'mountFishing'} as mount} from '${mode==='naval'?'/src/avatar-client.mjs':'/modules/fishing/src/client.mjs'}';mount({element:document.querySelector('#game')}).then(g=>window.review=g);</script>`);}
  else if(req.url==='/__lobby.css'){res.setHeader('Content-Type','text/css');res.end(css.replace('../../../../mods/tibia-pirates/naval/web/pirates-theme.css',mode==='naval'?'/web/pirates-theme.css':'/modules/naval/web/pirates-theme.css'));}
  else original(req,res);
 });
 try{
  const address=await app.listen(0),eventStart=browser.events.length;await browser.navigate(`http://127.0.0.1:${address.port}/__hammer`);
  await click('[data-hero="buccaneer"]');await wait('Boolean(window.review)');await wait("window.review.state.phase==='live'");
  await wait("document.querySelectorAll('.pirates-items button').length===3");
  await click('[data-item-slot="2"]');await wait("window.review.state.crew.some(a=>!a.bot&&a.itemSlot===2)");
  assert.equal(await browser.evaluate("document.querySelector('[data-item-slot=\"2\"]').textContent.includes('Pistol')"),true);
  const world=mode==='naval'?app.match:[...app.rooms.values()][0].match,actor=world.crew.find(a=>!a.bot),ship=world.ships.find(s=>s.team===actor.team);
  // Isolate damage/contact after the normal hero/boarding/selector flow.
  world.bots=false;world.crew=world.crew.filter(a=>a===actor);for(const c of world.creatures)c.predator=false;
  Object.assign(ship,{heading:0,vx:0,vy:0,omega:0});ship.throttle=0;for(const sail of ship.sails)sail.area=0;
  if(process.argv.includes('--interaction-only')){
   const checks=await verifyStationUse(world,actor,ship,mode),errors=browser.events.slice(eventStart).filter(e=>e.method==='Runtime.exceptionThrown'||e.method==='Runtime.consoleAPICalled'&&e.params.type==='error');assert.deepEqual(errors,[]);report.push({mode,...checks,errors:[]});console.log(JSON.stringify(report.at(-1)));continue;
  }
  const part=componentByRole(ship,mode==='naval'?'port-0':ship.harpoons[0].id,mode==='naval'?'cannon':'harpoon');
  part.hp=0;part.destroyed=true;ship.damageRevision++;actor.local={x:part.x,y:part.y+.65};actor.facing=-Math.PI/2;
  await delay(250);await browser.evaluate('window.review.renderer.localAim=null');
  // Aim at the damaged base in P45 through a real mouse event.
  const point=await browser.evaluate(`(()=>{const r=window.review.renderer,s=r.viewState.ships.find(s=>s.team==='azure');return r.project(s.x+${part.x},s.y+${part.y},.85);})()`);
  await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x,y:point.y});await key('3');
  await wait('window.review.state.crew.some(a=>!a.bot&&a.hammer)');await delay(650);
  assert.ok(part.hp>0,'real held slot repairs authoritative damage');const repaired=part.hp;
  const rig=await browser.evaluate("(()=>{const r=window.review.renderer,a=r.viewState.crew.find(a=>!a.bot),i=r.outfitPainter.entries.get(a.id).instance;return {visible:i.hammer.root.visible,hand:i.hammer.root.parent.name,slot:i.itemUniform.value,pose:i.hammer.arm.bone.quaternion.toArray()};})()");
  assert.equal(rig.visible,true);assert.equal(rig.hand,'RightHand');assert.equal(rig.slot,3);
  assert.equal(await browser.evaluate('window.review.renderer.interactor'),null,'hammer mode shows no target boxes, including restored stations');
  part.hp=part.maxHp*.2;part.destroyed=true;ship.damageRevision++;
  await wait("document.querySelector('[data-hud-status]').textContent==='Repairing'&&document.querySelector('.pirates-work-meter progress').value>=.2&&document.querySelector('.pirates-work-meter progress').value<1");
  const repairProgress=await browser.evaluate("document.querySelector('.pirates-work-meter progress').value");assert.ok(repairProgress>=.2&&repairProgress<1);
  assert.equal(await browser.evaluate("document.querySelector('.pirates-work-meter').hidden"),false);
  await browser.screenshot(mode+'-p45-hammer');
  await key('c');await wait("window.review.renderer.cameraController.mode==='third'&&!window.review.renderer.cameraController.transition");
  const yaw=await browser.evaluate('window.review.renderer.cameraController.yaw');
  await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:770,y:500});await delay(150);
  assert.notEqual(await browser.evaluate('window.review.renderer.cameraController.yaw'),yaw,'mouse looks without right drag');
  const reticle=await browser.evaluate("(()=>{const c=document.querySelector('.pirates-reticle'),r=c.getBoundingClientRect(),canvas=window.review.renderer.canvas.getBoundingClientRect();return {hidden:c.hidden,x:r.x+r.width/2,y:r.y+r.height/2,cx:canvas.x+canvas.width/2,cy:canvas.y+canvas.height/2};})()");
  assert.equal(reticle.hidden,false);assert.ok(Math.abs(reticle.x-reticle.cx)<1&&Math.abs(reticle.y-reticle.cy)<1);
  await click(mode==='naval'?'.sw-ocean':'.dw-sea');await delay(100);
  const captured=await browser.evaluate('document.pointerLockElement===window.review.renderer.canvas');assert.equal(captured,true,'canvas click captures pointer');
  await browser.screenshot(mode+'-third-hammer');
  await key('Escape');await wait("Boolean(document.querySelector('.naval-view-settings[open]'))");await wait('!document.pointerLockElement');await delay(200);
  assert.equal(await browser.evaluate('window.review.state.crew.some(a=>!a.bot&&a.hammer)'),false,'pause releases held repair');
  await click('.naval-view-settings button');await key('1');await wait('window.review.state.crew.some(a=>!a.bot&&a.itemSlot===1&&!a.hammer)');
  await browser.evaluate("window.review.renderer.setCameraMode('p45')");await delay(400);
  part.hp=part.maxHp;part.destroyed=false;ship.damageRevision++;
  const station=shipObjects(ship).find(o=>o.id===(mode==='naval'?'port-0':ship.harpoons[0].id)),weapon=[...ship.cannons,...ship.harpoons].find(w=>w.id===station.id);
  actor.local={...station.stand};actor.z=station.z;actor.stationId=station.id;Object.assign(weapon,{loaded:false,reloadProgress:.2});world.beginReload(ship,actor);
  await wait("document.querySelector('[data-hud-status]').textContent==='Reloading'");
  const reloadProgress=await browser.evaluate("document.querySelector('.pirates-work-meter progress').value");assert.ok(reloadProgress>.2&&reloadProgress<1);
  await browser.screenshot(mode+'-reload-progress');await wait("document.querySelector('[data-hud-status]').textContent==='Loaded · Ready'");
  const EChecks=await verifyStationUse(world,actor,ship,mode);
  let ultimateCooldown=null;
  if(mode==='naval'){
   world.natureCall.random=()=>0;await wait("!document.querySelector('.pirates-ultimate').disabled");await key('r');
   await wait("document.querySelector('.pirates-ultimate').dataset.state==='cooldown'");
   const ids=world.creatures.filter(c=>c.summon).map(c=>c.id);assert.equal(ids.length,3);await key('r');assert.deepEqual(world.creatures.filter(c=>c.summon).map(c=>c.id),ids);
   world.natureCall.cooldowns.set('player:'+actor.playerId,world.time+180);
   await wait("Number(document.querySelector('.pirates-ultimate').style.getPropertyValue('--cooldown'))<.51");
   ultimateCooldown=await browser.evaluate("(()=>{const b=document.querySelector('.pirates-ultimate');return {fraction:Number(b.style.getPropertyValue('--cooldown')),remaining:Number(b.querySelector('.pirates-ultimate-label').textContent),disabled:b.disabled};})()");
   assert.ok(ultimateCooldown.fraction>.45&&ultimateCooldown.fraction<=.5);assert.ok(ultimateCooldown.remaining>170);assert.equal(ultimateCooldown.disabled,true);
   await browser.screenshot('naval-ultimate-cooldown');
   world.natureCall.clear();world.natureCall.cooldowns.set('player:'+actor.playerId,world.time);
   await wait("document.querySelector('.pirates-ultimate').dataset.state==='ready'");await click('.pirates-ultimate');
   await wait("document.querySelector('.pirates-ultimate').dataset.state==='cooldown'");assert.equal(world.creatures.filter(c=>c.summon).length,3,'ultimate icon click casts the real server ability');
  }else{
   assert.equal(await browser.evaluate("document.querySelector('.pirates-ultimate').disabled"),true);
   assert.equal(await browser.evaluate("document.querySelector('.pirates-ultimate kbd').hidden"),true);
  }
  actor.stationId=null;
  // Empty ranged slots cannot be equipped after a normal hero change.
  await browser.evaluate("window.review.renderer.setCameraMode('p45')");actor.heroId='corsair';actor.hp=actor.maxHp=100;await delay(300);
  assert.equal(await browser.evaluate("document.querySelector('[data-item-slot=\"2\"]').disabled"),true);await key('2');await delay(150);assert.equal(actor.itemSlot,1);
  await browser.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});await delay(300);
  const bounds=await browser.evaluate("(()=>{const r=document.querySelector('.pirates-items').getBoundingClientRect();return {left:r.left,right:r.right,bottom:r.bottom};})()");assert.ok(bounds.left>=0&&bounds.right<=390&&bounds.bottom<=844);
  const fullBounds=await browser.evaluate("(()=>{const r=document.querySelector('.pirates-action-hud').getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,overflow:document.documentElement.scrollWidth>innerWidth};})()");assert.ok(fullBounds.left>=0&&fullBounds.right<=390&&fullBounds.bottom<=844&&!fullBounds.overflow);
  assert.ok(await browser.evaluate("document.querySelector('.pirates-ultimate img').complete&&document.querySelector('.pirates-ultimate img').naturalWidth>0"));
  await browser.screenshot(mode+'-mobile-items');await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  const errors=browser.events.slice(eventStart).filter(e=>e.method==='Runtime.exceptionThrown'||e.method==='Runtime.consoleAPICalled'&&e.params.type==='error');assert.deepEqual(errors,[]);
  report.push({mode,repaired,rig,repairProgress,reloadProgress,ultimateCooldown,...EChecks,centeredMouseLook:true,pointerCaptured:captured,pauseStopsRepair:true,threeSlots:true,emptyRangedUnavailable:true,mobile:fullBounds,errors:[]});console.log(JSON.stringify(report.at(-1)));
 }catch(error){await browser.screenshot(mode+'-failure').catch(()=>{});throw error;}
 finally{await browser.evaluate('window.review?.dispose()').catch(()=>{});await app.close();}
}
 if(!process.argv.includes('--interaction-only')){
 const hub=await createPiratesDev({directory:resolve(output,'guest-saves')});
 try{
  const address=await hub.listen(0),eventStart=browser.events.length;await browser.navigate(`http://127.0.0.1:${address.port}/`);
  await textClick('Open the sea chart');
  await click('#board');await click('[data-slot="1"]');
  await textClick('Open the sea chart →');
  await click('[data-difficulty="story"]');await click('.atlas-launch');await wait("Boolean(document.querySelector('.pirates-hud:not([hidden])'))&&!document.querySelector('.arcade-chart')");
  await browser.evaluate(`Promise.all([import('/pirates/modules/naval/src/hero-models.mjs'),import('/pirates/modules/naval/src/camera.mjs')]).then(([{HeroModelInstance},{CameraController}])=>{
   const pose=HeroModelInstance.prototype.update,look=CameraController.prototype.look;
   HeroModelInstance.prototype.update=function(actor,...args){if(actor.hammer)window.hammerSeen=true;return pose.call(this,actor,...args);};
   CameraController.prototype.look=function(dx,dy){window.mouseLookCalls=(window.mouseLookCalls??0)+1;return look.call(this,dx,dy);};
  })`);
  await key('3');await wait("document.querySelector('[data-item-slot=\"3\"]').getAttribute('aria-pressed')==='true'");
  await wait('window.hammerSeen===true');
  await key('c');await wait("!document.querySelector('.pirates-reticle').hidden");await click('.sw-ocean');await wait('Boolean(document.pointerLockElement)');
  await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:770,y:500});await wait('window.mouseLookCalls>0');
  await browser.screenshot('arcade-hub-third-hammer');await key('Escape');await wait("Boolean(document.querySelector('.naval-view-settings[open]'))&&!document.pointerLockElement");
  await click('.naval-view-settings button');
  const layouts=[];
  for(const [name,width,height]of [['desktop',1440,1000],['portrait',390,844],['landscape',844,390]]){
   await browser.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await delay(250);
   const bounds=await browser.evaluate("(()=>{const r=document.querySelector('.pirates-action-hud').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom,centerTag:document.elementFromPoint(innerWidth/2,innerHeight/2).tagName,overflow:document.documentElement.scrollWidth>innerWidth};})()");
   assert.ok(bounds.x>=0&&bounds.right<=width&&bounds.y>=0&&bounds.bottom<=height&&!bounds.overflow);assert.equal(bounds.centerTag,'CANVAS');layouts.push({name,...bounds});
   await browser.screenshot('arcade-hud-'+name);
   if(name==='desktop'){const capture=await browser.send('Page.captureScreenshot',{format:'png',clip:{x:bounds.x,y:bounds.y,width:bounds.width,height:bounds.height,scale:1}});await writeFile(resolve(output,'action-hud-preview.png'),Buffer.from(capture.data,'base64'));}
  }
  await click('.pirates-menu summary');assert.equal(await browser.evaluate("getComputedStyle(document.querySelector('.pirates-action-hud')).visibility"),'hidden','open voyage menu is not covered by the action HUD');
  const errors=browser.events.slice(eventStart).filter(e=>e.method==='Runtime.exceptionThrown'||e.method==='Runtime.consoleAPICalled'&&e.params.type==='error');assert.deepEqual(errors,[]);
  report.push({mode:'arcade-actual-hub',ordinaryBoarding:true,threeSlots:true,keyboardSelectsHammer:true,actualRigHammer:true,mouseMotionReachesCamera:true,pointerCapture:true,pauseReleasesPointer:true,layouts,menuAboveHud:true,errors:[]});console.log(JSON.stringify(report.at(-1)));
 }catch(error){await browser.screenshot('arcade-hub-failure').catch(()=>{});await writeFile(resolve(output,'hub-failure.json'),JSON.stringify({body:await browser.evaluate('document.body.innerText'),events:browser.events.filter(e=>e.method==='Runtime.exceptionThrown'||e.method==='Runtime.consoleAPICalled'&&e.params.type==='error')},null,2));throw error;}
 finally{await browser.navigate('about:blank');await hub.close();}
 }
 await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));}finally{await browser.close();}
