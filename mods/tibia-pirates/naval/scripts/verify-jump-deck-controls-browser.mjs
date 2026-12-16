import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createShipWarsServer} from '../server.mjs';
import {createFishingServer} from '../../fishing/server.mjs';
import {starterBoat,expandBoat,editBoat,checkBoat} from '../src/campaign-shipyard.mjs';
import {seaHeight} from '../src/weapon-ballistics.mjs';
import {shipObjects} from '../src/simulation.mjs';
import {stairHeight} from '../src/ship-construction.mjs';
import {reviewBrowser} from './review-browser.mjs';

const output=resolve(process.argv[2]??'build/gameplay-bugs-20261113/browser');
await mkdir(output,{recursive:true});
const browser=await reviewBrowser(output),report=[];
const lowerOnly=process.argv.includes('--lower-deck-only');
const landingWalkOnly=process.argv.includes('--landing-walk-only');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const wait=expression=>browser.wait(()=>browser.evaluate(expression));
const tap=async key=>{
 const code=key===' '?'Space':/^[123]$/.test(key)?'Digit'+key:'Key'+key.toUpperCase();
 for(const type of ['keyDown','keyUp'])await browser.send('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode:key.toUpperCase().charCodeAt(0)});
 await pause(250);
};
async function holdUntil(key,expression){
 const event={key,code:'Key'+key.toUpperCase(),windowsVirtualKeyCode:key.toUpperCase().charCodeAt(0)};
 await browser.send('Input.dispatchKeyEvent',{type:'keyDown',...event});
 try{await wait(expression);}finally{await browser.send('Input.dispatchKeyEvent',{type:'keyUp',...event});}
}
let boat=starterBoat();while(boat.length<19)boat=expandBoat(boat,'length').boat;while(boat.width<7)boat=expandBoat(boat,'width').boat;
boat=editBoat(boat,{action:'deck',mode:'two-deck'}).boat;
if(landingWalkOnly)boat.items.find(i=>i.id==='helm').placement.deck=1;
const layout=checkBoat(boat).layout;
try{
 for(const mode of lowerOnly||landingWalkOnly?['naval']:['naval','fishing']){
  const app=mode==='naval'?createShipWarsServer({matchOptions:{bots:false,oceanEffects:{seaState:'wavy',vortex:null},shipLoadouts:{azure:{layout},coral:{layout}}}}):createFishingServer({development:true,experimentalCameras:true});
  const original=app.server.listeners('request')[0];app.server.removeAllListeners('request');
  app.server.on('request',(req,res)=>{
   if(req.url!=='/__jump-decks'){original(req,res);return;}
   res.setHeader('Content-Type','text/html');res.end(`<!doctype html><link rel="icon" href="data:,"><style>html,body,#game{margin:0;width:100%;height:100%;overflow:hidden}</style><div id="game"></div><script type="module">import {${mode==='naval'?'mountShipWars':'mountFishing'} as mount} from '${mode==='naval'?'/src/avatar-client.mjs':'/modules/fishing/src/client.mjs'}';mount({element:document.querySelector('#game'),maxFps:30,presentation:{quality:'low',adaptive:false}}).then(g=>window.review=g);</script>`);
  });
  const entry={mode,checks:[]},start=browser.events.length;
  try{
   const address=await app.listen(0);await browser.navigate(`http://127.0.0.1:${address.port}/__jump-decks`);
   await wait("Boolean(document.querySelector('[data-hero=corsair]:not(:disabled)'))");
   await browser.evaluate("document.querySelector('[data-hero=corsair]').click()");await wait("window.review?.state.phase==='live'");
   const w=mode==='naval'?app.match:[...app.rooms.values()][0].match,a=w.crew.find(a=>!a.bot),home=w.ships.find(s=>s.team===a.team);
   w.bots=false;w.crew=[a];w.creatures=[];if(w.marine)w.marine.creatures=[];
   for(const s of w.ships){s.throttle=0;s.vx=s.vy=s.turnRate=0;s.sails.forEach(sail=>{sail.deployment=sail.maxArea=0;});}
   w.releaseActor(a);a.local={x:0,y:1,z:.85};
   await browser.evaluate('window.review.renderer.canvas.focus()');
   await tap('3');await wait('window.review.state.crew.some(a=>!a.bot&&a.hammerEnabled===true)');assert.equal(a.hammerEnabled,true);
   await tap('1');await wait('window.review.state.crew.some(a=>!a.bot&&a.hammerEnabled===false)');assert.equal(a.hammerEnabled,false);assert.equal(a.hammer,null);
   await wait("document.querySelector('[data-item-slot=\"1\"]').getAttribute('aria-pressed')==='true'");
   await pause(900);assert.ok(a.abilities.innateAt>w.time);
   await tap('3');await wait('window.review.state.crew.some(a=>!a.bot&&a.hammerEnabled===true)');assert.equal(a.hammerEnabled,true);
   await tap('1');await wait('window.review.state.crew.some(a=>!a.bot&&a.hammerEnabled===false)');assert.equal(a.hammerEnabled,false);assert.equal(a.hammer,null);
   await browser.screenshot(mode+'-hammer-stowed');entry.checks.push('real 3 then 1 stows hammer, including cooldown, and selects HUD action 1');
   // Clicks share the same selector path as key presses.
   await browser.evaluate("document.querySelector('[data-item-slot=\"3\"]').click()");await wait('window.review.state.crew.some(a=>!a.bot&&a.hammerEnabled===true)');assert.equal(a.hammerEnabled,true);
   await browser.evaluate("document.querySelector('[data-item-slot=\"1\"]').click()");await wait('window.review.state.crew.some(a=>!a.bot&&a.hammerEnabled===false)');assert.equal(a.hammerEnabled,false);
   entry.checks.push('HUD clicks and keyboard agree');
   if(mode==='naval'){
    for(const camera of ['p45','third']){
     await browser.evaluate(`window.review.renderer.cameraController.select('${camera}',performance.now()/1000)`);
     await pause(1000);
     if(landingWalkOnly){
      const stair=home.layout.construction.stairs[0];w.releaseActor(a);a.supportShipId=a.supportLocal=a.flight=a.worldPosition=null;delete a.z;
      home.heading=0;home.vx=home.vy=0;a.local={x:stair.x-stair.run/2-.25,y:stair.y,z:.85};
      await browser.evaluate('window.review.renderer.cameraController.yaw=0;window.review.renderer.canvas.focus()');await pause(250);
      await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key:' ',code:'Space',windowsVirtualKeyCode:32});await pause(90);
      await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key:' ',code:'Space',windowsVirtualKeyCode:32});
      await wait('window.review.state.crew.some(a=>!a.bot&&a.flight)');
      await wait('window.review.state.crew.some(a=>!a.bot&&!a.flight&&a.jump?.active===false)');
      assert.equal(a.supportShipId,null);assert.equal(a.supportLocal,null);assert.equal(a.worldPosition,null);
      await holdUntil('d','window.review.state.crew.some(a=>!a.bot&&a.local.z>=3.99)');await browser.screenshot(camera+'-post-jump-stairs-up');
      await holdUntil('a','window.review.state.crew.some(a=>!a.bot&&a.local.z<=.86)');await browser.screenshot(camera+'-post-jump-stairs-down');
      await holdUntil('d','window.review.state.crew.some(a=>!a.bot&&a.local.z>=3.99)');await pause(250);
      const station=shipObjects(home).find(o=>o.id==='helm');
      await holdUntil('w','window.review.state.crew.some(a=>!a.bot&&a.local.y>=1)');
      await holdUntil('a',`window.review.state.crew.some(a=>!a.bot&&a.local.x<=(${station.stand.x+.2}))`);
      await holdUntil('s',`window.review.state.crew.some(a=>!a.bot&&a.local.y<=(${station.stand.y+.2}))`);
      await tap('e');
      await wait("window.review.state.crew.some(a=>!a.bot&&a.stationId==='helm')");assert.equal(a.local.z,4);await browser.screenshot(camera+'-post-jump-helm');
      await tap('e');await wait('window.review.state.crew.some(a=>!a.bot&&!a.stationId)');
      const before={...a.local};await holdUntil('d',`window.review.state.crew.some(a=>!a.bot&&Math.hypot(a.local.x-(${before.x}),a.local.y-(${before.y}))>.08)`);
      assert.ok(!a.dead&&!a.water);entry.checks.push(camera+': real jump/land, D climbs, A descends, D climbs again, WASD approaches upper helm, E uses/releases and D walks away; no post-landing simulation mutation');
      w.releaseActor(a);a.local={x:stair.x,y:stair.y,rampId:stair.id};a.local.z=stairHeight(a.local,stair);await pause(250);
      await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key:' ',code:'Space',windowsVirtualKeyCode:32});await pause(90);
      await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key:' ',code:'Space',windowsVirtualKeyCode:32});
      await wait('window.review.state.crew.some(a=>!a.bot&&a.flight)');await wait('window.review.state.crew.some(a=>!a.bot&&!a.flight&&a.local.rampId)');
      assert.equal(a.local.rampId,stair.id);await holdUntil('d','window.review.state.crew.some(a=>!a.bot&&a.local.z>=3.99)');await browser.screenshot(camera+'-mid-stair-jump-resumes-climb');
      entry.checks.push(camera+': jumping halfway up lands on the ramp and resumes climbing');
      w.releaseActor(a);a.local={x:stair.x+.9,y:stair.y,z:.85};await pause(250);
      await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key:' ',code:'Space',windowsVirtualKeyCode:32});
      await wait('window.review.state.crew.some(a=>!a.bot&&a.flight)');assert.equal(a.jump.height,1.2);const id=a.jump.id;
      await wait('window.review.state.crew.some(a=>!a.bot&&!a.flight&&a.jump?.active===false)');await pause(400);
      assert.equal(a.jump.id,id);assert.equal(a.local.z,.85);
      await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key:' ',code:'Space',windowsVirtualKeyCode:32});
      await browser.screenshot(camera+'-instant-jump-opening-landed');
      entry.checks.push(camera+': immediate lower-deck jump, fixed height and no repeated jump while held');
      console.log(mode+' '+camera+': landing, stairs and station controls passed');
      continue;
     }
     if(lowerOnly){
      const stair=home.layout.construction.stairs[0];
      for(const position of [{label:'intact upper floor',x:0,y:1},{label:'stair opening',x:stair.x+.9,y:stair.y}])for(const charge of [90,1300]){
       w.releaseActor(a);a.supportShipId=a.supportLocal=a.flight=null;a.local={x:position.x,y:position.y,z:.85};
       const hp=a.hp;await pause(200);await browser.evaluate('window.review.renderer.canvas.focus()');
       await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key:' ',code:'Space',windowsVirtualKeyCode:32});
       await wait('window.review.renderer.viewState.crew.some(a=>!a.bot&&a.flight)');assert.equal(a.jump.height,1.2);const id=a.jump.id;
       await pause(charge);assert.equal(a.jump.id,id);
       await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key:' ',code:'Space',windowsVirtualKeyCode:32});
       await browser.screenshot(`${camera}-lower-${position.label.replaceAll(' ','-')}-${charge}`);
       await wait('window.review.state.crew.some(a=>!a.bot&&!a.flight&&a.jump?.active===false)');
       assert.ok(!a.dead&&!a.water);assert.equal(a.hp,hp);
       if(a.local.rampId)assert.equal(a.local.z,stairHeight(a.local,stair));else assert.ok([.85,4].includes(a.local.z));
       entry.checks.push(`${camera}: ${charge}ms real Space jump from lower deck at ${position.label}; landed at ${a.local.z}m, full health`);
      }
      continue;
     }
     a.supportShipId=a.supportLocal=null;a.flight={x:home.x,y:home.y+1,z:seaHeight(w,home)+12,vx:0,vy:0,vz:0,baseVx:0,baseVy:0};
     await wait('window.review.renderer.viewState.crew.some(a=>!a.bot&&a.flight?.z>6)');
     const visible=await browser.evaluate(`(async()=>{const {constructionPieceVisible,constructionCrewVisible}=await import('/src/construction-view.mjs');const h=window.review.renderer,a=h.viewState.crew.find(a=>!a.bot),s=h.viewShips.find(s=>s.team===a.team),roof=s.layout.structures.find(p=>p.kind==='deck'&&p.deck===1);return {roof:constructionPieceVisible(roof,s,a),crew:constructionCrewVisible(a,s,a),z:a.flight?.z};})()`);
     assert.ok(visible.z>6,JSON.stringify(visible));assert.ok(visible.roof&&visible.crew);await browser.screenshot(camera+'-above-upper-deck');
     await wait('window.review.state.crew.some(a=>!a.bot&&a.local.z===4&&!a.flight)');
     assert.equal(a.local.z,4);await pause(350);assert.equal(a.supportLocal,null);assert.equal(a.local.z,4);
     await browser.screenshot(camera+'-landed-home-upper');
     const enemy=w.ships.find(s=>s!==home);a.supportShipId=a.supportLocal=null;a.flight={x:enemy.x,y:enemy.y+1,z:seaHeight(w,enemy)+8,vx:0,vy:0,vz:-6,baseVx:0,baseVy:0};
     await wait(`window.review.state.crew.some(a=>!a.bot&&a.supportShipId===${JSON.stringify(enemy.id)}&&!a.flight)`);await pause(350);
     // Crew update precedes hull integration; allow one centimetre of within-tick hull travel.
     assert.ok(Math.abs(a.worldPosition.z-seaHeight(w,enemy)-4)<.01,JSON.stringify({actual:a.worldPosition.z,sea:seaHeight(w,enemy),floor:a.supportLocal,flight:a.flight,water:a.water,time:w.time,environmentTime:w.environment.time}));
     const rendered=await browser.evaluate(`(()=>{const h=window.review.renderer,a=h.viewState.crew.find(a=>!a.bot),s=h.viewShips.find(s=>s.id===a.supportShipId),home=h.viewShips.find(s=>s.team===a.team),p=h.crewPosition(a,home,h.terrainAlpha);return {error:Math.abs(p.z-(s.heave+4)),dead:a.dead,water:a.water};})()`);
     assert.ok(rendered.error<.05,JSON.stringify(rendered));assert.ok(!rendered.dead&&!rendered.water);
     await browser.screenshot(camera+'-boarded-enemy-upper');entry.checks.push(camera+': visible upper deck/crew during flight, retained home upper floor, enemy deck height follows waves');
    }
   }
   entry.errors=browser.events.slice(start).filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);assert.deepEqual(entry.errors,[]);report.push(entry);
  }catch(error){entry.failure=error.stack;report.push(entry);await browser.screenshot(mode+'-failure').catch(()=>{});throw error;}
  finally{await browser.navigate('about:blank');await pause(100);await app.close();}
 }
 console.log(JSON.stringify(report,null,2));
}finally{await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));await browser.close();}
