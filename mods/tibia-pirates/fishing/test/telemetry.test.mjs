import test from 'node:test';
import assert from 'node:assert/strict';
import {FishingExpedition} from '../src/simulation.mjs';
import {voyageTelemetry} from '../src/telemetry.mjs';

test('vessel readouts use physical speed, compass bearing and actual health',()=>{
  const match=new FishingExpedition(),ship=match.ships[0];
  Object.assign(ship,{vx:3,vy:4,heading:Math.PI/2,hp:600});
  const hud=voyageTelemetry(match.snapshot());
  assert.equal(hud.speed,5);assert.equal(hud.bearing,0);assert.equal(hud.hull,50);
  assert.equal(hud.hp,600);assert.equal(hud.maxHp,1200);
});
test('crew distinguishes self, actual health, station work and overboard recovery',()=>{
  const match=new FishingExpedition(),actor=match.join('test');
  actor.hp=25;actor.local={x:0,y:0};actor.stationId='helm';
  const hud=voyageTelemetry(match.snapshot(),actor.id),own=hud.crew.find(a=>a.id===actor.id);
  assert.equal(own.self,true);assert.equal(own.health,25);assert.match(own.status,/wheel/i);
  actor.water={x:0,y:0};assert.equal(voyageTelemetry(match.snapshot(),actor.id).crew.find(a=>a.self).status,'Overboard');
  actor.dead=true;assert.equal(voyageTelemetry(match.snapshot(),actor.id).crew.find(a=>a.self).status,'Recovering');
});
test('equipment reflects real reload, cable strain, sails and broken anchors',()=>{
  const match=new FishingExpedition(),ship=match.ships[0],weapon=ship.harpoons[0];
  Object.assign(weapon,{loaded:false,reloading:true,reloadProgress:.4});ship.sails[0].deployment=0;
  const anchor=ship.fittings.anchors[0];
  match.anchors.states.push({shipId:ship.id,partId:anchor.id,phase:'broken'});
  let equipment=voyageTelemetry(match.snapshot()).equipment;
  assert.equal(equipment.find(e=>e.id===weapon.id).value,'Reloading · 40%');
  assert.equal(equipment.find(e=>e.id===ship.sails[0].id).value,'Furled');
  assert.equal(equipment.find(e=>e.id===anchor.id).value,'Line broken');
  match.cables=[{id:'test',weaponId:weapon.id,tension:950,breakingForce:1000,tow:false}];
  equipment=voyageTelemetry(match.snapshot()).equipment;
  assert.equal(equipment.find(e=>e.id===weapon.id).value,'Line load · 95%');
  assert.equal(equipment.find(e=>e.id===weapon.id).tone,'danger');
});
test('empty supplies and unavailable equipment are reported without invented durability',()=>{
  const match=new FishingExpedition();match.ships[0].supplies=0;
  const telemetry=voyageTelemetry(match.snapshot()),equipment=telemetry.equipment;
  assert.equal(telemetry.supplies,0);
  assert.equal(telemetry.suppliesTone,'danger');
  assert.ok(equipment.every(e=>!('hp' in e)));
});
