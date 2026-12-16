import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
import {loadMainland} from '../../naval/mainland.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';
import {mintWorldTicket} from '../tickets.mjs';

const output=resolve(process.argv[2]??'build/classic-combat');
await mkdir(output,{recursive:true});
const directory=await mkdtemp(resolve(output,'world-'));
const app=await createPiratesDev({directory,mainland:loadMainland({enabled:true}),worldEnabled:true});
let browser;
try{
 const {port}=await app.listen(0),base='http://127.0.0.1:'+port;
 const {world,store}=app.world,account='combat-review';
 const c=store.createCharacter(account,{name:'Sword Explorer',sex:'male'});
 store.change(account,c.id,d=>{
  for(const [type,slot] of [[2376,'left'],[2512,'right']]){
   const [item]=store.addItem(d,type);store.moveItem(d,item.uid,'inventory',slot);
  }
 });
 const secret=await readFile(resolve(directory,'world/local-secret'),'utf8');
 const ticket=mintWorldTicket({account,scope:'world',characterId:c.id},secret,Math.floor(Date.now()/1000));
 const enter=await fetch(base+'/world/api/enter',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket})});
 const {token}=await enter.json();assert(token);
 browser=await reviewBrowser(output,{args:['--disable-component-update','--disable-gpu-shader-disk-cache','--disk-cache-size=1048576']});
 const evaluate=expression=>browser.evaluate(expression);
 const wait=async(expression,timeout=120000)=>{
  const end=Date.now()+timeout;
  while(Date.now()<end){if(await evaluate(expression))return;const error=await evaluate('window.mountError');if(error)throw Error(error);await new Promise(r=>setTimeout(r,200));}
  throw Error('Timed out waiting for '+expression);
 };
 await browser.send('Network.enable');await browser.navigate(base);await wait('Boolean(document.querySelector(".world-login"))');
 console.log('Loading P45 3D');
 await evaluate("import('/pirates/modules/world/web/client.mjs').then(m=>m.mountWorld({element:document.body,token:"+JSON.stringify(token)+",characterId:"+JSON.stringify(c.id)+",onExit(){},onGames(){}})).then(h=>window.qa=h).catch(e=>window.mountError=e.stack);true");
 await wait('Boolean(window.qa?.controls)&&!document.querySelector(".world-loading")');
 await evaluate('document.fonts.ready.then(()=>true)');
 assert(await evaluate('document.fonts.check(\'11px "Camp UI"\')&&[...document.fonts].some(f=>f.family.includes("Camp UI")&&f.status==="loaded")'));
 const sword=await evaluate(`(()=>{const b=document.querySelector('.rpg-slot[data-slot="left"] .rpg-item');b.scrollIntoView({block:'nearest'});const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
 for(const [type,buttons] of [['mousePressed',1],['mouseReleased',0]])await browser.send('Input.dispatchMouseEvent',{type,...sword,button:'left',buttons,modifiers:8,clickCount:1});
 await wait('document.querySelector(".world-server-log").textContent.includes("Atk:14, Def:12 +1")',15000);
 for(const mode of ['defensive','balanced','offensive']){
  await evaluate('document.querySelector(\'[data-stance="'+mode+'"]\').click();true');
  await wait('qa.state.self.fightMode==='+JSON.stringify(mode),12000);
  assert.equal(world.character(c.id).fightMode,mode);
 }
 console.log('Finding a native troll spawn and adjacent walkable square');
 const actor=world.active(c.id);
 let encounter;
 for(const spawn of world.atlas.data.spawns.filter(s=>s.type==='troll'&&s.floor===7)){
  const tile={x:spawn.x,y:spawn.y,z:world.atlas.floorHeight(spawn.floor)},support=world.land.support(tile);
  if(!support||support.floor!==spawn.floor||!world.land.clearance({...tile,z:support.z}))continue;
  for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
   const p={...tile,x:tile.x+dx,y:tile.y+dy},ground=world.land.support(p);
   if(!ground||ground.floor!==spawn.floor||!world.land.clearance({...p,z:ground.z})||world.land.ray({...p,z:ground.z+.6},{...tile,z:support.z+.6}))continue;
   world.place(actor,{...p,z:ground.z});if(!world.protected(actor)){encounter=spawn;break;}
  }
  if(encounter)break;
 }
 assert(encounter,'installed mainland has a walkable troll spawn');
 // Keep the measured encounter one-on-one in this private stack.
 world.spawnIndex.clear();world.spawnIndex.set([Math.floor(encounter.x/32),Math.floor(encounter.y/32),encounter.floor].join(':'),[encounter]);
 for(const id of [...world.monsters.keys()])if(id!==encounter.id)world.removeMonster(id);
 await wait('qa.controls.nearbyTargets().some(t=>t.type==="troll")');
 await evaluate('document.querySelector(\'[aria-label="Show Monsters"]\').click();true');
 await wait('!document.querySelector(".rpg-battle-row")');
 await evaluate('document.querySelector(\'[aria-label="Show Monsters"]\').click();true');
 await wait('Boolean(document.querySelector(".rpg-battle-row [data-health]"))');
 await evaluate('document.querySelector("[data-server-tab]").click();qa.renderer.canvas.focus();true');
 for(const type of ['keyDown','keyUp'])await browser.send('Input.dispatchKeyEvent',{type,code:'Tab',key:'Tab',windowsVirtualKeyCode:9});
 await wait('qa.state.events.some(e=>e.type==="rpg-hit"&&e.attackerId===qa.renderer.selected)',30000);
 await wait('document.querySelector(".world-server-log").textContent.includes("hitpoint")');
 await wait('[...document.querySelectorAll(".rpg-combat-feedback:not([hidden]) .rpg-damage")].some(el=>el.textContent)',20000);
 await browser.screenshot('rookgaard-troll-p45-3d');
 const log=await evaluate('document.querySelector(".world-server-log").innerText');assert.match(log,/troll/i);
 console.log('Preparing the 3D view on the encounter floor');
 actor.attackTarget=null;const opponent=world.monsters.get(encounter.id);assert(opponent);opponent.attacks[0]=world.time+240;
 await evaluate('document.querySelector("[data-view]").click();true');
 await wait('qa.renderer.perspectiveActive&&!qa.renderer.cameraController.transition',180000);
 opponent.attacks[0]=0;await wait('qa.controls.nearbyTargets().some(t=>t.type==="troll")');
 await evaluate('qa.renderer.canvas.focus();true');for(const type of ['keyDown','keyUp'])await browser.send('Input.dispatchKeyEvent',{type,code:'Tab',key:'Tab',windowsVirtualKeyCode:9});
 await wait('[...document.querySelectorAll(".rpg-combat-feedback:not([hidden]) canvas:not([hidden])")].some(c=>c.width===32||c.width===64)',30000);
 await browser.screenshot('rookgaard-troll-third-person');
 const errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails.exception?.description);
 assert.deepEqual(errors,[]);await writeFile(resolve(output,'fight.json'),JSON.stringify({spawn:encounter.id,floor:encounter.floor,sword:2376,shield:2512,log},null,2));
 console.log('Sword, shield, troll, stances, Server Log, P45 3D and third person passed');
}catch(error){
 if(browser){await browser.screenshot('combat-failure').catch(()=>{});console.error(await browser.evaluate('({error:window.mountError,log:document.querySelector(".world-log")?.innerText,server:document.querySelector(".world-server-log")?.innerText,loading:document.querySelector(".world-loading")?.innerText})').catch(()=>null));console.error(browser.events.filter(e=>e.method==='Runtime.exceptionThrown'||e.method==='Network.responseReceived'&&e.params.response.status>=400).slice(-6).map(e=>e.params.exceptionDetails?.exception?.description??e.params.response?.url));}
 throw error;
}finally{await browser?.close();await app.close();}
