import assert from 'node:assert/strict';
import {mkdir,writeFile,rm} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {createShipWarsServer} from '../server.mjs';
import {createFishingServer} from '../../fishing/server.mjs';
import {MarineStore} from '../src/marine-store.mjs';
import {reviewBrowser} from './review-browser.mjs';
import {speciesById} from '../src/marine-species.mjs';

const output=resolve(process.argv[2]??'build/hero-standard/browser');await mkdir(output,{recursive:true});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const browser=await reviewBrowser(output,{profileDirectory:process.env.NAVAL_REVIEW_PROFILE}),report=[];
const wait=expression=>browser.wait(()=>browser.evaluate(expression));
async function click(selector){await wait(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);await browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);}
const key=async(value,type)=>browser.send('Input.dispatchKeyEvent',{type,key:value,code:value===' '?'Space':/^[123]$/.test(value)?'Digit'+value:'Key'+value.toUpperCase(),windowsVirtualKeyCode:value===' '?32:value.toUpperCase().charCodeAt(0)});
const tap=async value=>{await key(value,'keyDown');await sleep(90);await key(value,'keyUp');};
try{for(const variant of (process.argv.includes('--diagnose-jump')||process.argv.includes('--net-click-only'))?['naval']:process.argv.includes('--player-flow-only')?['player-flow']:['naval','fishing','gunner','player-flow']){
 const mode=['gunner','player-flow'].includes(variant)?'naval':variant,heroId=variant==='gunner'?'buccaneer':'corsair';
 const marine=new MarineStore();marine.grant('review','sea-bluefin-tuna');marine.grant('review','sea-great-white-shark');
 const app=mode==='naval'?createShipWarsServer({marineStore:marine,resolveProfileIdentity:()=> 'review',matchOptions:{bots:false,duration:variant==='player-flow'?12:480,oceanEffects:{waves:[],vortex:null}}}):createFishingServer({development:true,experimentalCameras:true,resolveIdentity:()=> 'review'});
 if(mode==='fishing'){app.store.marine.grant('review','sea-bluefin-tuna');app.store.marine.grant('review','sea-great-white-shark');}
 const handler=app.server.listeners('request')[0];app.server.removeAllListeners('request');
 app.server.on('request',(req,res)=>{if(req.url==='/__hero-review'){res.setHeader('Content-Type','text/html');res.end(`<!doctype html><html><link rel="icon" href="data:,"><style>html,body,#game{margin:0;height:100%;width:100%;overflow:hidden}.naval-loadout{display:flex;gap:20px;padding:20px;color:#eadcc0}</style><div id="game"></div><script type="module">import {${mode==='naval'?'mountShipWars':'mountFishing'} as mount} from '${mode==='naval'?'/src/avatar-client.mjs':'/modules/fishing/src/client.mjs'}';mount({element:document.querySelector('#game'),maxFps:30,presentation:{quality:'low',adaptive:true}}).then(g=>window.review=g).catch(e=>{document.body.dataset.failure=e.stack;});</script></html>`);}else handler(req,res);});
 try{
  const address=await app.listen(0),start=browser.events.length;await browser.navigate(`http://127.0.0.1:${address.port}/__hero-review`);
  await wait("Boolean(document.querySelector('[data-hero=corsair]:not(:disabled)'))");
  await browser.evaluate("document.querySelector('[data-utility]').value='net';document.querySelector('[data-marine-card]').value='sea-bluefin-tuna'");
  await browser.screenshot(variant+'-hero-selection');await click('[data-hero='+heroId+']');
  await wait('Boolean(window.review)');await wait("window.review.state.phase==='live'");
  const world=mode==='naval'?app.match:[...app.rooms.values()][0].match,actor=world.crew.find(a=>!a.bot),ship=world.ships.find(s=>s.team===actor.team);
  await wait("document.querySelector('[data-item-slot=\"3\"]')?.textContent.includes('Net')");assert.equal(actor.heroLoadout.itemId,'net');assert.equal(actor.heroLoadout.cardId,'sea-bluefin-tuna');
  if(process.argv.includes('--net-click-only')){
   await browser.evaluate('window.review.renderer.canvas.focus()');await tap('3');await sleep(200);assert.equal(actor.abilities.netCharges,10);
   for(const type of ['mousePressed','mouseReleased'])await browser.send('Input.dispatchMouseEvent',{type,x:720,y:500,button:'right',clickCount:1});await sleep(200);assert.equal(actor.abilities.netCharges,10);
   await browser.send('Input.dispatchMouseEvent',{type:'mousePressed',x:720,y:500,button:'left',clickCount:1});await sleep(500);assert.equal(actor.abilities.netCharges,9);assert.equal(actor.input.fire,false);
   await browser.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:720,y:500,button:'left',clickCount:1});await browser.screenshot('naval-select-net-left-click');
   const errors=browser.events.slice(start).filter(e=>e.method==='Runtime.exceptionThrown');assert.deepEqual(errors,[]);report.push({mode,checks:['ten charges','3 selects without casting','right click does not cast','left click casts once while held','net click does not fire basic weapon'],errors});continue;
  }
  if(variant==='player-flow'){
   // No direct simulation mutation: play through a complete short training watch.
   await browser.evaluate('window.review.renderer.canvas.focus()');await key('w','keyDown');await sleep(200);await key('w','keyUp');await tap(' ');await tap('c');await tap('1');await sleep(850);await tap('2');await tap('3');
   await wait("window.review.state.phase==='finished'");await browser.screenshot('normal-player-watch-results');
   const errors=browser.events.slice(start).filter(e=>e.method==='Runtime.exceptionThrown');assert.deepEqual(errors,[]);report.push({mode,heroId,checks:['ordinary selection','movement and airborne combat','natural timed finish without simulation mutation'],errors});continue;
  }
  // Isolate motion and threats only after the ordinary hero-selection/boarding path.
  world.bots=false;world.crew=world.crew.filter(a=>a===actor);world.environment.sample=()=>({height:0,wind:{x:0,y:0},current:{x:0,y:0}});
  ship.heading=0;ship.vx=ship.vy=ship.throttle=0;ship.sails.forEach(s=>s.deployment=0);actor.local={x:4.5,y:0};world.releaseActor(actor);
  for(const c of world.creatures){c.predator=false;c.nextAttack=10000;}
  await browser.evaluate('window.review.renderer.canvas.focus()');await tap(' ');await wait('Boolean(window.review.state.crew.find(a=>!a.bot).flight)');
  await browser.screenshot(variant+'-p45-jump');await wait('!window.review.state.crew.find(a=>!a.bot).flight');
  await key(' ','keyDown');await wait('Boolean(window.review.state.crew.find(a=>!a.bot).flight)');
  assert.equal(actor.jump.height,1.2);const jumpId=actor.jump.id;await sleep(1350);assert.equal(actor.flight,null);assert.equal(actor.jump.id,jumpId);await key(' ','keyUp');
  await tap('c');await sleep(700);
  // Elevated fixture isolates aerial rendering/skills from the normal 1.2m jump.
  world.heroRuntime.launch(actor,1.2);actor.flight.z+=12;
  await browser.screenshot(variant+'-airborne-perspective');
  await tap('1');if(heroId==='buccaneer'){await sleep(750);await browser.screenshot('gunner-bullet-rain');}else{await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:850,y:350});await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1020,y:430});await sleep(850);}
  assert.ok(actor.abilities.innateAt>world.time,'slash used its authoritative cooldown');
  await tap('2');assert.ok(actor.abilities.cardAt>world.time,'card used its authoritative cooldown');
  await wait('!window.review.state.crew.find(a=>!a.bot).flight');
  await tap('3');await sleep(120);assert.equal(actor.abilities.netCharges,10);for(const type of ['mousePressed','mouseReleased'])await browser.send('Input.dispatchMouseEvent',{type,x:720,y:500,button:'left',clickCount:1});await sleep(120);assert.equal(actor.abilities.netCharges,9);await browser.screenshot(variant+'-three-slot-hud');
  if(mode==='fishing'){
   actor.heroLoadout.cardId='sea-great-white-shark';actor.abilities.cardAt=0;actor.worldPosition={x:ship.x+7,y:ship.y+3,z:0};world.overboard(actor,ship);await sleep(350);assert.equal(actor.sharkForm,true);assert.equal(actor.dead,false);await browser.screenshot('fishing-shark-form');
   world.respawnActor(actor);actor.heroLoadout.itemId='net';const fish=world.spawnCreature(speciesById('sea-ocean-sunfish'));fish.x=ship.x+3;fish.y=ship.y;world.random=()=>0;assert.ok(world.captureWithNet(actor,fish));world.finish('timeout');app.tick();await wait("window.review.state.phase==='finished'");await browser.screenshot('fishing-capture-chest-results');assert.ok(app.store.receipt(world.id,'review').coins>0);
  }
  const errors=browser.events.slice(start).filter(e=>e.method==='Runtime.exceptionThrown');assert.deepEqual(errors,[]);
  report.push({mode,heroId,checks:['selection validates card and utility','tap jump','1.2m press jump; holding does not repeat','P45 and perspective',heroId==='buccaneer'?'airborne bullet rain':'airborne slash','card cast','ten nets; select then click to cast'],errors});
 }catch(error){await browser.screenshot(variant+'-failure');console.error(JSON.stringify(browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails)));console.error(await browser.evaluate('document.body.textContent.slice(-1500)'));throw error;}
 finally{await browser.navigate('about:blank');await sleep(100);await app.close();marine.close();}
}
 await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));console.log((process.argv.includes('--diagnose-jump')?'Jump diagnostics recorded: ':'Hero standard browser checks passed: ')+output);
}finally{await browser.close();const profile=resolve(browser.profile);if(profile.startsWith(output+sep))await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
