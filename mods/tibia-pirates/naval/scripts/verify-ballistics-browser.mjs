import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
import {createShipWarsServer} from '../server.mjs';
import {objectById} from '../src/naval-core.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const output=resolve(process.argv[2]??'build/test-results/ballistics/browser');await mkdir(output,{recursive:true});
const app=createShipWarsServer({matchOptions:{bots:false,oceanEffects:{waves:[],vortex:null}}}),address=await app.listen(0,'127.0.0.1');
const browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{}),args:['--enable-webgl']});
const page=await browser.newPage({viewport:{width:1024,height:768}}),errors=[];page.setDefaultTimeout(60000);
page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&/shader|WebGL|THREE/.test(m.text()))errors.push(m.text());});
try{
 await page.goto(`http://127.0.0.1:${address.port}/web/ballistics.html`,{timeout:120000});
 await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('m/s'),{timeout:120000});
 await page.click('#fire');await page.waitForTimeout(120);
 const flying=await page.evaluate(async()=>{const {match}= (await import('/web/ballistics.mjs')).getReview();return match.projectiles.map(p=>({z:p.z,vz:p.vz}));});
 assert.ok(flying.some(p=>Number.isFinite(p.z)&&Number.isFinite(p.vz)),'real server launch has 3D velocity');
 await page.locator('#scale').evaluate(input=>input.value='2');await page.click('#splash');await page.waitForTimeout(220);await page.click('#pause');
 for(const mode of ['p45','third','first']){
  await page.click(`[data-camera="${mode}"]`);await page.waitForTimeout(700);
  const state=await page.evaluate(async()=>{const {renderer}= (await import('/web/ballistics.mjs')).getReview();return {mode:renderer.cameraController.mode,perspective:renderer.perspectiveActive,failed:renderer.cameraFailed,splashVertices:renderer.perspective?.splashMeshGeometry.drawRange.count,point:renderer.aimAt(renderer.width/2,renderer.height/2)};});
  assert.equal(state.mode,mode);assert.ok(!state.failed,'renderer must not fall back');if(mode!=='p45')assert.ok(state.perspective);assert.ok(Number.isFinite(state.point?.z));
  if(mode!=='p45')assert.ok(state.splashVertices>0,'shared splash crown has real mesh geometry');
  await page.screenshot({path:resolve(output,`${mode}.png`)});
 }
 await page.goto(`http://127.0.0.1:${address.port}/`);
 await page.locator('[data-hero="corsair"]').click();await page.locator('.sw-ocean').waitFor();
 const actor=app.match.crew.find(a=>!a.bot);
 app.match.crew=[actor];app.match.ships.forEach((s,i)=>{Object.assign(s,{x:130,y:i?75:100,heading:0,vx:0,vy:0,turnRate:0,throttle:0});s.sails.forEach(s=>s.deployment=0);});
 app.match.environment.sample=()=>({wind:{x:0,y:0},current:{x:0,y:0},ambientCurrent:{x:0,y:0}});
 actor.local={...objectById('port-0',app.match.ships[0]).stand};
 await page.waitForFunction(async()=>{const {game}=await import('/web/app.mjs');return game?.state.ships[0].x===130&&game.state.crew.find(a=>a.id===game.renderer.selected)?.nearbyId==='port-0';});
 await page.locator('.sw-ocean').focus();await page.keyboard.press('e');
 const deadline=Date.now()+5000;while(actor.stationId!=='port-0'&&Date.now()<deadline)await new Promise(r=>setTimeout(r,100));
 if(actor.stationId!=='port-0'){await page.screenshot({path:resolve(output,'player-failure.png')});await writeFile(resolve(output,'player-failure.json'),JSON.stringify({actor,errors},null,2));}
 assert.equal(actor.stationId,'port-0','normal E input operates the nearby cannon');
 await page.waitForTimeout(400);
 const target=await page.evaluate(async()=>{
  const {game}=await import('/web/app.mjs'),renderer=game.renderer,canvas=document.querySelector('.sw-ocean'),rect=canvas.getBoundingClientRect(),ship=renderer.viewShips[0];
  for(let y=220;y<rect.height-60;y+=25)for(let x=50;x<rect.width-50;x+=25){
   if(document.elementFromPoint(rect.x+x,rect.y+y)!==canvas)continue;
   const p=renderer.aimAt(x,y);if(!p||Math.abs(p.z)>.001)continue;
   const dx=p.x-(ship.x-2),dy=p.y-(ship.y-2.15),distance=Math.hypot(dx,dy);
   if(distance>4&&distance<25&&Math.abs(Math.atan2(dx,-dy))<.4)return {x:rect.x+x,y:rect.y+y,point:p};
  }return null;
 });
 assert.ok(target,'a reachable water point is visible and unobstructed by HUD');
 await page.mouse.move(target.x,target.y);await page.waitForTimeout(120);await page.keyboard.press('Space');await page.waitForTimeout(150);
 await writeFile(resolve(output,'player-input.json'),JSON.stringify({target,input:actor.input,errors},null,2));await page.screenshot({path:resolve(output,'player-aim.png')});
 assert.ok(Number.isFinite(actor.input.aimZ)&&Math.abs(actor.input.aimZ)<.01,'real browser input sends the selected water height through HTTP sanitization');
 assert.ok(app.match.projectiles.some(p=>Number.isFinite(p.z)&&Number.isFinite(p.vz)),'ordinary player fires a real 3D shot');
 assert.deepEqual(errors,[],'no runtime or shader errors');
 await writeFile(resolve(output,'verification.json'),JSON.stringify({passed:true,modes:['p45','third','first'],normalPlayerInput:true,flying,errors},null,2));
 console.log('3D flight, water splash and all camera modes verified. Screenshots: '+output);
}finally{await browser.close();await app.close();}
