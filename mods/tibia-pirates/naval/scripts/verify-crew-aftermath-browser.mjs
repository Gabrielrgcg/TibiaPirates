import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {reviewBrowser} from './review-browser.mjs';
import {createFishingServer} from '../../fishing/server.mjs';
import {FishingExpedition} from '../../fishing/src/simulation.mjs';
import {setupKrakenReview} from '../../fishing/src/development-kraken.mjs';
import {KrakenEncounters} from '../../fishing/src/kraken-encounter.mjs';
import {speciesById} from '../src/marine-species.mjs';

const folder=resolve(process.argv[2]??'build/crew-aftermath-review');await mkdir(folder,{recursive:true});
let world,advance;
const app=createFishingServer({dataPath:':memory:',development:true,experimentalCameras:true,pirateAssets:new URL('../assets/pirates/',import.meta.url),expeditionFactory:options=>{
 world=new FishingExpedition({...options,bots:false,linkedKraken:true,oceanEffects:{waves:[],vortex:null}});
 world.spawnCreature(speciesById('sea-kraken'));advance=world.step.bind(world);world.step=()=>{};return world;
}});
const address=await app.listen(0),browser=await reviewBrowser(folder),report={stages:[],errors:[]};
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const ready=async()=>{await browser.wait(()=>browser.evaluate('Boolean(document.querySelector("[data-hero=corsair]"))'));await browser.evaluate('document.querySelector("[data-hero=corsair]").click()');await browser.wait(()=>browser.evaluate('(async()=>{const m=await import("/modules/fishing/web/main.mjs");window.game=m.game;return Boolean(game);})()'));};
async function capture(name,mode='p45'){
 await browser.evaluate('document.querySelector("[data-camera='+mode+']").click()');await pause(850);
 const state=await browser.evaluate(`(()=>{const r=game.renderer,e=r.outfitPainter.entries.get(r.selected),p=e?.image,rgba=p?.getContext('2d').getImageData(0,0,p.width,p.height).data;let margin=999,visible=0;
 if(rgba)for(let y=0;y<p.height;y++)for(let x=0;x<p.width;x++)if(rgba[(y*p.width+x)*4+3]){visible++;margin=Math.min(margin,x,y,p.width-1-x,p.height-1-y);}
 return {camera:r.cameraController.mode,ragdoll:e?.instance.ragdoll.active,joints:e?.instance.ragdoll.joints.filter(j=>j.angles.some(a=>Math.abs(a)>.05)).length,margin,visible,blood:game.state.bloodClouds?.length??0,bloodVertices:r.perspective?.bloodGeometry.drawRange.count??0,dead:game.state.crew.find(a=>a.id===r.selected)?.dead,status:document.querySelector('.dw-status [data-station]').textContent};})()`);
 assert.equal(state.camera,mode);if(state.ragdoll){assert.ok(state.visible>0);assert.ok(state.margin>=1,'padded ragdoll raster '+name);}
 await browser.screenshot(name);report.stages.push({name,...state});console.log(name,JSON.stringify(state));return state;
}
try{
 await browser.navigate('http://127.0.0.1:'+address.port);await ready();assert.equal(world.phase,'live');const actor=world.crew.find(a=>!a.bot),ship=world.ships[0],shark=world.creatures.find(c=>c.speciesId==='sea-tiger-shark');
 world.environment.sample=()=>({wind:{x:0,y:0},current:{x:0,y:0},ambientCurrent:{x:0,y:0}});
 setupKrakenReview(world,'grabs');assert.equal(actor.krakenMotion.kind,'carried');
 for(let i=0;i<8;i++){world.time+=1/12;world.stepEncounters(1/12);await pause(90);}
 const held=await capture('kraken-carried');assert.ok(held.ragdoll&&held.joints>0);await capture('kraken-carried-third','third');
 setupKrakenReview(world,'throw-sea');
 for(let i=0;i<90&&actor.krakenMotion?.kind==='carried';i++){world.time+=1/30;world.stepEncounters(1/30);}
 assert.equal(actor.krakenMotion.kind,'thrown');
 for(let i=0;i<4;i++){world.time+=1/30;world.krakenPlayers.step(1/30);await pause(90);}
 await capture('kraken-thrown');await capture('kraken-thrown-third','third');
 world.krakens=new KrakenEncounters();world.krakenPlayers.records.clear();actor.krakenMotion=null;world.respawnActor(actor);world.crew=[actor];world.creatures=[shark];world.time=0;
 Object.assign(ship,{x:280,y:256,heading:0,vx:0,vy:0,throttle:0});for(const s of ship.sails)s.deployment=0;
 world.damageActor(actor,actor.maxHp,'creature');for(let i=0;i<12;i++){advance(1/30);await pause(35);}await capture('fallen-on-deck');
 world.respawnActor(actor);actor.local={x:10,y:0};world.overboard(actor,ship);
 Object.assign(shark,{x:actor.water.x-7,y:actor.water.y,z:-1,heading:0,vx:0,vy:0,vz:0,turnRate:0,feeding:null,state:'roaming',hp:shark.maxHp,stamina:shark.maxStamina});
 world.environment.sample=()=>({wind:{x:0,y:0},current:{x:3,y:.3},ambientCurrent:{x:3,y:.3}});
 for(let i=0;i<160&&!actor.water?.carrierId;i++)advance(1/30);assert.equal(actor.water.carrierId,shark.id);
 for(let i=0;i<7;i++){advance(1/30);await pause(40);}
 const bite=await capture('predator-carry-blood');assert.ok(bite.ragdoll&&bite.joints>0&&bite.blood>0);const third=await capture('predator-carry-blood-third','third');assert.ok(third.bloodVertices>0);
 const cloud=world.bloodClouds[0],oldX=cloud.x;for(let i=0;i<20;i++)advance(1/30);assert.ok(cloud.x-oldX>1.9);assert.ok(cloud.stretch>1);await capture('current-blood-plume');
 for(let i=0;i<60&&!actor.water?.consumed;i++)advance(1/30);assert.equal(actor.water.consumed,true);await capture('consumed-blood');
 const deadline=actor.respawnAt;while(actor.dead&&world.time<deadline+.1)advance(1/30);assert.equal(actor.dead,false);assert.equal(actor.water,null);const living=await capture('respawn-restored');assert.equal(living.ragdoll,false);
 actor.local={x:5.47,y:0};world.step=advance;await browser.evaluate('game.renderer.canvas.focus()');
 await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key:'d',code:'KeyD',windowsVirtualKeyCode:68});
 try{await browser.wait(()=>actor.dead);}finally{await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key:'d',code:'KeyD',windowsVirtualKeyCode:68});world.step=()=>{};}
 assert.equal(actor.deathCause,'overboard');await capture('manual-walk-overboard');report.normalKeyboardFall=true;
 report.rasters=await browser.evaluate(`(async()=>{
  const {HeroModelLibrary}=await import('/modules/naval/src/hero-models.mjs'),{HeroAppearancePainter}=await import('/modules/naval/src/hero-appearance.mjs');
  const groups=[['corsair','buccaneer','cutthroat','marauder','quartermaster'],['captain-veyr','rask','brakka','nix','sile']],results=[];
  for(let g=0;g<2;g++){
   const library=new HeroModelLibrary({enemies:g===1});for(const id of groups[g])await library.prepare(id);const painter=new HeroAppearancePainter(library),size=painter.raster.size;
   try{for(const id of groups[g]){let margin=size,frames=0;for(let d=0;d<8;d++){
    const actor={id,bot:g===1,heroId:g?'corsair':id,enemyType:g?id:null,facing:d*Math.PI/4,ragdoll:{id:id+':'+d,at:0,impulse:{x:35,y:3,z:5}},krakenMotion:{id:'throw',kind:'thrown',vx:35,vy:3,vz:5,angle:0}};
    for(let f=0;f<16;f++){actor.krakenMotion.angle=f*Math.PI/8;const image=painter.image(actor,f*1000/12),p=image.getContext('2d').getImageData(0,0,size,size).data;let visible=0;
     for(let y=0;y<size;y++)for(let x=0;x<size;x++)if(p[(y*size+x)*4+3]){visible++;margin=Math.min(margin,x,y,size-1-x,size-1-y);}if(!visible)throw Error('Empty ragdoll '+id);frames++;
    }painter.release(id);}
    if(margin<1)throw Error('Ragdoll clipping '+id+' margin '+margin);results.push({id,frames,margin});await new Promise(r=>setTimeout(r,0));
   }}finally{painter.dispose();}
  }return results;
 })()`);
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown');assert.equal(report.errors.length,0);report.passed=true;
 await writeFile(resolve(folder,'validation.json'),JSON.stringify(report,null,2)+'\n');
}catch(error){await writeFile(resolve(folder,'failure.json'),JSON.stringify({error:String(error),events:browser.events.filter(e=>e.method==='Runtime.exceptionThrown'),report},null,2));throw error;}
finally{await browser.close();await app.close();}
