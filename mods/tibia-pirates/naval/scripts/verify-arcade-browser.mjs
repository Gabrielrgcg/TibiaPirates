import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createBountyCampaignServer} from '../bounties-server.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
import {objectById,localToWorld} from '../src/simulation.mjs';
import {sampleOceanEffects} from '../src/ocean-effects.mjs';
import {reviewBrowser} from './review-browser.mjs';

const fixturesOnly=process.argv.includes('--fixtures-only'),battleOnly=process.argv.includes('--battle-only'),folder=resolve('build/arcade-review');await mkdir(folder,{recursive:true});
const store=new BountyStore(),app=createBountyCampaignServer({enabled:true,store,pirateAssets:new URL('../assets/pirates/',import.meta.url)}),address=await app.listen(0),browser=await reviewBrowser(folder);
const click=selector=>browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`),delay=ms=>new Promise(r=>setTimeout(r,ms));
const loaded=()=>browser.evaluate('[...document.images].every(i=>i.complete&&i.naturalWidth>0)');
const key=async value=>{const escape=value.toLowerCase()==='escape';for(const type of ['keyDown','keyUp'])await browser.send('Input.dispatchKeyEvent',{type,key:escape?'Escape':value,code:escape?'Escape':value===' '?'Space':'Key'+value.toUpperCase(),windowsVirtualKeyCode:escape?27:value===' '?32:value.toUpperCase().charCodeAt(0)});};
const wait=async(predicate,seconds=40)=>{const until=Date.now()+seconds*1000;while(Date.now()<until){if(await predicate())return;await delay(200);}throw Error('Arcade review timeout: '+String(predicate));};
const report={fixturesOnly,battleOnly,checks:[]},own=()=>app.match.ships[0],human=()=>app.match.crew.find(a=>!a.bot);
function crossBeacons(){while(app.match.campaignPhase==='approach'){Object.assign(own(),app.match.waypoint);app.match.step(1/30);}}
const playerWeapon='port-0';
async function approachWeapon(){
  await click('.sw-follow');await delay(550);
  const target=objectById(playerWeapon,own()),p=localToWorld(own(),human().local),t=localToWorld(own(),target),z=target.z+sampleOceanEffects(own(),app.match.time,app.match.environment.effectsAt()).height;
  for(const type of ['mousePressed','mouseReleased'])await browser.send('Input.dispatchMouseEvent',{type,x:720+(t.x-p.x)*26-z*13,y:515-(t.y-p.y)*26-z*13,button:'left',clickCount:1});
}
async function intro(index){
  await wait(()=>browser.evaluate("Boolean(document.querySelector('.arcade-cinematic'))"));
  await delay(2200);await browser.screenshot(`intro-${index+1}`);
  if(app.match.campaignPhase==='cinematic')await click('.cinema-top button');
  await wait(()=>browser.evaluate("document.querySelector('.bc-actions button')?.textContent.includes('ENGAGE')"));
  await browser.wait(loaded);await browser.screenshot(`wanted-${index+1}`);await click('.bc-actions button');
  await wait(()=>app.match.campaignPhase==='combat');await wait(()=>browser.evaluate("!document.querySelector('.bc-panel,.arcade-cinematic,.arcade-chart')"));
}
try{
  await browser.navigate(`http://127.0.0.1:${address.port}/`);await wait(()=>browser.evaluate("Boolean(document.querySelector('#board'))"));
  await click('#board');await wait(()=>browser.evaluate("Boolean(document.querySelector('[data-slot=\"1\"]'))"));await click('[data-slot="1"]');
  await wait(()=>browser.evaluate("Boolean(document.querySelector('.cp-main-actions'))"));await click('.cp-main-actions button:last-child');
  await wait(()=>browser.evaluate("document.querySelectorAll('.atlas-node').length===6"));await browser.wait(loaded);
  await browser.evaluate("document.documentElement.addEventListener('keydown',e=>window.__arcadeKey=[e.key,e.code,e.keyCode],{once:true,capture:true})");await key('escape');assert.deepEqual(await browser.evaluate('window.__arcadeKey'),['Escape','Escape',27]);
  await browser.screenshot('01-pirate-chart');await click('[data-act="5"]');assert.equal(await browser.evaluate("document.querySelector('.atlas-launch').disabled"),true);
  await click('[data-act="0"]');await click('[data-difficulty="story"]');
  assert.equal(await browser.evaluate("document.querySelector('.atlas-bounty strong').textContent"),'3,750');await click('.atlas-launch');
  await wait(()=>app.match.campaignPhase==='approach');assert.ok(app.match.weather.progress<.01);assert.equal(app.match.weather.weatherLabel,'Calm');report.checks.push('six map miniatures, connected route, locked act and live bounty selection');
  if(fixturesOnly||battleOnly)crossBeacons();
  else{
    const start=Date.now();let last=-1;
    // A player can prepare their gun during the voyage instead of boarding it under the opening salvo.
    await approachWeapon();
    const aboard=Date.now();while(Date.now()-aboard<25000&&!human().stationId){
      await delay(250);
    }
    assert.equal(human().stationId,playerWeapon,'ordinary object clicks prepare the player weapon during the voyage');
    await wait(()=>{const w=app.match;if(w.routeIndex!==last){last=w.routeIndex;console.log('Voyage beacon',last,'time',w.time.toFixed(1),'weather',w.weather.weatherLabel);}return w.campaignPhase!=='approach';},300);
    assert.equal(app.match.campaignPhase,'cinematic');report.naturalVoyageSeconds=(Date.now()-start)/1000;
  }
  await intro(0);
  if(battleOnly){const a=human();a.local={...objectById('anchor-port',own()).stand};app.match.interact(a.id,'anchor-port');await delay(250);assert.equal(a.stationId,'anchor-port');}
  if(!fixturesOnly){
    let chart=false,lastAttempt=0,lastLog=0;const start=Date.now(),shotIds=new Set(),weaponId=playerWeapon;
    while(Date.now()-start<330000&&app.match.campaignPhase==='combat'){
      const a=human();
      for(const event of app.match.events)if(['cannon','mortar'].includes(event.type)&&event.actor===a.id)shotIds.add(event.id);
      if(a.knockdown||a.krakenGrab||a.krakenMotion||a.water){await delay(500);continue;}
      if(a.stationId&&a.stationId!==weaponId){await key('escape');chart=false;await delay(300);}
      if(!a.dead&&!a.stationId&&Date.now()-lastAttempt>9000){
        lastAttempt=Date.now();chart=false;await approachWeapon();
      }
      if(a.stationId===weaponId){
        if(!chart){await key('m');chart=true;await delay(600);}
        const boss=app.match.ships[1],target=boss,u=Math.min(990/app.match.map.width,570/app.match.map.height)*.95;
        const z=.85+sampleOceanEffects(boss,app.match.time,app.match.environment.effectsAt()).height;
        await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:720+(target.x-app.match.map.width/2)*u-z*u/2,y:475-(target.y-app.match.map.height/2)*u-z*u/2});await click('.sw-fire');
        if(shotIds.size&&app.match.natureCall.readyAt(a)<=app.match.time)await key('r');
      }
      if(Date.now()-lastLog>15000){lastLog=Date.now();console.log('Battle',Math.round(app.match.time),'station',a.stationId,'shots',shotIds.size,'hulls',app.match.ships.map(s=>Math.round(s.hp)),'traverseClamped',own().cannons.find(w=>w.id===weaponId)?.aim?.clamped);}
      await delay(500);
    }
    for(const e of app.match.events)if(['cannon','mortar'].includes(e.type)&&e.actor===human().id)shotIds.add(e.id);
    const playerShots=shotIds.size;
    report.naturalBattle={phase:app.match.campaignPhase,seconds:(Date.now()-start)/1000,hull:own().hp,bossHull:app.match.ships[1].hp,station:human().stationId,playerShots};
    await wait(()=>app.match.campaignPhase==='reward');
    assert.equal(app.match.campaignPhase,'reward','ordinary controls complete the voyage and boss without injected damage');
    assert.ok(playerShots>0,'the player actually fires a weapon to clear the boss');
  }else{for(const a of app.match.crew.filter(a=>a.team==='coral'))app.match.killActor(a,'review','azure');app.match.step(1/30);}
  for(let index=0;index<6;index++){
    await wait(()=>browser.evaluate("Boolean(document.querySelector('.arcade-run-stats'))"));assert.equal(app.match.actIndex,index);
    await browser.wait(loaded);await browser.screenshot(`reward-${index+1}`);report.checks.push(`act ${index+1} wanted, cinematic, victory, medal and ledger`);
    if(index===5)break;
    await click('.bc-actions button');await wait(()=>browser.evaluate("Boolean(document.querySelector('.cp-main-actions'))"));await click('.cp-main-actions button:last-child');await wait(()=>browser.evaluate("Boolean(document.querySelector('.atlas-launch'))"));await click(`[data-act="${index+1}"]`);await click('.atlas-launch');
    await wait(()=>app.match.actIndex===index+1&&app.match.campaignPhase==='approach');
    assert.ok(app.match.weather.progress<.01);crossBeacons();await intro(index+1);
    if(index===4){
      await key('p');await wait(()=>app.match.campaignPhase==='paused');const time=app.match.time;await delay(300);assert.equal(app.match.time,time);await click('[data-resume]');
      await click('.sw-follow');await delay(400);const p=localToWorld(own(),human().local),boss=app.match.ships[1],x=1300-(boss.x-p.x)*26,y=300+(boss.y-p.y)*26;
      await browser.send('Input.dispatchMouseEvent',{type:'mousePressed',x:1300,y:300,button:'right',buttons:2,clickCount:1});await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y,button:'right',buttons:2});await browser.send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'right',clickCount:1});await delay(400);await browser.screenshot('02-final-dreadnought');
    }
    for(const a of app.match.crew.filter(a=>a.team==='coral'))app.match.killActor(a,'review','azure');app.match.step(1/30);
  }
  await click('.bc-actions .bc-secondary');await browser.wait(loaded);assert.equal(await browser.evaluate("document.querySelectorAll('.bc-medals figure:not(.bc-locked)').length"),6);await browser.screenshot('03-six-medals');await click('.bc-close');
  await click('.bc-actions button');await wait(()=>browser.evaluate("Boolean(document.querySelector('.cp-main-actions'))"));await click('.cp-main-actions button:last-child');await browser.wait(loaded);await browser.screenshot('04-complete-chart');
  await browser.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await browser.screenshot('05-mobile-chart');
  assert.equal(await browser.evaluate('document.documentElement.scrollWidth<=innerWidth'),true);report.checks.push('pause freezes time, all six earned medals, completed map and mobile chart');
  report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);assert.deepEqual(report.errors,[]);
  console.log('Arcade review passed:',report.checks.length,'checks;',JSON.stringify(report.naturalBattle??{fixturesOnly:true}));
}finally{await writeFile(resolve(folder,fixturesOnly?'fixtures-report.json':battleOnly?'combat-report.json':'normal-report.json'),JSON.stringify(report,null,2)+'\n');await browser.close();await app.close();store.close();}
