import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createShipWarsServer} from '../server.mjs';
import {objectById,localToWorld} from '../src/naval-core.mjs';
import {breakDeck} from '../src/deck-damage.mjs';
import {createFishingServer} from '../../fishing/server.mjs';
import {FishingExpedition} from '../../fishing/src/simulation.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const output=resolve(process.argv[2]??'build/test-results/naval-gameplay/browser');await mkdir(output,{recursive:true});
const app=createShipWarsServer({matchOptions:{bots:false,oceanEffects:{waves:[],vortex:null}}}),address=await app.listen(0,'127.0.0.1');
const browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{}),args:['--enable-webgl']});
const page=await browser.newPage({viewport:{width:1100,height:800}}),errors=[];page.setDefaultTimeout(60000);
page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
const wait=async predicate=>{const end=Date.now()+8000;while(!predicate()&&Date.now()<end)await new Promise(r=>setTimeout(r,50));assert.ok(predicate());};
let fishing;
try{
 await page.goto(`http://127.0.0.1:${address.port}/`);await page.locator('[data-hero="corsair"]').click();
 await page.waitForFunction(async()=>{const {game}=await import('/web/app.mjs');return game?.renderer.equipment?.assets.has('pirate-heavy-mortar');},{timeout:120000});
 const initial=await page.evaluate(async()=>{const {game}=await import('/web/app.mjs'),{weaponGeometry}=await import('/src/weapon-geometry.mjs'),spec=weaponGeometry('pirate-heavy-mortar'),v={x:Math.cos(spec.restPitch),y:0,z:Math.sin(spec.restPitch)},m=spec.muzzle;return {healthLeft:document.querySelector('.sw-stations').getBoundingClientRect().left,bore:game.renderer.equipment.pick({origin:{x:m.x/32+v.x*.1,y:0,z:m.z/32+v.z*.1},direction:{x:-v.x,y:0,z:-v.z}},{x:0,y:0,z:0},0,spec.restPitch)};});
 assert.ok(initial.healthLeft>=0);assert.ok(initial.bore>.4,'real baked bore is open down to its chamber');
 const w=app.match,a=w.crew.find(a=>!a.bot),s=w.ships[0],enemy=w.ships[1];w.crew=[a];
 w.ships.forEach((s,i)=>{Object.assign(s,{x:200+i*28,y:200,heading:0,vx:0,vy:0,turnRate:0,throttle:0});s.sails.forEach(s=>s.deployment=0);});
 w.environment.sample=()=>({wind:{x:0,y:0},current:{x:0,y:0},ambientCurrent:{x:0,y:0}});
 a.local={...objectById('helm',s).stand};w.interact(a.id,'helm');await page.waitForTimeout(150);
 await page.locator('.sw-ocean').focus();await page.keyboard.down('ArrowUp');await page.waitForTimeout(200);await page.keyboard.up('ArrowUp');
 assert.equal(a.stationId,'helm');assert.ok(s.throttle>0);const before={...a.local};
 await page.keyboard.down('w');await page.waitForTimeout(200);await page.keyboard.up('w');await wait(()=>a.stationId===null);assert.ok(Math.hypot(a.local.x-before.x,a.local.y-before.y)>.05);
 Object.assign(s,{throttle:0,vx:0,vy:0});a.local={x:2,y:.7};
 const rope={id:'review-rope',team:enemy.team,targetId:s.id,weaponId:enemy.harpoons[0].id,anchor:{x:2,y:0,z:.85},length:32,reeling:false};w.tethers.push(rope);await page.waitForTimeout(150);
 await page.keyboard.down('e');await page.waitForTimeout(600);assert.ok(a.extraction?.progress>.2);await page.keyboard.down('w');await page.waitForTimeout(150);await page.keyboard.up('w');await page.keyboard.up('e');assert.equal(a.extraction,null);
 a.local={x:2,y:.7};await page.waitForTimeout(150);await page.keyboard.down('e');await wait(()=>!w.tethers.includes(rope));await page.keyboard.up('e');
 assert.equal(a.extraction,null);
 const mortar=s.mortars[0],o=objectById(mortar.id,s);a.local={...o.stand};w.interact(a.id,mortar.id);await page.waitForTimeout(150);
 const point=await page.evaluate(async()=>{const {game}=await import('/web/app.mjs');const e=game.state.ships[1];return game.renderer.project(e.x,e.y,.85);});
 await page.mouse.move(point.x,point.y);await page.keyboard.press('Space');await wait(()=>w.projectiles.some(p=>p.kind==='mortar'));
 const shot=w.projectiles.find(p=>p.kind==='mortar');assert.ok(shot.vz>10);await page.waitForTimeout(250);
 breakDeck(w,enemy,{...localToWorld(enemy,{x:0,y:0}),z:.85},s.team);assert.ok(enemy.deckHoles.length>0);
 breakDeck(w,s,{...localToWorld(s,{x:2,y:1.5}),z:.85},enemy.team);assert.ok(s.deckHoles.length>0);assert.equal(a.dead,false);
 const advance=w.step.bind(w);w.step=()=>{};for(const e of w.effects)if(e.kind==='splash')e.age=.2;
 for(const mode of ['p45','third','first']){
  await page.evaluate(async mode=>{const {game}=await import('/web/app.mjs');game.renderer.setCameraMode(mode);if(mode!=='p45'){game.renderer.cameraController.yaw=Math.PI;game.renderer.cameraController.pitches[mode]=mode==='first'?.4:.8;}},mode);await page.waitForTimeout(850);
  const result=await page.evaluate(async()=>{const {game}=await import('/web/app.mjs');return {mode:game.renderer.cameraController.mode,failed:game.renderer.cameraFailed,rigid:game.renderer.perspective?.rigidObjects?.length,stats:game.renderer.perspective?.stats(),creatures:game.renderer.viewCreatures.length,holes:game.state.ships[1].deckHoles.length};});
  assert.equal(result.mode,mode);assert.ok(!result.failed);assert.equal(result.creatures,12);assert.ok(result.holes>0);if(mode!=='p45')assert.ok(result.rigid>=2);
  await page.screenshot({path:resolve(output,mode+'.png')});await writeFile(resolve(output,mode+'.json'),JSON.stringify(result,null,2));
 }
 w.step=advance;
 let fishWorld;fishing=createFishingServer({dataPath:':memory:',development:true,experimentalCameras:true,expeditionFactory:options=>(fishWorld=new FishingExpedition({...options,bots:false,oceanEffects:{waves:[],vortex:null}}))});
 const fishAddress=await fishing.listen(0,'127.0.0.1');await page.goto(`http://127.0.0.1:${fishAddress.port}/`);await page.locator('[data-hero="corsair"]').click();await page.locator('.dw').waitFor();
 if(fishWorld.phase==='harbor'){await page.locator('[data-action="ready"]').click();await page.locator('[data-action="start"]').click();}await page.locator('.dw[data-phase="live"]').waitFor();
 const fa=fishWorld.crew.find(a=>!a.bot),fs=fishWorld.ships[0];fishWorld.crew=[fa];fs.sails.forEach(s=>s.deployment=0);fa.local={...objectById('helm',fs).stand};fishWorld.interact(fa.playerId,'helm');
 await page.locator('.dw-sea').focus();await page.waitForTimeout(150);await page.keyboard.down('ArrowUp');await page.waitForTimeout(180);await page.keyboard.up('ArrowUp');assert.equal(fa.stationId,'helm');assert.ok(fs.throttle>0);
 await page.keyboard.down('d');await page.waitForTimeout(150);await page.keyboard.up('d');await wait(()=>fa.stationId===null);
 const fm=fs.mortars[0];fa.local={...objectById(fm.id,fs).stand};fishWorld.interact(fa.playerId,fm.id);await page.waitForTimeout(180);await page.keyboard.press('Space');await wait(()=>fishWorld.projectiles.some(p=>p.kind==='mortar'));
 for(const mode of ['p45','third','first']){await page.click(`[data-camera="${mode}"]`);await page.waitForTimeout(800);assert.ok(await page.locator('[data-health-compact]').isVisible());if(mode!=='p45')assert.ok(Number(await page.locator('.dw-perspective').evaluate(e=>e.style.opacity))>.9);await page.screenshot({path:resolve(output,'fishing-'+mode+'.png')});}
 assert.deepEqual(errors,[]);const verification={passed:true,checks:['real UI helm arrows','WASD releases and walks','E hold interruption','five-second extraction','real mortar fire','P45/third/first textured meshes and breached decks','fishing UI helm/movement/mortar and all cameras'],output};await writeFile(resolve(output,'verification.json'),JSON.stringify(verification,null,2));console.log(JSON.stringify(verification));
}catch(error){await page.screenshot({path:resolve(output,'failure.png')}).catch(()=>{});await writeFile(resolve(output,'failure.json'),JSON.stringify({error:error.stack,errors},null,2));throw error;}
finally{await browser.close();await app.close();await fishing?.close();}
