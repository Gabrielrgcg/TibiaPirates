import {test} from 'node:test';
import assert from 'node:assert/strict';
import {starterBoat,editBoat,checkBoat} from '../src/campaign-shipyard.mjs';
import {ShipWarsMatch,shipObjects} from '../src/simulation.mjs';
import {componentByRole,pieceDamageId} from '../src/component-damage.mjs';
import {LocalWalker} from '../src/client-motion.mjs';
import {shipBarriers,clearOfShipBarriers} from '../src/ship-barriers.mjs';
import {SnapshotEncoder,SnapshotDecoder} from '../src/snapshot-codec.mjs';
import {deckContains} from '../src/deck-geometry.mjs';
import {walkable} from '../src/navigation.mjs';

function fixture(mode='two-deck',length=19,width=7){
 const boat=editBoat({...starterBoat(),length,width},{action:'deck',mode}).boat,checked=checkBoat(boat);assert.ok(checked.ready,checked.reason??checked.error);
 const world=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null},shipLoadouts:{azure:{layout:checked.layout}}}),ship=world.ships[0],actor=world.join('barrier-player',{team:'azure',heroId:'adventurer'});
 Object.assign(ship,{x:100,y:100,heading:0});return {world,ship,actor};
}
test('intact hull walls stop walking before the player can enter the sea',()=>{
 const {world,ship,actor}=fixture();actor.local={x:0,y:-3,z:.85};world.moveActor(actor,ship,0,-1,.5,true);
 assert.equal(actor.water,null);assert.equal(actor.dead,false);assert.ok(actor.local.y>-3.5);
});
test('an intact upper handrail stops running without dropping onto another floor',()=>{
 const {world,ship,actor}=fixture();actor.local={x:0,y:3,z:4};world.moveActor(actor,ship,0,1,.5,true);
 assert.equal(actor.water,null);assert.equal(actor.local.z,4);assert.ok(actor.local.y<3.5);
});
test('destroying and restoring a wall opens and closes its player collider',()=>{
 const {world,ship,actor}=fixture(),wall=ship.layout.structures.find(p=>p.kind==='construction-hull-wall'&&p.y<0&&p.x>0),component=componentByRole(ship,pieceDamageId(wall),'hull');
 component.hp=0;component.destroyed=true;ship.damageRevision++;actor.local={x:wall.x,y:-3,z:.85};world.moveActor(actor,ship,0,-1,.5,true);assert.ok(actor.water);
 world.respawnActor(actor);component.hp=component.maxHp;component.destroyed=false;ship.damageRevision++;actor.local={x:wall.x,y:-3,z:.85};world.moveActor(actor,ship,0,-1,.5,true);assert.equal(actor.water,null);
});
test('ragdoll knockback collides with intact rails at high speed and removes inward velocity',()=>{
 const {world,ship,actor}=fixture();actor.local={x:0,y:3,z:4};actor.knockback={x:0,y:30};actor.lift=.2;world.stepKnockback(actor,ship,.25);
 assert.ok(actor.ragdoll&&actor.knockdown);assert.equal(actor.water,null);assert.equal(actor.local.z,4);assert.ok(actor.local.y<3.5);assert.ok(Math.abs(actor.knockback.y)<.01);
});
test('a broken handrail permits explosion knockback into the sea',()=>{
 const {world,ship,actor}=fixture(),rail=ship.layout.structures.find(p=>p.kind==='construction-deck-rail'&&p.y>0&&Math.abs(p.x)<1),component=componentByRole(ship,pieceDamageId(rail),'hull');
 component.hp=0;component.destroyed=true;ship.damageRevision++;actor.local={x:rail.x,y:3,z:4};actor.knockback={x:0,y:30};actor.lift=.2;world.stepKnockback(actor,ship,1/30);assert.ok(actor.water);
});
test('explosion lift can clear a rail while a floor breach still permits falling',()=>{
 const {world,ship,actor}=fixture();actor.local={x:0,y:3,z:4};actor.knockback={x:0,y:30};actor.lift=2;world.stepKnockback(actor,ship,1/30);assert.ok(actor.water);
 world.respawnActor(actor);actor.local={x:0,y:1,z:.85};ship.deckHoles=[{x:0,y:1,z:.85,progress:0}];ship.deckRevision++;world.stepKnockback(actor,ship,1/30);assert.ok(actor.water);
});
test('local prediction uses the same intact wall contacts as authoritative walking',()=>{
 const {world,ship,actor}=fixture();actor.local={x:.5,y:-3,z:.85};const walker=new LocalWalker();Object.assign(walker,{ship,phase:'live',objects:shipObjects(ship),actor:structuredClone(actor)});
 const input={moveX:0,moveY:-1,run:true};walker.step(walker.actor,input,.5);world.moveActor(actor,ship,0,-1,.5,true);
 assert.ok(walker.actor.local.y>-3.5);assert.ok(Math.abs(walker.actor.local.y-actor.local.y)<.001,JSON.stringify({predicted:walker.actor.local,server:actor.local}));
});
test('intact construction protects bow and stern on both decks, including rotated hulls',()=>{
 for(const z of [.85,4])for(const heading of [0,.73,2.4])for(const [point,dx,dy]of [[{x:-8.9,y:1,z},-1,0],[{x:8.5,y:.5,z},1,0],[{x:8.5,y:-.5,z},1,0]]){
  const {world,ship,actor}=fixture();ship.heading=heading;actor.local=point;world.moveActor(actor,ship,dx,dy,.5,true);
  assert.equal(actor.water,null,JSON.stringify({z,heading,point}));assert.equal(actor.local.z,z);
 }
});
test('every intact perimeter direction contains a continuous swept player, including corner joins',()=>{
 const {world,ship,actor}=fixture(),length=19,width=7;
 for(const z of [.85,4])for(let degrees=0;degrees<360;degrees+=5){
  const a=degrees*Math.PI/180,dx=Math.cos(a),dy=Math.sin(a),r=Math.min(Math.abs(dy)>1e-9?width/2/Math.abs(dy):Infinity,dx<0?length/2/-dx:Infinity,dx+Math.abs(dy)>1e-9?length/2/(dx+Math.abs(dy)):Infinity);
  actor.local={x:(r-.6)*dx,y:(r-.6)*dy,z};actor.water=null;actor.dead=false;world.moveActor(actor,ship,dx,dy,.5,true);
  assert.equal(actor.water,null,`${degrees}° floor ${z}`);assert.equal(actor.local.z,z);
 }
});
test('dead ragdolls keep wall collision and barrier damage agrees after snapshot decoding',()=>{
 const {world,ship,actor}=fixture();actor.local={x:0,y:-3,z:.85};actor.dead=true;actor.ragdoll={id:'dead-body',at:0,impulse:{x:0,y:-20,z:0}};actor.knockback={x:0,y:-20};world.stepKnockback(actor,ship,.25);assert.equal(actor.water,null);
 const wall=ship.layout.structures.find(p=>p.kind==='construction-hull-wall'&&p.y<0&&p.x>0),component=componentByRole(ship,pieceDamageId(wall),'hull'),point={x:wall.x,y:wall.y,z:.85};
 assert.equal(clearOfShipBarriers(point,ship),false);const before=shipBarriers(ship);component.hp=0;component.destroyed=true;ship.damageRevision++;
 assert.notEqual(shipBarriers(ship),before);assert.equal(clearOfShipBarriers(point,ship),true);
 const packet=new SnapshotEncoder().encode(world.snapshot()),decoded=new SnapshotDecoder().receive(packet.event,JSON.parse(packet.data));assert.equal(clearOfShipBarriers(point,decoded.ships[0]),true);
 component.hp=component.maxHp;component.destroyed=false;ship.damageRevision++;assert.equal(clearOfShipBarriers(point,ship),false);
});
test('raised-deck railing ends close the outside edge without a half-module gap',()=>{
 for(const [length,width]of [[11,5],[15,7],[29,11]]){
  const {world,ship,actor}=fixture('raised',length,width);
  for(let x=-length/2+.3;x<length/2-.3;x+=.25)for(const sign of [-1,1]){
   const point={x,y:sign*(width/2-.6),z:4};if(!deckContains(point,ship)||!clearOfShipBarriers(point,ship))continue;
   actor.local=point;actor.water=null;actor.dead=false;world.moveActor(actor,ship,0,sign,.4,true);assert.equal(actor.water,null,JSON.stringify({length,width,point}));
  }
 }
});
test('navigation avoids intact guards and replans when a breached wall is repaired',()=>{
 const {world,ship,actor}=fixture(),wall=ship.layout.structures.find(p=>p.kind==='construction-hull-wall'&&p.y<0&&p.x>0),component=componentByRole(ship,pieceDamageId(wall),'hull'),goal={x:wall.x,y:-3.25,z:.85};
 const objects=shipObjects(ship);assert.equal(walkable(goal,objects,ship),false);
 component.hp=0;component.destroyed=true;ship.damageRevision++;assert.equal(walkable(goal,objects,ship),true);
 actor.local={x:wall.x,y:-2.6,z:.85};world.setDestination(actor,goal);assert.deepEqual(actor.destination,goal);const before=actor.pathRevision.barriers;
 component.hp=component.maxHp;component.destroyed=false;ship.damageRevision++;world.followPath(actor,ship,.03);
 assert.notEqual(actor.pathRevision.barriers,before);assert.ok(actor.destination.y>-3.2);assert.ok(walkable(actor.destination,objects,ship));
});
test('a ragdoll leaving a stair uses resolved floor height for rail contact',()=>{
 const {world,ship,actor}=fixture(),stair=ship.layout.construction.stairs[0],x=stair.x+stair.run/2+1;
 for(const p of ship.layout.structures)if(p.kind.startsWith('construction-hull-')&&p.y>0&&Math.abs(p.x-x)<2){const c=componentByRole(ship,pieceDamageId(p),'hull');c.hp=0;c.destroyed=true;}
 ship.damageRevision++;actor.local={x,y:3,z:.85,rampId:stair.id};actor.knockback={x:0,y:30};world.stepKnockback(actor,ship,1/30);assert.equal(actor.water,null);
});
