import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createShipWarsServer} from '../server.mjs';
import {objectById} from '../src/naval-core.mjs';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const output=resolve(process.argv[2]??'build/test-results/reload/browser');await mkdir(output,{recursive:true});
const app=createShipWarsServer({matchOptions:{bots:false,oceanEffects:{waves:[],vortex:null}}}),address=await app.listen(0,'127.0.0.1');
const browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{}),args:['--enable-webgl']});
const page=await browser.newPage({viewport:{width:1024,height:768}}),errors=[],results=[];page.setDefaultTimeout(60000);
page.on('pageerror',error=>errors.push(error.message));
let withhold=false,withheld=0;
// Acknowledge client sends without delivering them, simulating a control-channel gap.
await page.route('**/api/input',async route=>{if(withhold){withheld++;await route.fulfill({status:200,contentType:'application/json',body:'{}'});}else await route.continue();});
try{
 await page.goto(`http://127.0.0.1:${address.port}/`);await page.locator('[data-hero="corsair"]').click();
 await page.waitForFunction(async()=>Boolean((await import('/web/app.mjs')).game?.renderer.equipment),{timeout:120000});
 const w=app.match,a=w.crew.find(a=>!a.bot),ship=w.ships[0];w.crew=[a];w.creatures=[];w.marine.creatures=[];
 for(const s of w.ships){s.sails.forEach(s=>s.deployment=0);Object.assign(s,{vx:0,vy:0,turnRate:0,throttle:0});}
 w.environment.sample=()=>({wind:{x:0,y:0},current:{x:0,y:0},ambientCurrent:{x:0,y:0}});
 for(const [id,mode]of [['port-0','p45'],['harpoon-port','third'],['mortar','first']]){
  withhold=false;w.releaseActor(a);a.inputTime=w.time;w.input(a.playerId,{});
  const gun=[...ship.cannons,...ship.harpoons,...ship.mortars].find(g=>g.id===id);gun.loaded=false;gun.reloadProgress=0;a.local={...objectById(id,ship).stand};
  await page.waitForFunction(async id=>{const {game}=await import('/web/app.mjs');return game.state.crew.find(c=>c.id===game.session.seatId).nearbyId===id;},id);
  await page.click(`[data-camera="${mode}"]`);await page.locator('.sw-ocean').focus();await page.keyboard.press('e');
  const started=Date.now()+5000;while(!gun.reloading&&Date.now()<started)await new Promise(r=>setTimeout(r,50));assert.equal(gun.reloading,true,'E starts a real reload');
  withhold=true;const position={...a.local},hp=a.hp,start=w.time,deadline=Date.now()+25000;
  while(!gun.loaded&&Date.now()<deadline){await new Promise(r=>setTimeout(r,100));assert.equal(a.stationId,id);assert.equal(gun.reloading||gun.loaded,true,'reload must stay active after packets expire');}
  assert.ok(gun.loaded);assert.deepEqual(a.local,position);assert.equal(a.hp,hp);assert.ok(w.time-a.inputTime>.65);
  await page.waitForFunction(()=>document.querySelector('[data-reload]').textContent.includes('LOADED'));
  await page.screenshot({path:resolve(output,id+'.png')});results.push({weapon:id,mode,loaded:gun.loaded,flightlessReloadSeconds:w.time-start,inputGapSeconds:w.time-a.inputTime,positionUnchanged:true,hpUnchanged:true});
 }
 assert.ok(withheld>0);assert.deepEqual(errors,[]);const verification={passed:true,withheldPackets:withheld,results,errors};
 await writeFile(resolve(output,'verification.json'),JSON.stringify(verification,null,2));console.log(JSON.stringify(verification));
}catch(error){await page.screenshot({path:resolve(output,'failure.png')}).catch(()=>{});await writeFile(resolve(output,'failure.json'),JSON.stringify({error:error.stack,errors},null,2));throw error;}
finally{await browser.close();await app.close();}
