import test from 'node:test';
import assert from 'node:assert/strict';
import {ShipWarsMatch,shipObjects} from '../src/simulation.mjs';
import {componentByRole} from '../src/component-damage.mjs';
import {planDeckPath} from '../src/navigation.mjs';

test('HP-only damage and repairs retain navigation geometry and an active crew route',()=>{
  const world=new ShipWarsMatch({bots:false}),ship=world.ships[0],actor=world.join('p',{team:ship.team});
  actor.local={x:0,y:.8};world.setDestination(actor,{x:2,y:.8});
  assert.ok(actor.destination);const path=actor.path,objects=shipObjects(ship),gun=componentByRole(ship,'port-0','cannon');
  for(let n=0;n<10;n++){
    gun.hp--;ship.damageRevision++;
    assert.equal(shipObjects(ship),objects,'ordinary hit points do not change walkable geometry');
    world.followPath(actor,ship,1/30);
    assert.equal(actor.path,path,'a walking crew member must not replan for every repair tick');
  }
});

test('unreachable repair routes reuse their search until deck topology changes',()=>{
  const world=new ShipWarsMatch({bots:false}),ship=world.ships[0];
  ship.deckHoles=[{x:0,y:2,z:.85}];ship.deckRevision++;
  let probes=0;
  const objects=[{id:'wall',kind:'decoration',x:0,y:0,solid:3,get collisionGone(){probes++;return false;}}];
  const from={x:-5,y:0},to={x:5,y:0};
  assert.deepEqual(planDeckPath(from,to,objects,ship),[]);probes=0;
  for(let n=0;n<10;n++)assert.deepEqual(planDeckPath(from,to,objects,ship),[]);
  assert.ok(probes<100,`repeated unreachable jobs rechecked ${probes} collision shapes`);
  probes=0;ship.deckRevision++;
  assert.deepEqual(planDeckPath(from,to,objects,ship),[]);
  assert.ok(probes>100,'a deck change must retry the blocked route');
});

test('destruction, full restoration and deck breaches still refresh navigation and active routes',()=>{
  const world=new ShipWarsMatch({bots:false}),ship=world.ships[0],actor=world.join('p',{team:ship.team});
  actor.local={x:0,y:.8};world.setDestination(actor,{x:2,y:.8});
  const objects=shipObjects(ship),gun=componentByRole(ship,'port-0','cannon'),path=actor.path;
  gun.hp=0;gun.destroyed=true;ship.damageRevision++;
  const broken=shipObjects(ship);assert.notEqual(broken,objects);assert.equal(broken.find(o=>o.id==='port-0').stump,true);
  world.followPath(actor,ship,1/30);assert.notEqual(actor.path,path);
  gun.hp=gun.maxHp;gun.destroyed=false;ship.damageRevision++;
  assert.notEqual(shipObjects(ship),broken);assert.equal(shipObjects(ship).find(o=>o.id==='port-0').stump,false);
  const restored=shipObjects(ship),route=actor.path;
  ship.deckHoles.push({x:2,y:-2.15,z:.85});ship.deckRevision++;
  assert.notEqual(shipObjects(ship),restored);assert.equal(shipObjects(ship).find(o=>o.id==='port-2').disabled,true);
  world.followPath(actor,ship,1/30);assert.notEqual(actor.path,route);
});
