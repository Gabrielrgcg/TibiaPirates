import test from 'node:test';
import assert from 'node:assert/strict';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {KNOCKDOWN} from '../src/knockdown.mjs';
import {ragdollActive} from '../src/hero-ragdoll.mjs';

const fixture=()=>{const world=new ShipWarsMatch({bots:false}),actor=world.join('p',{team:'azure'}),ship=world.ships[0];actor.local={x:0,y:0};return{world,actor,ship};};

test('only knockbacks above the threshold enter the living ragdoll state',()=>{
  const {world,actor}=fixture();
  world.knockbackActor(actor,{x:KNOCKDOWN.threshold,y:0},.1);assert.equal(actor.knockdown,null);
  world.knockbackActor(actor,{x:1,y:0},.8);assert.ok(actor.knockdown);assert.ok(actor.ragdoll);
  assert.equal(actor.dead,false);assert.equal(ragdollActive(actor),true);
});

test('a strong hit releases equipment, blocks input and cannot be cleared by client state',()=>{
  const {world,actor,ship}=fixture();actor.stationId='helm';
  world.knockbackActor(actor,{x:0,y:12},.8);
  assert.equal(actor.stationId,null);assert.ok(actor.knockdown);
  world.input('p',{knockdown:null,ragdoll:null,moveX:1,interact:true,natureCall:true});
  world.crewStep(actor,ship,.01);assert.ok(actor.knockdown);assert.equal(actor.stationId,null);
  assert.equal(world.selectHero('p','marauder').ok,false);
  assert.equal(world.natureCall.cast(actor),false);
});

test('living ragdolls recover once settled, while death and overboard keep their existing ragdolls',()=>{
  const {world,actor,ship}=fixture();world.knockbackActor(actor,{x:9,y:0},.2);
  actor.knockback={x:0,y:0};actor.lift=0;
  world.time=KNOCKDOWN.minimumSeconds+.01;world.stepKnockback(actor,ship,.01);
  assert.equal(actor.knockdown,null);assert.equal(actor.ragdoll,null);assert.equal(ragdollActive(actor),false);
  world.knockbackActor(actor,{x:9,y:0},.2);world.killActor(actor,'test');world.time+=5;world.stepKnockback(actor,ship,.01);
  assert.equal(ragdollActive(actor),true);assert.ok(actor.ragdoll);
});

test('legacy and future impulse sources are covered by the shared knockback step',()=>{
  const {world,actor,ship}=fixture();actor.knockback={x:12,y:0};world.stepKnockback(actor,ship,.01);
  assert.ok(actor.knockdown);assert.ok(ragdollActive(world.snapshot().crew.find(a=>a.id===actor.id)));
});
