import test from 'node:test';
import assert from 'node:assert/strict';
import {ShipWarsMatch,sanitizeInput} from '../src/simulation.mjs';
import {componentByRole} from '../src/component-damage.mjs';
import {hammerContacts} from '../src/repair-hammer.mjs';
import {interactionHighlight} from '../src/interaction.mjs';
import {heroItems,selectedItemSlot,equipmentPartSlot} from '../src/hero-items.mjs';
import {HeroModelLibrary} from '../src/hero-models.mjs';
import {readFile} from 'node:fs/promises';

function fixture(){
 const world=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}}),ship=world.ships[0],actor=world.join('hammer',{team:ship.team});world.crew=[actor];
 const part=componentByRole(ship,'port-0','cannon');part.hp=0;part.destroyed=true;ship.damageRevision++;
 actor.local={x:part.x,y:part.y+.65};actor.facing=-Math.PI/2;
 return {world,ship,actor,part};
}
function swing(f,seconds,input={}){for(let t=0;t<seconds-1e-8;t+=.05){f.world.input('hammer',{hammer:!f.actor.hammer||f.world.time>=f.actor.hammer.startedAt+.65-1e-8,...input});f.world.crewStep(f.actor,f.ship,.05);f.world.time+=.05;}}
test('clicking the hammer repairs contacted damage with one bounded swing per click',()=>{
 const f=fixture(),supplies=f.ship.supplies;swing(f,1);
 assert.ok(f.actor.hammer);assert.equal(f.actor.stationId,null);assert.ok(Math.abs(f.part.hp-30)<1e-8);
 assert.ok(Math.abs(f.ship.supplies-(supplies-30/9))<1e-8);
 const copy=f.world.snapshot().crew.find(a=>a.id===f.actor.id).hammer;assert.deepEqual(copy,f.actor.hammer);copy.startedAt=999;assert.notEqual(copy.startedAt,f.actor.hammer.startedAt);
 f.world.input('hammer',{itemSlot:1});f.world.crewStep(f.actor,f.ship,.05);assert.equal(f.actor.hammer,null);
});
test('repair volume is forward, local and height bounded, and repairs every contact',()=>{
 const f=fixture(),base={kind:'repair-target',repairKind:'component',z:.85};
 const sites=[{...base,id:'a',x:0,y:.6},{...base,id:'b',x:.2,y:.7},{...base,id:'behind',x:0,y:-.7},{...base,id:'far',x:0,y:3},{...base,id:'upstairs',x:0,y:.6,z:3}].map(s=>({...s,stand:{x:s.x,y:s.y}}));
 f.actor.local={x:0,y:0};f.actor.facing=Math.PI/2;
 assert.deepEqual(hammerContacts(f.actor,f.ship,sites).map(s=>s.id),['a','b']);
 const calls=[];f.world.repairShip=(s,dt,a,target)=>calls.push(target.id);f.ship.repairSites=sites;
 swing(f,.05,{targetId:'far',radius:999});assert.deepEqual(calls,['a','b']);
});
test('hammer can travel with the player, stops on stale input and cannot work while incapacitated',()=>{
 const f=fixture();swing(f,.05,{moveX:.1,lookYaw:-Math.PI});assert.ok(f.actor.hammer);assert.ok(f.part.hp>0);
 f.world.time+=1;f.world.crewStep(f.actor,f.ship,.05);assert.equal(f.actor.hammer,null);
 for(const status of [{dead:true},{knockdown:{}},{water:{}},{krakenGrab:{}},{krakenMotion:{}},{lookout:{} }]){
  const g=fixture();Object.assign(g.actor,status);g.world.input('hammer',{hammer:true});g.world.stepHammer(g.actor,g.ship,{hammer:true},.1);assert.equal(g.part.hp,0);assert.equal(g.actor.hammer,null);
 }
});
test('full objects and empty supplies cost nothing; contact hull sites do not multiply hull repair',()=>{
 const f=fixture();f.part.hp=f.part.maxHp;f.part.destroyed=false;f.ship.damageRevision++;swing(f,.2);assert.equal(f.ship.supplies,100);assert.ok(f.actor.hammer,'tool swings even without damage');
 f.ship.hp-=100;f.ship.repairSites=[0,.1,.2].map((x,i)=>({id:'hull:'+i,kind:'repair-target',repairKind:'hull',x:f.actor.local.x+x,y:f.actor.local.y-.6,z:.85,stand:{...f.actor.local}}));
 const hp=f.ship.hp;swing(f,1);assert.ok(Math.abs(f.ship.hp-hp-8)<1e-8);
 f.ship.supplies=0;const before=f.ship.hp;swing(f,1);assert.equal(f.ship.hp,before);
});
test('hammer input is strict and repair targets have no box highlight',()=>{
 assert.equal(sanitizeInput({hammer:'yes'}).hammer,false);assert.equal(sanitizeInput({hammer:true}).hammer,true);
 assert.deepEqual(interactionHighlight({kind:'repair-target'}),[]);
});
test('three authoritative slots match existing equipment and reject forged or empty selections',()=>{
 assert.deepEqual(heroItems('buccaneer').map(i=>i.id),['pistol',null,'hammer']);
 assert.deepEqual(heroItems('corsair').map(i=>i.id),['sword',null,'hammer']);
 assert.equal(selectedItemSlot(2,'corsair'),1);assert.equal(selectedItemSlot(999,'buccaneer'),1);
 assert.equal(equipmentPartSlot('Elbow joint'),0);assert.equal(equipmentPartSlot('Dark flintlock barrel'),2);
 const f=fixture();f.world.input('hammer',{utility:true});f.world.crewStep(f.actor,f.ship,.05);assert.equal(f.actor.hammerEnabled,true);assert.equal(f.actor.hammer,null,'equipping does not start a swing');
 f.world.input('hammer',{itemSlot:1});f.world.crewStep(f.actor,f.ship,.05);f.world.input('hammer',{utility:true});f.world.crewStep(f.actor,f.ship,.05);assert.equal(f.actor.hammerEnabled,true);assert.equal(f.actor.hammer,null,'reselecting equips without repair');
});
test('hammer poses the actual arm without drift and switching away restores the exact resting rig',async t=>{
 const library=new HeroModelLibrary({fetchImpl:async url=>{const b=await readFile(url);return {ok:true,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)};}});
 t.after(()=>library.dispose());
 for(const id of ['corsair','buccaneer','cutthroat','marauder','quartermaster']){
  await library.prepare(id);const instance=library.create(id);t.after(()=>instance.dispose());
  const actor={heroId:id,itemSlot:3,hammer:true,hammer:{startedAt:0}};
  instance.update(actor,0);const first=instance.hammer.arm.bone.quaternion.clone();
  instance.update(actor,325);assert.ok(first.angleTo(instance.hammer.arm.bone.quaternion)>.5,id+' arm swings');
  const pose=instance.hammer.arm.bone.quaternion.clone();instance.update(actor,325);assert.ok(pose.angleTo(instance.hammer.arm.bone.quaternion)<1e-6,id+' no accumulated rotation');
  assert.equal(instance.hammer.root.visible,true);assert.equal(instance.hammer.root.parent.name,'RightHand');
  instance.update({heroId:id,itemSlot:1},400);assert.equal(instance.hammer.root.visible,false);
  for(const r of instance.rest)assert.ok(r.bone.quaternion.angleTo(r.quaternion)<1e-6,id+' restores '+r.bone.name);
 }
});
for(const fishing of [false,true])test((fishing?'Fishing':'Naval')+' slot 3 uses real repair sites with shared supply accounting',async()=>{
 const {FishingExpedition}=await import('../../fishing/src/simulation.mjs');
 const world=fishing?new FishingExpedition({bots:false}):new ShipWarsMatch({bots:false}),actor=world.join('items',{team:'azure'});if(fishing)world.start();world.crew=[actor];
 const ship=world.ships[0],part=componentByRole(ship,fishing?ship.harpoons[0].id:'port-0',fishing?'harpoon':'cannon');
 part.hp=0;part.destroyed=true;ship.damageRevision++;actor.local={x:part.x,y:part.y+.6};actor.facing=-Math.PI/2+ship.heading;
 world.input('items',{itemSlot:3,hammer:true});world.crewStep(actor,ship,.1);assert.ok(part.hp>0);assert.ok(actor.hammer);
 world.input('items',{itemSlot:1});world.crewStep(actor,ship,.1);assert.equal(actor.hammer,null);
});
