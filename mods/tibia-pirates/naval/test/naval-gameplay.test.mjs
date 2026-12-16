import test from 'node:test';
import assert from 'node:assert/strict';
import { ShipWarsMatch, objectById, localToWorld } from '../src/simulation.mjs';
import { deckContains } from '../src/deck-geometry.mjs';
import { breakDeck, stepFlooding, extractionSites, stepExtraction } from '../src/deck-damage.mjs';
import { deckProjectileHit } from '../src/projectile-contact.mjs';
import { cameraRelativeInput } from '../src/camera.mjs';
import {planDeckPath,onDeck} from '../src/navigation.mjs';

const fixture = () => { const world = new ShipWarsMatch({ bots:false }); return { world, ship:world.ships[0], actor:world.join('p',{team:'azure'}) }; };

for (const id of ['helm','rigging','port-0','harpoon-port','anchor-port']) test(`movement cancels ${id} before simultaneous use and actions`, () => {
  const {world,ship,actor}=fixture(),o=objectById(id,ship);actor.local={...o.stand};assert.ok(world.interact('p',id));
  const before={...actor.local};world.input('p',{moveX:.5,interact:true,targetId:id,reload:true,fire:true,repair:true,forward:1});
  const input=world.crewStep(actor,ship,.05);
  assert.equal(actor.stationId,null);assert.ok(Math.hypot(actor.local.x-before.x,actor.local.y-before.y)>0);
  assert.equal(input.fire,false);assert.equal(input.repair,false);assert.equal(input.forward,0);assert.equal(actor.reloadStationId,null);
});
test('camera movement remains available at the helm and rigging',()=>{
  for(const kind of ['helm','rigging','anchor','lookout'])assert.ok(Math.hypot(...Object.values(cameraRelativeInput(0,1,0,kind)))>0);
});
test('broken deck topology removes projectile contact and is restored by supplied repair',()=>{
  const {world,ship}=fixture();const p=localToWorld(ship,{x:0,y:0});
  assert.ok(deckProjectileHit(ship,{...p,z:3},{...p,z:.2},0));
  breakDeck(world,ship,{...p,z:.85},'coral');assert.equal(deckContains({x:0,y:0},ship),false);
  assert.equal(deckProjectileHit(ship,{...p,z:3},{...p,z:.2},0),null);
  const tile=ship.deckHoles.find(h=>h.x===0&&h.y===0),supplies=ship.supplies;
  world.repairShip(ship,1.5,{heroId:'corsair'},{repairKind:'deck',x:tile.x,y:tile.y});assert.equal(tile.progress,.5);assert.equal(ship.supplies,supplies-5);
  world.repairShip(ship,1.5,{heroId:'corsair'},{repairKind:'deck',x:tile.x,y:tile.y});assert.equal(deckContains({x:tile.x,y:tile.y},ship),true);
});
test('flooding is capped, timestep independent, and can sink a vessel',()=>{
  const run=dt=>{const {world,ship}=fixture();ship.deckHoles=Array.from({length:9},(_,x)=>({x,y:0,z:.85,progress:0}));for(let t=0;t<1-1e-8;t+=dt)stepFlooding(world,ship,dt);return ship.hp;};
  assert.ok(Math.abs(run(1)-run(.01))<1e-8);assert.equal(run(1),1188);
  const {world,ship}=fixture();ship.hp=1;ship.deckHoles=[{x:0,y:0,z:.85,progress:0}];stepFlooding(world,ship,1);assert.equal(ship.phase,'sinking');
});
test('deck destruction drops unsupported crew and disables equipment without altering the saved layout',()=>{
  const {world,ship,actor}=fixture();actor.local={x:0,y:0};const o=objectById('port-0',ship),p=localToWorld(ship,o);
  breakDeck(world,ship,{...p,z:o.z},'coral');assert.equal(objectById(o.id,ship).disabled,true);
  breakDeck(world,ship,{...localToWorld(ship,actor.local),z:.85},'coral');assert.ok(actor.dead&&actor.water);
});
test('enemy deck harpoon requires an uninterrupted exclusive five second hold',()=>{
  const {world,ship,actor}=fixture();actor.local={x:.3,y:.3};
  world.tethers.push({id:'rope-test',team:'coral',weaponId:'harpoon-port',targetId:ship.id,anchor:{x:0,y:0,z:.85},length:20});
  const site=extractionSites(world,ship)[0];assert.ok(site);assert.equal(site.id,'rope-test');
  const input={useHeld:true,targetId:site.id};
  stepExtraction(world,ship,actor,input,2);assert.equal(actor.extraction.progress,2);
  const other=world.join('q',{team:'azure'});other.local={x:.4,y:.3};stepExtraction(world,ship,other,input,2);assert.equal(other.extraction,null);
  stepExtraction(world,ship,actor,{...input,useHeld:false},.1);assert.equal(actor.extraction,null);
  stepExtraction(world,ship,actor,input,4.9);assert.equal(world.tethers.length,1);
  world.damageActor(actor,1,'coral');assert.equal(actor.extraction,null);stepExtraction(world,ship,actor,input,.1);assert.equal(actor.extraction.progress,.1);
  stepExtraction(world,ship,actor,input,5);assert.equal(world.tethers.length,0);assert.equal(actor.extraction,null);
});
test('extraction rejects friendly, remote, stale, moving and removed landing sites',()=>{
  const {world,ship,actor}=fixture();actor.local={x:0,y:0};
  const t={id:'rope-test',team:'coral',weaponId:'harpoon-port',targetId:ship.id,anchor:{x:0,y:0,z:.85},length:20};world.tethers.push(t);
  for(const input of [{useHeld:true,targetId:t.id,moveX:1},{useHeld:true,targetId:'remote'},{useHeld:false,targetId:t.id}]){stepExtraction(world,ship,actor,input,1);assert.equal(actor.extraction,null);}
  t.team='azure';assert.equal(extractionSites(world,ship).length,0);
});
test('routes avoid new floor holes even on legacy boats and invalidate reused navigation caches',()=>{
 const {ship}=fixture(),objects=[];
 assert.equal(planDeckPath({x:-2,y:0},{x:2,y:0},objects,ship).length,1);
 ship.deckHoles=[{x:0,y:0,z:.85,progress:0}];ship.deckRevision=1;
 assert.equal(onDeck({x:0,y:0},ship),false);
 let path=planDeckPath({x:-2,y:0},{x:2,y:0},objects,ship);assert.ok(path.length>1);
 assert.ok(path.some(p=>Math.abs(p.y)>.6));
 ship.deckHoles.push({x:0,y:1,z:.85,progress:0});ship.deckRevision++;
 path=planDeckPath({x:-2,y:1},{x:2,y:1},objects,ship);assert.ok(path.length>1);
});
test('a brief WASD tap cancels queued use even when key-up arrives before the tick',()=>{
 const {world,ship,actor}=fixture();actor.local={...objectById('helm',ship).stand};world.input('p',{interact:true,targetId:'helm'});world.input('p',{moveX:1});world.input('p',{});world.crewStep(actor,ship,.03);assert.equal(actor.stationId,null);
});
test('movement descends from the lookout before walking and preserves an unfinished refit pair',()=>{
 const {world,ship,actor}=fixture();actor.stationId='lookout';actor.lookout={phase:'occupied',height:3,base:{x:0,y:.7},nest:{x:0,y:0},top:3,from:.85,started:0};
 world.input('p',{moveX:1});world.crewStep(actor,ship,.03);assert.equal(actor.lookout.phase,'descending');
 world.time=1;world.input('p',{moveX:1});world.crewStep(actor,ship,.03);assert.equal(actor.lookout,null);assert.equal(actor.stationId,null);assert.ok(actor.local.x>0);
 ship.refit={owner:actor.id,stage:'rudder',pendingWheel:{x:-4,y:0,rotation:0},previousSails:structuredClone(ship.sails)};world.input('p',{moveX:1});world.crewStep(actor,ship,.03);
 assert.equal(ship.refit,null);assert.equal(actor.refitDraft.stage,'rudder');world.refitCommand('p',{action:'begin'});assert.equal(ship.refit.stage,'rudder');assert.deepEqual(ship.refit.pendingWheel,{x:-4,y:0,rotation:0});
  world.refitCommand('p',{action:'cancel'});world.refitCommand('p',{action:'begin'});assert.equal(ship.refit.stage,'catalog');
});
