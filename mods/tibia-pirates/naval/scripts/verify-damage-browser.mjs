import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createShipWarsServer} from '../server.mjs';
import {defaultLayout} from '../src/ship-classes.mjs';
const moduleName=process.env.PLAYWRIGHT_MODULE;
const {chromium}=await import(moduleName?pathToFileURL(moduleName).href:'playwright');
const base=process.env.SHIP_DAMAGE_BASE??'http://127.0.0.1:8798',output=resolve(process.argv[2]??'build/test-results/damage/browser');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})});
const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
page.on('pageerror',error=>errors.push(error.message));
try{
  await page.goto(base+'/web/damage.html');await page.waitForFunction(()=>document.querySelector('#model').options.length===80,{timeout:30000});
  assert.equal((await page.request.get(base+'/assets/damage/sources/cannon-piercing.aseprite')).status(),200,'editable Aseprite source download');
  await page.waitForTimeout(1500);
  assert.deepEqual(errors,[],'workshop must load without runtime errors');
  await page.locator('#pause').click();await page.locator('#component').selectOption('port-0:cannon');await page.locator('#break').click();
  assert.match(await page.locator('#damage-list').innerText(),/port-0.*BROKEN/);
  await page.locator('#repair').click();await page.locator('#repair').click();
  assert.doesNotMatch(await page.locator('#damage-list').innerText(),/port-0.*BROKEN/);
  await page.screenshot({path:resolve(output,'workshop-desktop.png'),fullPage:true});
  await page.locator('#regions input').first().check();await page.screenshot({path:resolve(output,'fracture-inspector.png'),fullPage:true});
  for(const ship of ['wooden-boat','galleon','custom']){await page.locator('#ship').selectOption(ship);await page.waitForTimeout(300);assert.deepEqual(errors,[],ship);}
  await page.locator('#ship').selectOption('galleon');await page.locator('#component').selectOption('lookout:support');await page.locator('#break').click();
  await page.waitForTimeout(200);await page.screenshot({path:resolve(output,'lookout-fracture.png'),fullPage:true});
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:resolve(output,'workshop-mobile.png'),fullPage:true});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'mobile overflow');
  await page.setViewportSize({width:1440,height:1000});
  await page.evaluate(async()=>{const{getWorkshop}=await import('/web/damage.mjs'),{match}=getWorkshop(),ship=match.ships[0];
    for(const c of ship.components)if(c.role==='cannon')match.damageComponent(ship,c.id,1000,'coral');
    for(const c of ship.components)if(c.role==='hull')match.damageComponent(ship,c.id,10,'coral');});
  await page.waitForTimeout(250);
  const measurements=await page.evaluate(async()=>{
    const {renderer,getWorkshop}=await import('/web/damage.mjs');const {match,player}=getWorkshop();
    const samples=[],baseline=[],effectTimes=[],draw=renderer.damageEffects.draw.bind(renderer.damageEffects);
    renderer.damageEffects.draw=(...args)=>{const start=performance.now();draw(...args);effectTimes.push(performance.now()-start);};
    for(let n=0;n<120;n++){const now=performance.now();renderer.update(match.snapshot(),player.id,now);const start=performance.now();renderer.frame(now,1/60);samples.push(performance.now()-start);
      const active=renderer.damageEffects.draw;renderer.damageEffects.draw=()=>{};const before=performance.now();renderer.frame(now,1/60);baseline.push(performance.now()-before);renderer.damageEffects.draw=active;await new Promise(requestAnimationFrame);}
    renderer.damageEffects.draw=draw;
    for(const values of [samples,baseline,effectTimes])values.sort((a,b)=>a-b);
    return{renderP50:samples[60],renderP95:samples[114],renderP99:samples[118],baselineP95:baseline[114],effectsP95:effectTimes[114],incrementalP95:samples[114]-baseline[114],fragments:renderer.damageEffects.fragments.length,particles:renderer.damageEffects.particles.length,gpu:Boolean(renderer.damageEffects.gpu),instancing:Boolean(renderer.damageEffects.gpu?.instancing)};
  });
  assert.deepEqual(errors,[]);await writeFile(resolve(output,'results.json'),JSON.stringify({errors,measurements},null,2)+'\n');console.log(JSON.stringify({output,measurements}));
  assert.ok(measurements.effectsP95<=3 && measurements.incrementalP95<=3,'incremental debris render budget');
  assert.equal(measurements.fragments,16);assert.equal(measurements.particles,128);
  assert.equal(measurements.gpu,true,'exercise the real GPU fragment path');
  const layout=defaultLayout('caravel');layout.fittings.find(f=>f.id==='starboard-0').model='cannon-piercing';
  const host=createShipWarsServer({matchOptions:{bots:false,oceanEffects:{waves:[],vortex:null},shipLoadouts:{azure:layout}}});
  try{
    const address=await host.listen(0);await page.setViewportSize({width:1440,height:1000});await page.goto(`http://127.0.0.1:${address.port}/`);
    await page.locator('.sw-ocean').waitFor();
    // The first guest boards a fresh watch; establish the isolated scenario after that reset, before player input.
    host.match.ships.forEach((s,n)=>{s.x=100;s.y=100+n*12;s.heading=0;s.vx=0;s.vy=0;s.turnRate=0;s.throttle=0;s.sails.forEach(sail=>sail.deployment=0);});
    host.match.environment.sample=()=>({wind:{x:0,y:0},current:{x:0,y:0},ambientCurrent:{x:0,y:0}});
    await page.waitForFunction(async()=>{const{game}=await import('/web/app.mjs');return game.state.ships[0].x===100;});await page.waitForTimeout(300);
    const station=await page.evaluate(async()=>{const{game}=await import('/web/app.mjs');const p=game.renderer.objectScreenPosition('starboard-0'),r=document.querySelector('.sw-ocean').getBoundingClientRect();return{x:r.x+p.x,y:r.y+p.y};});
    await page.mouse.click(station.x,station.y);await page.waitForFunction(()=>/Piercing ball/.test(document.querySelector('[data-object-label]')?.textContent??''),{timeout:15000});
    for(let shot=0;shot<3;shot++){
      if(shot){await page.keyboard.press('r');await page.waitForFunction(()=>/LOADED · READY TO FIRE/.test(document.querySelector('[data-reload]')?.textContent??''),{timeout:8000});}
      const aim=await page.evaluate(async()=>{const{game}=await import('/web/app.mjs'),enemy=game.state.ships.find(s=>s.team==='coral'),p=game.renderer.project(enemy.x,enemy.y,.7),r=document.querySelector('.sw-ocean').getBoundingClientRect();return{x:r.x+p.x,y:r.y+p.y};});
      await page.mouse.move(aim.x,aim.y);await page.waitForTimeout(80);await page.keyboard.press('Space');await page.waitForTimeout(850);
    }
    await page.screenshot({path:resolve(output,'player-piercing-volley.png'),fullPage:true});
    assert.equal(host.match.ships[1].hp,930,'real UI piercing volleys damage the enemy hull');
    assert.ok(host.match.ships[1].components.some(c=>c.destroyed),'real volleys break a component');
    assert.deepEqual(errors,[]);
  }finally{await host.close();}
  const harbor=process.env.HARBOR_DAMAGE_PREVIEW;
  if(harbor){await page.goto(harbor+'/?ready');await page.locator('[data-action="ready-yes"]').waitFor();
    assert.equal(await page.locator('select[aria-label$="ball type"]').count(),0);await page.screenshot({path:resolve(output,'harbor-ready.png'),fullPage:true});
    await page.goto(harbor+'/?ready&size=5');await page.locator('[data-action="ready-yes"]').waitFor();
    assert.equal(await page.locator('select[aria-label$="ball type"]').count(),0);await page.screenshot({path:resolve(output,'harbor-five-player-loadout.png'),fullPage:true});
    await page.setViewportSize({width:390,height:844});await page.screenshot({path:resolve(output,'harbor-mobile-loadout.png'),fullPage:true});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    const actions=await page.locator('[data-action="ready-yes"],[data-action="ready-no"]').evaluateAll(elements=>elements.map(e=>{const r=e.getBoundingClientRect();return{top:r.top,bottom:r.bottom};}));
    assert.equal(actions.length,2);assert.ok(actions.every(r=>r.top>=0&&r.bottom<=844),'mobile captain actions remain visible');assert.deepEqual(errors,[]);
    await page.setViewportSize({width:1440,height:1000});await page.goto(harbor+'/shipyard');await page.locator('[data-category="Equipment"]').click();
    for(const[id,x]of [['cannon-piercing',0],['cannon-small',1]]){
      assert.match(await page.locator(`[data-model="${id}"]`).innerText(),/2.?500 GOLD/);await page.locator(`[data-model="${id}"]`).click();await page.locator(`[data-buy="${id}"]`).click();
      await page.waitForFunction(id=>!document.querySelector(`[data-buy="${id}"]`),id);await page.locator('[data-coordinate="x"]').fill(String(x));await page.locator('[data-position]').click();
    }
    await page.locator('.yard-save').click();await page.waitForFunction(()=>JSON.parse(localStorage.getItem('ship-wars-shipyard-v2')).layouts.custom.fittings.length===2);
    const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('ship-wars-shipyard-v2')));assert.equal(saved.wallet.gold,145000);
    assert.deepEqual(saved.layouts.custom.fittings.map(f=>f.model),['cannon-piercing','cannon-small']);
    await page.screenshot({path:resolve(output,'shipyard-cannon-purchases.png'),fullPage:true});await page.reload();
    await page.waitForFunction(()=>document.querySelector('.yard-selection')?.textContent.includes('2 fittings'));assert.deepEqual(errors,[]);
  }
  console.log('PASS: workshop, mobile, three real player piercing volleys/reloads, persistent breakage and Harbor ready check without ammunition selection.');
}finally{await browser.close();}
const fallback=await chromium.launch({headless:true,args:['--disable-webgl'],...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})});
try{
  const page=await fallback.newPage({viewport:{width:1280,height:900}}),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base+'/web/damage.html');await page.waitForFunction(()=>document.querySelector('#model').options.length===80);
  await page.locator('#pause').click();await page.locator('#component').selectOption('port-0:cannon');await page.locator('#break').click();await page.waitForTimeout(400);
  const state=await page.evaluate(async()=>{const{renderer}=await import('/web/damage.mjs');return{gpu:!!renderer.damageEffects.gpu,fragments:renderer.damageEffects.fragments.length};});
  assert.equal(state.gpu,false);assert.ok(state.fragments>0);assert.deepEqual(errors,[]);
  await page.screenshot({path:resolve(output,'canvas-fallback.png'),fullPage:true});console.log('PASS: real browser Canvas fallback.');
}finally{await fallback.close();}
