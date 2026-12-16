import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createShipWarsServer} from '../server.mjs';
import {createBountyCampaignServer} from '../bounties-server.mjs';
import {createFishingServer} from '../../fishing/server.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const output=resolve(process.argv[2]??'build/test-results/voyage-hud');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})}),report=[];
const wait=async fn=>{const at=Date.now();while(Date.now()-at<30000){if(await fn())return;await new Promise(r=>setTimeout(r,50));}throw Error('Aftermath timed out');};
try{for(const mode of ['arcade','naval','fishing']){
 const store=mode==='arcade'?new BountyStore():null,app=mode==='arcade'?createBountyCampaignServer({enabled:true,store}):mode==='naval'?createShipWarsServer():createFishingServer({development:true,experimentalCameras:true});
 const address=await app.listen(0),page=await browser.newPage({viewport:{width:1100,height:800}}),errors=[];page.setDefaultTimeout(45000);
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 try{
  await page.route('**/__lobby.css',async route=>{
   const css=await readFile(new URL('../../../../lobby/src/screens/pirates/pirates.css',import.meta.url),'utf8');
   const theme=mode==='fishing'?'/modules/naval/web/pirates-theme.css':'/web/pirates-theme.css';
   await route.fulfill({contentType:'text/css',body:css.replace('../../../../mods/tibia-pirates/naval/web/pirates-theme.css',theme)});
  });
  const module=mode==='arcade'?'/src/arcade-client.mjs':mode==='naval'?'/src/avatar-client.mjs':'/modules/fishing/src/client.mjs',mount=mode==='arcade'?'mountBountyCampaign':mode==='naval'?'mountShipWars':'mountFishing';
  await page.route('**/__hud',route=>route.fulfill({contentType:'text/html',body:`<!doctype html><link rel="stylesheet" href="/__lobby.css"><style>html,body,#game{margin:0;width:100%;height:100%;overflow:hidden}</style><div id="game"></div><script type="module">import {${mount}} from '${module}';window.boarding=Promise.resolve(${mount}({element:document.querySelector('#game')})).then(g=>window.review=g);</script>`}));
  await page.goto(`http://127.0.0.1:${address.port}/__hud`);
  if(mode==='arcade'){
   await page.locator('#board').click();await page.locator('[data-slot="1"]').click();
   await page.getByRole('button',{name:'Open the sea chart →',exact:true}).click();
   await page.locator('.atlas-launch').click();await page.waitForFunction(()=>!document.querySelector('.arcade-chart'));
  }else {await page.locator('[data-hero="corsair"]').waitFor();await page.screenshot({path:resolve(output,mode+'-hero-window.jpg'),type:'jpeg',quality:85});await page.locator('[data-hero="corsair"]').click();}
  await page.locator('.pirates-hud').waitFor({state:'visible'});
  let world=mode==='fishing'?[...app.rooms.values()][0].match:app.match;
  if(mode==='arcade'){world.campaignPhase='combat';world.sailingProgress=.55;}
  const checks=[];
  for(const [name,width,height] of [['desktop',1100,800],['mobile',390,844]]){
   await page.setViewportSize({width,height});await page.waitForTimeout(600);
   assert.equal(await page.locator('.pirates-hud').evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
   assert.deepEqual(await page.locator('.pirates-hud').evaluate(el=>[...el.querySelectorAll('*')].filter(node=>getComputedStyle(node).position==='fixed').map(node=>node.className)),[],'no inherited full-screen lobby overlay');
   assert.equal(await page.locator('.sw-flow').count(),2);
   for(const selector of ['.sw-flow-wind','.sw-flow-current','.pirates-hull progress','.pirates-vitals time','.pirates-route-ship','.pirates-menu']){const b=await page.locator(selector).boundingBox();assert.ok(b&&b.x>=0&&b.x+b.width<=width+1&&b.y>=0,mode+' '+name+' '+selector);}
   assert.equal(await page.locator('.bc-hud').count(),0);assert.equal(await page.locator('.pirates-hud progress').count(),1);
   await page.screenshot({path:resolve(output,mode+'-'+name+'.jpg'),type:'jpeg',quality:85});checks.push(name+' transparent shared HUD and compact bounds');
  }
  await page.setViewportSize({width:1100,height:800});await page.locator('.pirates-menu summary').click();await page.screenshot({path:resolve(output,mode+'-menu-window.jpg'),type:'jpeg',quality:85});
  await page.getByRole('button',{name:'Graphics & camera',exact:true}).click();await page.locator('.naval-view-settings[open]').waitFor();
  await page.screenshot({path:resolve(output,mode+'-settings-window.jpg'),type:'jpeg',quality:85});await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.querySelector('dialog[open]'));
  await page.locator('.pirates-menu summary').click();await page.getByRole('button',{name:'Sailing guide',exact:true}).click();await page.locator('dialog[open]').waitFor();await page.screenshot({path:resolve(output,mode+'-guide-window.jpg'),type:'jpeg',quality:85});await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.querySelector('dialog[open]'));checks.push('themed menu, graphics and guide open and Escape closes without opening a second modal');
  if(mode==='naval'){
   world.krakenPlayers.step=()=>{};const actor=world.crew.find(a=>!a.bot),ship=world.ships.find(s=>s.team===actor.team),arm={id:'review-grip',tip:{x:ship.x,y:ship.y,z:8}};
   world.krakenPlayers.carry(actor,arm);await page.waitForFunction(()=>window.review.renderer.cameraController.ragdoll);
   world.krakenPlayers.launch(actor,arm,{mode:'ship',velocity:{x:1,y:0,z:0}});actor.krakenMotion.collisions=2;actor.krakenMotion.bounces=2;
   await page.keyboard.press('c');await page.keyboard.press('m');assert.equal(await page.evaluate(()=>window.review.renderer.cameraController.mode),'third');
   world.krakenPlayers.settle(actor,ship);await page.waitForTimeout(250);assert.equal(await page.evaluate(()=>window.review.renderer.cameraController.mode),'third');
   world.killActor(actor,'review','coral');await page.waitForTimeout(200);assert.equal(await page.evaluate(()=>window.review.renderer.cameraController.mode),'third');
   world.respawnActor(actor);await page.waitForFunction(()=>window.review.renderer.cameraController.mode==='p45');checks.push('kraken carry, impacts, landing and death stay third until actual respawn');
  }
  const ship=world.ships[0];if(mode==='naval'){world.score.coral=2;world.damage(ship,99999,'coral');}else if(mode==='arcade'){world.sinkShip(ship);world.settle();}else world.damageShip(99999);
  assert.equal(world.phase,'aftermath');const started=Date.now();await page.waitForTimeout(1500);
  assert.equal(world.phase,'aftermath');assert.ok(ship.sinking>0);assert.equal(await page.locator('.sw-result:visible,.bc-panel:visible,.dw-results:visible').count(),0);
  await page.screenshot({path:resolve(output,mode+'-sinking.jpg'),type:'jpeg',quality:85});
  await wait(()=>mode==='arcade'?world.campaignPhase==='defeat':world.phase==='finished');assert.ok(Date.now()-started>=9500);assert.equal(ship.sinking,9);await page.screenshot({path:resolve(output,mode+'-results-window.jpg'),type:'jpeg',quality:85});checks.push('ten-second live sinking aftermath before results');
  assert.deepEqual(errors,[]);report.push({mode,checks,errors});console.log(JSON.stringify(report.at(-1)));
 }catch(error){await page.screenshot({path:resolve(output,mode+'-failure.jpg')}).catch(()=>{});console.error(JSON.stringify({mode,errors,body:await page.locator('body').innerText().catch(()=>''),phase:mode==='fishing'?[...app.rooms.values()][0]?.match.phase:app.match.phase}));throw error;}
 finally{await page.close();await app.close();store?.close();}
}await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));}finally{await browser.close();}
