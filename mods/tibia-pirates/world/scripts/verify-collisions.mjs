import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
import {loadMainland} from '../../naval/mainland.mjs';
import {mintWorldTicket} from '../tickets.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';

const output=resolve(process.argv[2]??'build/collision-review/browser'),directory=resolve(output,'saves');
await mkdir(output,{recursive:true});
const app=await createPiratesDev({directory,mainland:loadMainland({enabled:true}),worldEnabled:true});
let browser,deadline;
const report={checks:[]},pause=ms=>new Promise(ok=>setTimeout(ok,ms));
try{
 const {port}=await app.listen(0),base='http://127.0.0.1:'+port,account='collision-review';
 const c=app.world.store.createCharacter(account,{name:'Collision Explorer',sex:'male'});
 const secret=await readFile(resolve(directory,'world/local-secret'),'utf8');
 const ticket=mintWorldTicket({account,scope:'world',characterId:c.id},secret,Math.floor(Date.now()/1000));
 const entry=await(await fetch(base+'/world/api/enter',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket})})).json();assert(entry.token);
 browser=await reviewBrowser(output,{args:['--disable-component-update','--disable-gpu-shader-disk-cache','--disk-cache-size=1048576']});
 deadline=setTimeout(()=>void browser.close(),240000);
 await browser.navigate(base+'/');await browser.wait(()=>browser.evaluate("Boolean(document.querySelector('.world-login'))"));
 await browser.evaluate(`localStorage.setItem('pirates.world.camera','p45');import('/pirates/modules/world/web/client.mjs').then(m=>m.mountWorld({element:document.body,token:${JSON.stringify(entry.token)},characterId:${JSON.stringify(c.id)},onExit(){},onGames(){}})).then(h=>window.qa=h).catch(e=>window.mountError=e.stack);true`);
 const wait=async expression=>{const end=Date.now()+90000;while(Date.now()<end){const error=await browser.evaluate('window.mountError');if(error)throw Error(error);if(await browser.evaluate(expression))return;await pause(200);}throw Error('Timed out: '+expression);};
 await wait('Boolean(window.qa?.controls)&&!document.querySelector(".world-loading")');
 const w=app.world.world,a=w.active(c.id),key=(code,key,type='keyDown')=>browser.send('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode:key===' '?32:key.toUpperCase().charCodeAt(0)});
 w.nextThink=Infinity;for(const id of [...w.monsters.keys()])w.removeMonster(id);
 const origin=w.point(a),npcs=w.content.npcs;
 const clear=p=>{const s=w.land.support(p);return s?.floor===7&&Math.abs(s.z-p.z)<.02&&w.land.clearance(p)&&npcs.every(n=>Math.hypot(n.point.x-p.x,n.point.y-p.y)>.7);};
 let lane,wall;
 for(let x=origin.x-6;x<origin.x+6&&!lane;x+=.5)for(let y=origin.y-6;y<origin.y+6&&!lane;y+=.5){const p={x,y,z:origin.z};if(Array.from({length:13},(_,i)=>({...p,x:p.x+i*.2})).every(clear))lane=p;}
 for(const r of w.land.geometry.query(origin.x-20,origin.y-20,origin.x+20,origin.y+20).solids){
  if(r[6]!==0||r[5]<origin.z+1.3)continue;
  const p={x:r[0]-.2001,y:r[1]+r[3]/2,z:origin.z};
  if(clear(p)&&w.land.clearance({...p,z:p.z+1.2})){wall={point:p,limit:r[0]-.2,id:r[7]};break;}
 }
 assert(lane&&wall,'Private native fixture needs an open lane and a clear wall face');
 for(const mode of ['p45','third']){
  if(mode==='third'){console.log('Preparing private 3D view');await browser.evaluate('document.querySelector("[data-view]").click();true');await wait('qa.renderer.perspectiveActive&&!qa.renderer.cameraLoading&&!qa.renderer.cameraController.transition&&qa.input.active');}
  const move=mode==='p45'?['KeyD','d']:['KeyW','w'];
  const focus=async()=>{await browser.evaluate('document.activeElement?.blur();qa.controls.bodyFacing=0;qa.renderer.canvas.focus();true');await wait('qa.input.active');};
  const settle=async p=>{w.place(a,p);await pause(250);await focus();};
  const hold=async ms=>{await key(...move);await pause(ms);await key(...move,'keyUp');await pause(150);};
  console.log(mode+': player / monster pushing and fixed NPC');
  await settle(lane);
  const peerAccount='peer-'+mode,c=app.world.store.createCharacter(peerAccount,{name:mode==='p45'?'Contact Peer':'Other Peer',sex:'male'});
  app.world.store.change(peerAccount,c.id,d=>{d.position={...lane,x:lane.x+.65};});const peer=w.join(peerAccount,c.id),peerStart=w.point(peer).x;
  await hold(500);assert(w.point(peer).x>peerStart+.1);assert(w.point(peer).x-w.point(a).x>=.4-1e-4);await browser.screenshot(mode+'-player-push');w.leave(peer.id);
  await settle(lane);const def=w.species.has('rat')?'rat':[...w.species.keys()][0],m={id:'collision-monster',type:def,x:lane.x+.65,y:lane.y,z:lane.z,hp:100,maxHp:100,spawn:{floor:7},attacks:{},defenses:{}};w.monsters.set(m.id,m);
  await hold(500);assert(m.x>lane.x+.75);assert(m.x-w.point(a).x>=.4-1e-4);await browser.screenshot(mode+'-monster-push');w.removeMonster(m.id);
  await settle(lane);const npc={id:'collision-npc',name:'Collision anchor',role:'trader',looktype:128,point:{...lane,x:lane.x+.65}};w.content.npcs.push(npc);
  await hold(600);assert(w.point(a).x<=lane.x+.251);assert.equal(npc.point.x,lane.x+.65);await browser.screenshot(mode+'-fixed-npc');w.content.npcs=w.content.npcs.filter(n=>n!==npc);
  console.log(mode+': wall jump and unimpeded landing');await settle(wall.point);const hp=a.hp,started=w.time;
  await key(...move);await key('Space',' ');await browser.wait(()=>Boolean(a.flight));await key('Space',' ','keyUp');
  await browser.wait(()=>Boolean(!a.flight&&a.terrainSupport));assert(w.time-started<2.5,'wall pressure must not suspend descent');assert(w.point(a).x<=wall.limit+.002);assert.equal(a.hp,hp);await key(...move,'keyUp');await browser.screenshot(mode+'-wall-fall-landed');
  report.checks.push({mode,playerPush:true,monsterPush:true,npcFixed:true,wallFallSeconds:w.time-started,wall:wall.id,health:a.hp});
 }
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown');assert.deepEqual(report.errors,[]);report.passed=true;
 console.log('Collision browser checks passed: '+output);
}catch(error){report.error=error.stack;throw error;}
finally{
 clearTimeout(deadline);await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));
 try{await browser?.close();}finally{await app.close();}
 if(browser){const profile=resolve(browser.profile);assert.ok(profile.startsWith(output+sep));await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
}
