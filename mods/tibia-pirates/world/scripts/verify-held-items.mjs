import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
import {loadMainland} from '../../naval/mainland.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';
import {mintWorldTicket} from '../tickets.mjs';

const output=resolve(process.argv[2]??'build/held-item-review'),directory=resolve(output,'saves-'+Date.now());
await mkdir(output,{recursive:true});
const app=await createPiratesDev({directory,mainland:loadMainland({enabled:true}),worldEnabled:true});
const report={},world=app.world.world,store=app.world.store;
let browser;
try{
 const {port}=await app.listen(0),base='http://127.0.0.1:'+port;
 const account='held-review',character=store.createCharacter(account,{name:'Harbor Mariner',sex:'male'}),id=character.id;
 const point={x:215.5,y:369.5,z:1.205};
 store.change(account,id,c=>{
  c.position={...point,z:world.land.support(point).z};
  const bag=c.items.find(i=>i.slot==='backpack');
  c.items=c.items.filter(i=>!['left','right'].includes(i.slot));
  for(const [type,slot] of [[2384,'right'],[2516,'left'],[2050],[2392],[2162],[2380],[2190],[2456],[2544],[2545],[2391],[2377],[2381],[2455],[2389],[2666]]){
   c.items.push({uid:'review-'+type,type,count:type===2544?12:1,parent:slot?'inventory':bag.uid,slot});
  }
 });
 const secret=await readFile(resolve(directory,'world/local-secret'),'utf8');
 const ticket=mintWorldTicket({account,scope:'world',characterId:id},secret,Math.floor(Date.now()/1000));
 const entry=await(await fetch(base+'/world/api/enter',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket})})).json();assert(entry.token);
 browser=await reviewBrowser(output,{profileDirectory:resolve(output,'chromium'),commandTimeoutMs:90000});
 await browser.send('Emulation.setDeviceMetricsOverride',{width:1400,height:900,deviceScaleFactor:1,mobile:false});
 await browser.navigate(base+'/');await browser.wait(()=>browser.evaluate("Boolean(document.querySelector('.world-login'))"));
 await browser.evaluate(`window.loading=import('/pirates/modules/world/web/client.mjs').then(m=>m.mountWorld({element:document.body,token:${JSON.stringify(entry.token)},characterId:${JSON.stringify(id)},onExit(){},onGames(){}})).then(h=>window.qa=h).catch(e=>window.loadError=e.message);true`);
 await browser.wait(()=>browser.evaluate("(()=>{if(window.loadError)throw Error(loadError);return !!window.qa})()"));
 await browser.evaluate("qa.renderer.setCameraMode('third')");
 await browser.evaluate(`window.gear=()=>qa.renderer.outfitPainter.entries.get(qa.renderer.selected);
 window.actor=()=>qa.state.crew.find(a=>a.id===qa.renderer.selected);
 const r=qa.renderer;r.skyMode='day';r.cameraController.distance=2.5;r.cameraController.pitches.third=.24;r.cameraController.yaw=2.4;r.canvas.focus();true`);
 const check=async(left,right,back)=>{
  await browser.wait(()=>browser.evaluate(`(()=>{const e=gear();return !!e&&e.left?.id===${left}&&e.right?.id===${right}&&e.back?.id===${back}&&(!e.back||['Spine','Hips'].includes(e.back.mesh.parent?.name))&&[e.left,e.right].every(s=>!s||s.mesh.parent?.name===(s===e.left?'LeftHand':'RightHand'))})()`));
 };
 const capture=async(name)=>{await browser.screenshot(name);console.log(name);};
 const move=(type,slot)=>{
  const c=world.character(id),item=c.items.find(i=>i.uid==='review-'+type),revision=c.inventoryRevision;
  world.command(id,{action:'transfer-item',receipt:'review-'+(++serial),uid:item.uid,count:item.count,
   from:{kind:'inventory',parent:item.parent},to:{kind:'inventory',parent:slot?'inventory':c.items.find(i=>i.slot==='backpack').uid,slot},
   sourceRevision:revision,destinationRevision:revision});
 };
 let serial=0;
 await check(2516,2384);
 await browser.wait(()=>browser.evaluate('qa.renderer.perspectiveActive&&!qa.renderer.cameraController.transition&&!qa.renderer.cameraLoading'));
 const orbit=async(yaw)=>{
  await browser.evaluate(`(()=>{const c=qa.renderer.cameraController;c.yaw=${yaw};c.pitches.third=.18;c.distance=1.85;return true;})()`);
  await browser.wait(()=>browser.evaluate(`Math.abs(qa.renderer.cameraPose.yaw-${yaw})<.01&&Math.abs(qa.renderer.cameraPose.arm-1.85)<.01`));
  await new Promise(ok=>setTimeout(ok,400));
 };
 const facing=await browser.evaluate('gear().instance.root.rotation.y');
 // Camera yaw is the azimuth of its position relative to the actor.
 await orbit(facing+.65);await capture('sword-and-shield');
 move(2392,'right');await check(2516,2392);
 await new Promise(ok=>setTimeout(ok,400));await capture('fire-sword-and-dragon-shield');
 move(2384,'right');await check(2516,2384);
 report.camera=await browser.evaluate('({pose:qa.renderer.cameraPose,heading:gear().instance.root.rotation.y,actor:actor().facing})');
 const key=type=>browser.send('Input.dispatchKeyEvent',{type,key:'w',code:'KeyW',windowsVirtualKeyCode:87});
 await key('keyDown');
 try{await browser.wait(()=>browser.evaluate('actor().moving&&gear().left&&gear().right?true:false'));await capture('walking');}finally{await key('keyUp');}
 await browser.wait(()=>browser.evaluate('!actor().moving'));
 const a=world.active(id),reviewPoint={...world.point(a)};
 // Choose adjacent walkable tiles with line of sight after the walking capture.
 let p,q;
 for(const spawn of world.atlas.data.spawns.filter(s=>s.type==='rat'&&s.floor===7)){
  const tile={x:spawn.x,y:spawn.y,z:world.atlas.floorHeight(7)},ground=world.land.support(tile);
  if(ground?.floor!==7)continue;
  q={...tile,z:ground.z};
  for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
   const neighbor={...q,x:q.x+dx,y:q.y+dy},support=world.land.support(neighbor);
   if(support?.floor!==7)continue;
   neighbor.z=support.z;
   if(!world.land.clearance(q)||!world.land.clearance(neighbor)||world.land.ray({...neighbor,z:neighbor.z+.6},{...q,z:q.z+.6}))continue;
   world.place(a,neighbor);if(!world.protected(a)){p=neighbor;break;}
  }
  if(p)break;
 }
 assert.ok(p,'walkable rat encounter');
 const rat={id:'review-rat',type:'rat',...q,hp:100,maxHp:100,heading:0,lastActive:world.time,spawn:{...q},attacks:{},defenses:{}};
 await browser.evaluate(`const painter=qa.renderer.outfitPainter,update=painter.updatePose;
 painter.updatePose=function(instance,a,clock){update.call(this,instance,a,clock);
  if(a.id===qa.renderer.selected&&a.weaponSwing&&gear()?.heldKey?.startsWith('swing'))window.reviewSwing=a.weaponSwing;};true`);
 world.monsters.set(rat.id,rat);world.command(id,{action:'attack',targetId:rat.id});
 await browser.wait(()=>browser.evaluate('!!window.reviewSwing'));
 await capture('attacking');report.swing=await browser.evaluate('window.reviewSwing');
 world.command(id,{action:'attack',targetId:null});world.removeMonster(rat.id);
 world.place(a,reviewPoint);
 move(2516,'right');await check(2384,2516);await capture('shield-right');
 move(2516);move(2050,'right');await check(2384,2050);
 world.command(id,{action:'use-light',uid:'review-2050',receipt:'review-light'});
 await check(2384,2051);assert.equal(await browser.evaluate('actor().light'),'right');
 move(2050,'ammo');await check(2384,undefined,2051);assert.equal(await browser.evaluate('actor().light'),'back');
 move(2392,'left');await check(2392,undefined,2051);
 report.frames=await browser.evaluate(`(async()=>{const seen={left:new Set(),back:new Set()};const before=['left','back'].map(s=>gear()[s].mesh.position.toArray().join(','));
 for(let i=0;i<100;i++){if(actor().moving)throw Error('Expected idle player');for(const [n,s] of ['left','back'].entries()){
 const slot=gear()[s];if(slot.mesh.position.toArray().join(',')!==before[n])throw Error('Grip moved');seen[s].add(slot.phase);}
 if(seen.left.size===2&&seen.back.size===2)break;await new Promise(ok=>setTimeout(ok,40));}
 return Object.fromEntries(Object.entries(seen).map(([s,v])=>[s,[...v].sort()]));})()`);
 assert.deepEqual(report.frames,{left:[0,1],back:[0,1]});await capture('fire-sword-and-lit-torch');
 world.character(id).items.find(i=>i.uid==='review-2050').burnUntil=world.epoch()-1;
 await check(2392,undefined,2053);
 move(2162,'ammo');await check(2392,undefined,2162);await capture('magic-light-wand');
 move(2380,'left');await check(2380,undefined,2162);move(2190,'left');await check(2190,undefined,2162);await capture('wand-of-vortex');
 move(2190);move(2544,'ammo');move(2456,'right');await check(undefined,2456,2544);
 assert.equal(await browser.evaluate("gear().back.mesh.geometry.name"),'Arrow quiver');
 await orbit(await browser.evaluate('gear().instance.root.rotation.y+Math.PI+.3'));await capture('bow-and-quiver');
 move(2545,'ammo');await check(undefined,2456,2545);
 assert.equal(await browser.evaluate("gear().back.mesh.geometry.name"),'Arrow quiver');
 await orbit(facing+.65);
 move(2666,'ammo');await check(undefined,2456,2666);await capture('back-carried-food');move(2666);
 move(2456);await check(undefined,undefined);
 move(2391,'right');await check(undefined,2391);
 await browser.wait(()=>browser.evaluate('gear().right.twoHanded'));
 assert.equal(await browser.evaluate('gear().right.mesh.children.length'),0,'original single club mesh');
 await browser.evaluate(`window.sampleRig=async callback=>{
  const {updateHeldPose,syncHeldModels}=await import('/pirates/modules/world/web/held-models.mjs');
  const T=await import('/pirates/modules/naval/vendor/three/three.module.min.js');
  const painter=qa.renderer.outfitPainter,live=gear().instance,instance=painter.library.create(live.heroId);
  instance.root.scale.copy(live.root.scale);instance.root.quaternion.copy(live.root.quaternion);
  const entry={instance};
  try{syncHeldModels(entry,actor(),painter.heldModels,4000);return callback(entry,T,updateHeldPose);}
  finally{instance.dispose();}
 };true`);
 report.hammer=await browser.evaluate(`sampleRig(({instance,right},T,updateHeldPose)=>{
  const samples=[],swing={...actor(),weaponSwing:{start:1,side:'right'}};
  for(const clock of [900,1000,1440,1570,1640,1780,1950,2150,2370,2600]){
   updateHeldPose(instance,swing,clock);
   const grip=right.mesh.getWorldPosition(new T.Vector3()),tip=right.mesh.localToWorld(right.tip.clone());
   const hand=instance.mesh.skeleton.getBoneByName('LeftHand').getWorldPosition(new T.Vector3()).sub(grip);
   const axis=tip.clone().sub(grip).normalize();
   samples.push({clock,along:hand.dot(axis),gap:hand.clone().cross(axis).length(),tip:tip.toArray(),trail:!!instance.tipTrail?.visible});
  }
  return samples;
 })`);
 assert.ok(report.hammer.every(s=>s.along>0&&s.gap<.035),'support wrist stays on the handle');
 assert.ok(report.hammer.some(s=>s.trail)&&!report.hammer.at(-1).trail,'tip trace during the swing');
 const hammerFacing=await browser.evaluate('gear().instance.root.rotation.y');
 await orbit(hammerFacing+.54);await capture('two-handed-war-hammer');
 // Sample the actual outfit and equipped assets through the same pose update used by World.
 const measure=async()=>browser.evaluate(`sampleRig((e,T,updateHeldPose)=>{
  const inst=e.instance,s=inst.mesh.skeleton,base=actor(),samples={};
  const sample=(mode,overrides,t)=>{
   const subject={...base,moving:false,running:false,water:null,jump:null,weaponSwing:null,...overrides};
   updateHeldPose(inst,subject,t);
   const wrist=s.getBoneByName('RightHand'),grip=(e.right?.mesh??wrist).getWorldPosition(new T.Vector3());
   const tip=e.right?e.right.mesh.localToWorld(e.right.tip.clone()):wrist.localToWorld(new T.Vector3(0,-.08,0));
   const axis=tip.clone().sub(grip).normalize(),support=s.getBoneByName('LeftHand').getWorldPosition(new T.Vector3()).sub(grip);
   const foot=side=>inst.root.worldToLocal(s.getBoneByName(side+'Foot').getWorldPosition(new T.Vector3())).toArray();
   const gap=e.right?.forwardGrip?e.right.mesh.localToWorld(e.right.forwardGrip.clone()).sub(grip).distanceTo(support):support.clone().cross(axis).length();
   samples[mode]={clip:inst.animator.clip,along:support.dot(axis),gap,tip:inst.root.worldToLocal(tip).toArray(),leadFoot:foot('Left'),rearFoot:foot('Right')};
  };
  sample('idle',{},4000);
  for(const [mode,flags,time] of [['walk',{moving:true},4500],['run',{moving:true,running:true},5500],['jump',{jumping:true,jumpId:4},6500]]){
   sample(mode,flags,time);sample(mode,flags,time+170);
  }
  const duration=e.right?.swingSeconds??1,seen=new Set();
  for(let i=0;i<64&&seen.size<2;i++){
   const start=9+i*2.011,attack={weaponSwing:{side:'right',start}};
   sample('probe',attack,(start+.1)*1000);
   const variant=inst.swingVariant;if(seen.has(variant))continue;seen.add(variant);
   for(let frame=0;frame<=20;frame++)sample('strike'+variant+'_'+frame,attack,(start+duration*frame/20)*1000);
  }
  delete samples.probe;
  return samples;
 })`);
 report.grips={};
 for(const [label,type,style] of [['hammer',2391,'shaft'],['polearm',2381,'shaft'],['sword',2377,'close'],['crossbow',2455,'ranged'],['bow',2456,'ranged'],['spear',2389,'ranged'],['wand',2190,'ranged'],['fist',null,'fist'],['dual',2392,'single']]){
  if(!type){move(2190);await check(undefined,undefined);}
  else if(type!==2391){move(type,'right');await check(undefined,type);}
  if(label==='dual'){move(2384,'left');await check(2384,type);}
  if(type)await browser.wait(()=>browser.evaluate("gear().right.weapon===true"));
  const m=report.grips[label]=await measure();
  for(const [state,clip] of [['walk','Walk'],['run','Run'],['jump','Jump']])assert.equal(m[state].clip,clip,label+' '+state);
  if(style==='shaft'||style==='close')for(const v of Object.values(m))assert(v.along>0&&v.gap<.04,label+' support wrist drift '+JSON.stringify(v));
  const dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
  assert(dist(m.strike0_6.tip,m.strike1_6.tip)>.02,label+' needs two distinct wind-ups');
  for(const variant of [0,1]){
   const frame=i=>m['strike'+variant+'_'+i].tip;
   const plant=m['strike'+variant+'_10'],rest=m['strike'+variant+'_20'];
   assert(dist(plant.leadFoot,m.idle.leadFoot)>.1,label+' steps into contact');
   assert(dist(plant.rearFoot,m.idle.rearFoot)<.025,label+' rear foot stays planted');
   assert(dist(rest.leadFoot,m.idle.leadFoot)<.003,label+' recovers the starting stance');
   assert(dist(frame(16),m.idle.tip)>.025,label+' follow-through');
   assert(dist(frame(20),m.idle.tip)<.003,label+' recovery');
   if(style==='shaft'||style==='close'||style==='single'){
    assert(frame(10)[2]>m.idle.tip[2]+.2,label+' forward reach');
    assert(Math.abs(frame(6)[0]-frame(14)[0])>.6,label+' lateral sweep');
   }
  }
 }
 assert(report.grips.hammer.idle.along>report.grips.sword.idle.along*1.6,'distinct grip spacing');
 assert(report.grips.polearm.idle.along>report.grips.hammer.idle.along*1.5,'halberd uses two separate shaft grips');
 move(2516,'left');await check(2516,2392);
 // A wet coordinate can lie under a solid bank. Check a full stroke in each direction.
 let wet;
 for(let x=12;x<reviewPoint.x-2&&!wet;x+=3){
  const spot={x,y:reviewPoint.y,z:0},contact=world.waterContact(spot,7);
  if(!contact||world.land.support({...spot,z:contact.level,floor:7},{rise:10,drop:.99}))continue;
  if([[1,0],[-1,0],[0,1],[0,-1]].every(([moveX,moveY])=>{
   world.enterWater(a,spot,contact);
   for(let i=0;i<32&&a.water;i++)world.swimActor(a,{moveX,moveY},.1);
   return a.water?.swimming&&Math.hypot(a.water.x-x,a.water.y-spot.y)>5;
  })){
   wet=spot;world.enterWater(a,spot,contact);world.swimActor(a,{},1/30);
  }
 }
 assert(wet,'deep water with room for a full stroke');
 const stowed="gear()?.left?.mesh.parent?.name==='Spine'&&gear()?.right?.mesh.parent?.name==='Spine'&&actor().water?.swimming";
 await browser.wait(()=>browser.evaluate(stowed));
 await orbit(await browser.evaluate('gear().instance.root.rotation.y+Math.PI-.55'));
 await capture('treading-with-gear');
 await key('keyDown');
 try{
  await browser.wait(()=>browser.evaluate(stowed+"&&actor().moving&&gear().instance.swimCycle?.travel>.75"));
  await capture('swimming-with-gear');
 }finally{await key('keyUp');}
 await browser.wait(()=>browser.evaluate("!actor().moving&&(!actor().water||("+stowed+"&&gear().instance.swimCycle?.travel<.15))"));
 world.place(a,reviewPoint);await check(2516,2392);
 await browser.wait(()=>browser.evaluate(`(()=>{const view=qa.renderer.perspective;
  return !actor().water&&view.sceneReady&&Math.hypot(view.eye.x-${reviewPoint.x},view.eye.z+${reviewPoint.y})<1&&view.coast.world.readyNear(view.eye);})()`));
 await orbit(facing+.65);await capture('gear-after-swimming');
 report.swim={treading:true,swimming:true,backAttachments:2,restored:true};
 report.exceptions=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails.text);
 assert.deepEqual(report.exceptions,[]);report.passed=true;
}catch(error){console.error(error);report.error=error.message;process.exitCode=1;
 if(browser){
  report.exceptions=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails.exception?.description??e.params.exceptionDetails.text).slice(-5);
  report.lastFrame=await browser.evaluate("({error:window.loadError??window.qa?.renderer.outfitPainter.error?.message,mode:window.qa?.renderer.cameraController.mode,held:window.actor?.()?.heldHands,dead:window.actor?.()?.dead,predicted:window.qa?.renderer.predictedPlayer?.heldHands,key:window.gear?.()?.heldKey,water:window.actor?.()?.water,log:document.querySelector('.world-log')?.innerText})").catch(()=>null);console.error(report.exceptions,report.lastFrame);
 }
}finally{await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));await browser?.close();await app.close();}
