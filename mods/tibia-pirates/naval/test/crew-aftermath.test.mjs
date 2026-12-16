import test from 'node:test';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {CrewAftermath,predatorMouth,FEEDING} from '../src/crew-aftermath.mjs';
import {FishingExpedition} from '../../fishing/src/simulation.mjs';
import {bloodPuffs,bitingCreatureModel} from '../src/feeding-visuals.mjs';

function fixture(){
 const w=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}}),a=w.join('p',{team:'azure'}),ship=w.ships[0];
 w.environment.sample=()=>({wind:{x:0,y:0},current:{x:3,y:0}});
 const c=w.creatures.find(c=>c.speciesId==='sea-tiger-shark');w.creatures=[c];w.marine.creatures=[c];
 c.x=ship.x+12;c.y=ship.y;c.z=-.3;c.heading=0;c.vx=2;c.vy=0;
 a.local={x:12,y:0};w.overboard(a,ship);
 return {w,a,c,ship};
}
test('death begins a ragdoll and respawn clears all body state without changing its delay',()=>{
 const {w,a}=fixture();assert.equal(a.dead,true);assert.ok(a.ragdoll.id);assert.equal(a.respawnAt,6);
 const snap=w.snapshot();snap.crew.find(c=>c.id===a.id).ragdoll.impulse.x=999;assert.notEqual(a.ragdoll.impulse.x,999);
 w.respawnActor(a);assert.equal(a.ragdoll,null);assert.equal(a.water,null);
});
test('predators rush only nearby dead bodies, bite at the mouth and carry the body with their heading',()=>{
 const {w,a,c}=fixture();const start={x:a.water.x,y:a.water.y};c.x-=12;
 const pursuit=w.aftermath.course(c);assert.equal(pursuit.rush,true);assert.equal(c.feeding.phase,'rush');assert.equal(a.water.carrierId,undefined);
 const offset=predatorMouth({...c,x:0,y:0,z:0},w);c.x=start.x-offset.x;c.y=start.y;c.z=-offset.z;
 w.aftermath.course(c);assert.equal(c.feeding.phase,'carry');assert.equal(a.water.carrierId,c.id);assert.equal(w.bloodClouds.length,1);
 c.heading=Math.PI/2;c.x+=2;w.aftermath.carry(c,.1);const mouth=predatorMouth(c,w);
 assert.ok(Math.hypot(a.water.x-mouth.x,a.water.y-mouth.y,a.water.z-mouth.z)<1e-8);
 const cloud=w.bloodClouds[0],x=cloud.x;w.aftermath.step(.5);assert.ok(cloud.x>x+1.4);assert.ok(cloud.stretch>1);
 for(let i=0;i<40;i++)w.aftermath.carry(c,.1);
 assert.equal(a.water.consumed,true);assert.equal(c.feeding,null);assert.ok(w.bloodClouds.length<=FEEDING.maxClouds);
});
test('feeding claims cannot duplicate bodies and release on predator death, respawn or capture',()=>{
 const {w,a,c}=fixture();const offset=predatorMouth({...c,x:0,y:0,z:0},w);c.x=a.water.x-offset.x;c.y=a.water.y;c.z=-offset.z;
 w.aftermath.course(c);assert.equal(a.water.carrierId,c.id);
 const other={...c,id:'other',feeding:null};w.creatures.push(other);assert.equal(w.aftermath.course(other),null);
 c.hp=0;w.aftermath.step(.1);assert.equal(a.water.carrierId,undefined);assert.equal(c.feeding,null);
 c.hp=100;w.aftermath.course(c);w.respawnActor(a);w.aftermath.step(.1);assert.equal(c.feeding,null);
 w.overboard(a,w.ships[0]);c.state='hooked';assert.equal(w.aftermath.course(c),null);
 const passive={...c,id:'passive',state:'roaming',speciesId:'sea-whale-shark'};assert.equal(w.aftermath.course(passive),null);
});
test('blood is bounded, advects in local current, fades, and snapshots do not share its state',()=>{
 const {w,a}=fixture();assert.ok(w.aftermath instanceof CrewAftermath);
 for(let i=0;i<60;i++)w.aftermath.blood({...a.water,x:a.water.x+i*4},i);
 assert.equal(w.bloodClouds.length,FEEDING.maxClouds);const snap=w.snapshot();snap.bloodClouds[0].x=999;assert.notEqual(w.bloodClouds[0].x,999);
 w.aftermath.step(20);assert.equal(w.bloodClouds.length,0);
});
test('normal battle and fishing physics steer, surface, bite and release through respawn without client authority',()=>{
 for(const w of [new ShipWarsMatch({bots:false}),new FishingExpedition({bots:false})]){
  const a=w.join('p',{team:'azure'}),ship=w.ships[0];if(w.start)w.start();
  const c=w.creatures.find(c=>c.speciesId==='sea-tiger-shark');w.creatures=[c];if(w.marine)w.marine.creatures=[c];
  ship.vx=ship.vy=ship.throttle=0;a.local={x:14,y:0};w.overboard(a,ship);
  c.x=a.water.x-7;c.y=a.water.y;c.heading=0;c.z=-1;c.vx=c.vy=c.vz=0;
  w.input('p',{ragdoll:{id:'forged'},water:{carrierId:c.id},dead:false});assert.notEqual(a.ragdoll.id,'forged');
  for(let i=0;i<150;i++)w.step(1/30);
  assert.ok(w.events.some(e=>e.type==='predator-body-bite'),w.constructor.name+' actual bite');assert.ok(w.bloodClouds.length>0);
  for(let i=0;i<40;i++)w.step(1/30);assert.equal(a.dead,false);assert.equal(a.water,null);assert.equal(c.feeding,null);
 }
});
test('blood geometry fades without mutating server state and a bite adds actual jaw geometry',async()=>{
 const p={x:1,y:2,age:0,life:12,radius:1,stretch:2,heading:.3,seed:.1},original=structuredClone(p),puffs=bloodPuffs(p);
 assert.equal(puffs.length,7);assert.ok(puffs.every(v=>v.alpha>0&&v.rx>v.ry));assert.deepEqual(p,original);
 assert.ok(bloodPuffs({...p,age:12}).every(v=>v.alpha===0));
 const models=JSON.parse(await readFile(new URL('../../fishing/assets/creatures.json',import.meta.url))),model=models['sea-tiger-shark'];
 const before=JSON.stringify(model),bite=bitingCreatureModel(model);assert.equal(JSON.stringify(model),before);assert.ok(bite.scene.parts.some(p=>p.name==='Feeding lower jaw'&&p.ry>0));
});
