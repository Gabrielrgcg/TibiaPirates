import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
import {loadMainland} from '../../naval/mainland.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';
import {SnapshotDecoder} from '../../naval/src/snapshot-codec.mjs';
import {SnapshotFragments} from '../../naval/src/lantern/snapshot-fragments.mjs';
import {addExperience,expForLevel} from '../balance.mjs';
import {mintWorldTicket} from '../tickets.mjs';
import {RECIPE} from '../rpg.mjs';
import {HARBOR_LESSONS} from '../rules.mjs';
import {landingSearch,approachPoint} from '../ocean-navigation.mjs';

const output=resolve(process.argv[2]??'build/pirates-mmo-review/ocean');
await mkdir(output,{recursive:true});
const directory=resolve(output,'session-'+Date.now());
const app=await createPiratesDev({directory,mainland:loadMainland({enabled:true}),worldEnabled:true});
const {world,store}=app.world;
const observerStream=new AbortController();
let browser,readObserver;
try{
 const {port}=await app.listen(0),base='http://127.0.0.1:'+port;
 const secret=await readFile(resolve(directory,'world/local-secret'),'utf8');
 async function enter(account,name){
  const c=store.createCharacter(account,{name,sex:'male'});
  store.change(account,c.id,d=>{addExperience(d,expForLevel(120));d.hp=d.maxHp;});
  const ticket=mintWorldTicket({account,scope:'world',characterId:c.id},secret,Math.floor(world.epoch()));
  const response=await fetch(base+'/world/api/enter',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket})});
  const entry=await response.json();assert.ok(entry.token,entry.error);return entry;
 }
 browser=await reviewBrowser(output,{commandTimeoutMs:90000});
 await browser.navigate(base+'/');
 const player=await enter('ocean-captain','Ocean Mariner');
 const sea={x:405.5,y:327.5,z:.15},search=landingSearch(world,{...sea,heading:-Math.PI/2});
 let result;do{result=search.next();}while(!result.done);
 const landing=result.value;
 assert.ok(landing,'expected a walkable bank outside Thais');
 world.place(world.active(player.characterId),landing.inland);
 await browser.evaluate(`window.loading=import('/pirates/modules/world/web/client.mjs').then(m=>m.mountWorld({element:document.body,token:${JSON.stringify(player.token)},characterId:${JSON.stringify(player.characterId)},onExit(){},onGames(){}})).then(h=>window.qa=h).catch(e=>window.loadError=e.message);true`);
 await browser.wait(()=>browser.evaluate("(()=>{if(window.loadError)throw Error(loadError);return !!window.qa})()"));
 console.log('World camera ready');
 const observer=await enter('ocean-observer','Ocean Lookout');
 world.place(world.active(observer.characterId),landing.shore);
 const response=await fetch(base+'/world/api/events',{headers:{Authorization:'Bearer '+observer.token},signal:observerStream.signal});
 assert.equal(response.status,200);
 let observed;
 let observedGrab=false,observedBlood=false;
 const decoder=new SnapshotDecoder(),fragments=new SnapshotFragments((name,data)=>{
  observed=decoder.receive(name,JSON.parse(data))??observed;
  observedGrab||=Boolean(observed?.monsters.some(m=>m.feeding?.actorId===player.characterId));
  observedBlood||=Boolean(observed?.bloodClouds?.length);
 });
 readObserver=(async()=>{
  let buffer='';
  for await(const text of response.body.pipeThrough(new TextDecoderStream())){
   buffer+=text;
   let end;
   while((end=buffer.indexOf('\n\n'))>=0){
    const packet=buffer.slice(0,end);buffer=buffer.slice(end+2);
    const [event,data]=packet.split('\n');if(event.startsWith('event: '))fragments.receive(event.slice(7),data.slice(6));
   }
  }
 })().catch(error=>{if(!observerStream.signal.aborted)throw error;});
 const swimmer=world.active(player.characterId);
 const enterSea=()=>world.enterWater(swimmer,sea,world.waterContact(sea,7));
 enterSea();
 const roll=world.random;world.random=()=>0;
 try{world.ocean.roll();}finally{world.random=roll;}
 const [shark]=world.ocean.sharks;assert.ok(shark);
 await browser.wait(()=>browser.evaluate('qa.state.creatures.some(m=>Math.hypot(m.x-'+sea.x+',m.y-'+sea.y+')<4)'));
 assert.ok(observed?.monsters.some(m=>m.id===shark.id));
 await browser.wait(()=>browser.evaluate('qa.state.bloodClouds.length>0&&qa.state.creatures.some(c=>c.feeding?.phase==="carry")'));
 await browser.screenshot('shark-aligned');
 assert.ok(observedGrab&&observedBlood,'shore observer saw the same jaw hold and blood');
 // Trigger an ordinary weapon strike while the actor is in range.
 world.command(swimmer.id,{action:'target',targetId:shark.id});
 await browser.wait(()=>shark.hp<shark.maxHp&&!swimmer.water?.carrierId);
 world.command(swimmer.id,{action:'target',targetId:null});
 console.log('Counter-hit released the swimmer. Both sessions received floating blood.');
 await browser.evaluate("qa.renderer.setCameraMode('third')");
 await browser.wait(()=>browser.evaluate("!qa.renderer.cameraController.transition&&qa.renderer.cameraController.mode==='third'"));
 const angle=Math.atan2(shark.y-swimmer.water.y,shark.x-swimmer.water.x);
 await browser.evaluate('qa.renderer.cameraController.yaw='+(-angle-Math.PI/2)+';true');
 await browser.wait(()=>browser.evaluate(`qa.renderer.perspective?.sceneReady&&[...qa.renderer.perspective.batches.values()].some(b=>b.depth?.visible&&b.owners.some(o=>o.creature?.id===${JSON.stringify(shark.id)}))`));
 await browser.screenshot('shark-third');
 console.log('Both clients saw the approaching shark');
 world.place(swimmer,landing.inland);
 const ship=world.ocean.launch({...landing.berth,heading:landing.angle});
 const raid=world.ocean.raiders.get(ship.id);raid.nextLanding=0;
 await browser.evaluate("qa.renderer.setCameraMode('aligned')");
 await browser.wait(()=>browser.evaluate('qa.state.ships.some(s=>s.id==='+JSON.stringify(ship.id)+')'));
 assert.ok(observed.ships.some(s=>s.id===ship.id));
 const stepUntil=(check,limit)=>{for(let i=0;i<limit&&!check();i++)world.step(.1);assert.ok(check());};
 stepUntil(()=>raid.crew.slice(1).every(m=>!m.aboard&&!m.crossing),700);
 const ids=raid.crew.map(m=>m.id);
 await browser.wait(()=>ids.every(id=>observed.monsters.some(m=>m.id===id)));
 await browser.wait(()=>browser.evaluate('qa.state.monsters.filter(m=>m.type==="ocean-raider").length===3'));
 console.log('Patrol ashore',raid.crew.map(m=>[m.x,m.y]),'viewer',world.point(swimmer));
 await browser.screenshot('pirates-ashore');
 stepUntil(()=>raid.mode==='sailing'&&raid.crew.every(m=>m.aboard),800);
 await browser.wait(()=>browser.evaluate('qa.state.monsters.filter(m=>m.type==="ocean-raider").length===3'));
 await browser.screenshot('pirates-back-aboard');
 console.log('Both clients saw the same three pirates and the patrol returned');

 // Put both reviewers aboard an ordinary completed starter boat for a live broadside.
 const pos=approachPoint(world,ship,16,3);assert.ok(pos);
 const captain=world.update(swimmer,c=>{
  for(const [type,count] of Object.entries(RECIPE))store.addItem(c,type,count);
  for(const q of ['rapier','honey','chart'])c.quests[q]={complete:true};
  world.rpg.buildBoat(c);c.home='thais';c.boat.position=pos;c.boat.crew=[observer.characterId];
  c.boat.trial=Object.fromEntries(HARBOR_LESSONS.map(([key])=>[key,true]));
 });
 const target=world.restoreBoat(captain),lookout=world.active(observer.characterId);
 world.fleet.attach(swimmer,target,{x:-1,y:0});world.fleet.attach(lookout,target,{x:1,y:0});
 const projectiles=new Set();
 const projectileStep=world.fleet.projectileStep.bind(world.fleet);
 world.fleet.projectileStep=dt=>{for(const p of world.projectiles)if(p.team===ship.id)projectiles.add(p.kind);projectileStep(dt);};
 const before=target.hp;
 await browser.wait(()=>browser.evaluate('qa.state.tethers.some(t=>t.targetId==='+JSON.stringify(target.id)+')'));
 await browser.wait(()=>observed.tethers.some(t=>t.targetId===target.id));
 await browser.wait(()=>target.hp<before);
 assert.deepEqual([...projectiles].sort(),['cannon','harpoon']);
 await browser.evaluate("qa.renderer.setCameraMode('third')");
 await browser.evaluate('qa.renderer.cameraController.distance=12;qa.renderer.cameraController.yaw='+Math.atan2(target.y-ship.y,target.x-ship.x)+';true');
 await browser.screenshot('raider-broadside');
 console.log('Both sessions received the harpoon tether. Cannon hit for '+(before-target.hp)+' hull HP.');
}finally{
 observerStream.abort();await readObserver;await browser?.close();await app.close();
}
