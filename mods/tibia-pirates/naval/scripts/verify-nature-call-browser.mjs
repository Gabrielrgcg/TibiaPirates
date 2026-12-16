import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createShipWarsServer} from '../server.mjs';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {NATURE_CALL} from '../src/nature-call.mjs';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const output=resolve(process.argv[2]??'build/test-results/nature-call');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,args:['--disk-cache-size=1048576','--disable-gpu-shader-disk-cache'],
  ...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})});
const app=createShipWarsServer({matchFactory:() => {
  const match=new ShipWarsMatch({bots:false,seed:42,duration:10000,oceanEffects:{waves:[],vortex:null}});
  match.ships[0].x=350;match.ships[1].x=380;for(const ship of match.ships){ship.y=256;for(const sail of ship.sails)sail.deployment=0;}
  for(const c of match.creatures)c.predator=false;
  return match;
}});
const errors=[],checks=[];
try {
  const address=await app.listen(0),page=await browser.newPage({viewport:{width:1100,height:800}});
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  page.on('response',response=>{if(response.status()>=400)errors.push(response.status()+' '+response.url());});
  await page.route('**/__nature_call_review',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><style>html,body,#game{margin:0;width:100%;height:100%;overflow:hidden}</style><main id="game"></main>'}));
  await page.goto(`http://127.0.0.1:${address.port}/__nature_call_review`);
  await page.evaluate(()=>{window.boarding=import('/src/avatar-client.mjs').then(m=>m.mountShipWars({element:document.querySelector('#game')})).then(g=>window.natureReview=g);});
  await page.locator('.naval-heroes-entry [data-hero="corsair"]').click();
  await page.waitForFunction(()=>Boolean(window.natureReview));
  await page.evaluate(()=>{const r=window.natureReview.renderer;r.focusFleet=true;r.zoom=.6;r.pan.x=15;});
  const button=page.locator('.pirates-ultimate');
  await button.waitFor({state:'visible'});assert.equal(await button.isEnabled(),true);
  for(const [form,roll] of [['sharks',0],['kraken',.7],['leviathan',.95]]) {
    app.match.natureCall.random=()=>roll;
    await page.evaluate(()=>window.natureReview.renderer.canvas.focus());
    if(form==='sharks')await page.keyboard.press('r');else await button.click();
    await page.waitForFunction(form=>window.natureReview.state.creatures.some(c=>c.summon?.form===form),form);
    await page.waitForFunction(()=>document.querySelector('.pirates-ultimate').disabled);
    const summoned=app.match.creatures.filter(c=>c.summon),ids=summoned.map(c=>c.id),hp=app.match.ships[1].hp;
    assert.equal(ids.length,form==='sharks'?3:1);
    assert.ok(summoned.every(c=>c.summon.phase==='rising'));
    await page.keyboard.press('r');assert.deepEqual(app.match.creatures.filter(c=>c.summon).map(c=>c.id),ids);
    await page.waitForFunction(()=>window.natureReview.state.creatures.some(c=>c.summon?.phase==='active'));
    await page.waitForFunction(()=>{
      const r=window.natureReview.renderer;
      return r.viewCreatures.filter(c=>c.summon).every(c=>r.creatureExtents.has(c.speciesId)&&r.painter.models.has(c.serpentine?'sea-leviathan-chain':c.riggedKraken?'sea-kraken-linked:0':c.speciesId+':0')&&r.waterInstances.has('creature:'+c.id));
    });
    await page.screenshot({path:resolve(output,form+'-p45.jpg'),type:'jpeg',quality:75});
    await page.locator('[data-camera="third"]').click();
    await page.waitForFunction(()=>window.natureReview.renderer.perspectiveActive&&!window.natureReview.renderer.cameraController.transition);
    assert.equal(await page.evaluate(()=>Boolean(window.natureReview.renderer.cameraFailed)),false);
    await page.screenshot({path:resolve(output,form+'-third.jpg'),type:'jpeg',quality:75});
    // Jump to the telegraphed strike and retreat instead of waiting through the cooldown.
    if(form==='leviathan') {
      for(let i=0;i<12*30&&app.match.ships[1].hp>=hp;i++)app.match.step(1/30);
    } else {
      const attackAt=Math.max(...summoned.map(c=>c.attackAt??app.match.time));
      app.match.time=Math.max(app.match.time,attackAt);app.match.step(.01);
    }
    assert.ok(app.match.ships[1].hp<hp,form+' dealt authoritative damage');
    app.match.time=summoned[0].summon.expiresAt;app.match.step(.01);
    assert.ok(summoned.every(c=>c.summon.phase==='diving'));
    app.match.time+=NATURE_CALL.dive;app.match.step(.01);
    assert.equal(app.match.creatures.filter(c=>c.summon).length,0);
    await page.waitForFunction(()=>!window.natureReview.state.creatures.some(c=>c.summon));
    app.match.time=app.match.natureCall.readyAt(app.match.crew.find(c=>!c.bot));app.match.step(.01);
    await page.waitForFunction(()=>!document.querySelector('.pirates-ultimate').disabled);
    await page.locator('[data-camera="p45"]').click();
    checks.push({form,creatures:ids.length,keyboardOrButton:true,models:true,cameras:2,damage:true,dive:true,deleted:true,cooldown:true});
  }
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>{const r=window.natureReview.renderer;r.focusFleet=false;r.pan.x=0;r.cameraReady=false;});
  await page.waitForFunction(()=>Math.abs(window.natureReview.renderer.camera.x-window.natureReview.state.ships[0].x)<5);
  await page.screenshot({path:resolve(output,'mobile.jpg'),type:'jpeg',quality:75});
  const bounds=await button.boundingBox();assert.ok(bounds.x>=0&&bounds.x+bounds.width<=390);
  assert.deepEqual(errors,[]);
  await page.evaluate(()=>window.natureReview.dispose());
} finally {
  await writeFile(resolve(output,'verification.json'),JSON.stringify({checks,errors},null,2));
  await browser.close();await app.close();
}
console.log(JSON.stringify({checks,errors}));
