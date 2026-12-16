import {repairSites} from '../src/repair-targets.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ShipWarsMatch, localToWorld, shipObjects } from '../src/simulation.mjs';
import { componentOperational, componentByRole } from '../src/component-damage.mjs';

const fixture = () => {
  const game = new ShipWarsMatch({ bots: false, oceanEffects: { waves: [], vortex: null } });
  game.environment.sample = () => ({ wind: { x: 0, y: 0 }, current: { x: 0, y: 0 }, ambientCurrent: { x: 0, y: 0 } });
  game.ships.forEach((s, i) => Object.assign(s, { x: 100 + i * 30, y: 100, heading: 0 }));
  return { game, ship: game.ships[1] };
};
const ball = (game, point, direction = { x: 1, y: 0 }) => {
  const shell = { id: 'piercing-test', kind: 'cannon', shotType: 'piercing', team: 'azure', z:1.1, vz:0, ...point,
    vx: direction.x * 100, vy: direction.y * 100, age: 0, ttl: 2.65, damage: 90 };
  game.projectiles.push(shell); return shell;
};

test('piercing crosses both walls and survives; hull loses 90 only once across ticks', () => {
  const { game, ship } = fixture();
  ball(game, { x: 130, y: 94 }, { x: 0, y: 1 });
  for (let i = 0; i < 5; i++) game.step(.03);
  assert.equal(ship.hp, ship.maxHp - 90);
  assert.ok(game.projectiles.some(p => p.id === 'piercing-test'));
  assert.ok(ship.components.filter(c => c.role === 'hull' && c.hp < c.maxHp).length >= 2);
  assert.ok(!ship.components.some(c => c.role === 'deck'));
  assert.equal(game.ships[0].hp, game.ships[0].maxHp);
});

test('a direct player hit is 85 HP and maximum directional knockback, once', () => {
  const { game, ship } = fixture(), actor = game.join('target', { team: 'coral' });
  actor.local = { x: 0, y: 0 };
  ball(game, { x: ship.x - .4, y: ship.y });
  game.step(.005);
  assert.equal(actor.hp, 15);
  assert.equal(actor.knockback.x, 22); assert.equal(actor.knockback.y, 0); assert.equal(actor.lift, .8);
  game.step(.001); assert.equal(actor.hp, 15);
  assert.equal(actor.stationId, null);
});

test('mast support destruction cascades and direct repairs require the parent first', () => {
  const { game, ship } = fixture();
  const mast = componentByRole(ship, 'rigging', 'mast'), sail = componentByRole(ship, 'rigging', 'sail');
  assert.ok(mast && sail);
  game.damageComponent(ship, mast.id, 270, 'azure');
  assert.equal(mast.destroyed, true); assert.equal(sail.destroyed, true);
  assert.equal(componentOperational(ship, 'rigging', 'sail'), false);
  const supplies = ship.supplies,worker={heroId:'corsair'};
  game.repairShip(ship,9,worker,repairSites(ship).find(s=>s.componentId===mast.id));
  assert.equal(mast.destroyed, false); assert.equal(sail.destroyed, true);
  assert.ok(Math.abs(ship.supplies - (supplies - 30)) < 1e-7);
  game.repairShip(ship,3,worker,repairSites(ship).find(s=>s.componentId===sail.id));
  assert.equal(sail.destroyed, false);
});

test('rudder destruction stops helm command but allows external rotation', () => {
  const { game, ship } = fixture(), actor = game.join('captain', { team: 'coral', role: 'helm' });
  actor.local = { ...shipObjects(ship).find(o => o.id === 'helm').stand };
  assert.equal(game.interact('captain', 'helm'), true);
  game.damageComponent(ship, componentByRole(ship, 'rudder', 'rudder').id, 180, 'azure');
  game.input('captain', { turn: 1 }); game.step(.03);
  assert.equal(ship.rudderAngle, 0); assert.equal(ship.turnRate, 0);
  ship.turnRate = .4; const heading = ship.heading; game.step(.03);
  assert.ok(ship.heading > heading);
});

test('explosion damages enemy components but retains friendly crew blast damage', () => {
  const { game, ship } = fixture(), actor = game.join('friend', { team: 'azure' });
  const friend = game.ships[0]; actor.local = { x: 0, y: 0 };
  game.cannonExplosion({...localToWorld(friend, actor.local),z:1.4}, 'azure');
  assert.equal(actor.hp, 15); assert.ok(friend.components.every(c => c.hp === c.maxHp));
  const gun=componentByRole(ship,'port-0','cannon');
  game.cannonExplosion({...localToWorld(ship,gun),z:gun.z+.4},'azure');
  assert.ok(gun.hp<gun.maxHp);
});

test('removed chest has no damage component or emergency rebuild path',()=>{
 const {game,ship}=fixture();assert.equal(componentByRole(ship,'repair','repair'),undefined);const before=ship.supplies;
 game.repairShip(ship,10);assert.equal(ship.supplies,before);assert.ok(!ship.components.some(c=>c.role==='repair'));
});

test('piercing expires harmlessly, ignores allies and carries server hit registries outside snapshots',()=>{
  const {game,ship}=fixture();const ally=game.join('ally',{team:'azure'});ally.local={x:0,y:0};
  const shell=ball(game,localToWorld(game.ships[0],{x:-.1,y:0}));shell.ttl=.001;game.step(.03);
  assert.equal(ally.hp,100);assert.equal(game.ships[0].hp,1200);assert.equal(ship.hp,1200);
  assert.equal(game.projectiles.length,0);assert.ok(!game.effects.some(f=>f.kind==='explosion'));
  const next=ball(game,{x:130,y:96},{x:0,y:1});game.step(.03);
  const wire=game.snapshot();assert.equal('hitIds' in wire.projectiles[0],false);assert.equal('hullIds' in wire.projectiles[0],false);
  const c=wire.ships[1].components[0];c.hp=-100;assert.notEqual(ship.components[0].hp,-100);assert.equal(c.box,undefined);assert.equal(c.parts,undefined);
});
test('a piercing line damages two enemy ships while missing elevated crew',()=>{
  const game=new ShipWarsMatch({bots:false,teams:['azure','coral','fleet-3'],oceanEffects:{waves:[],vortex:null}});
  game.ships.forEach((s,n)=>Object.assign(s,{x:100,y:80+n*18,heading:0}));
  const a=game.join('a',{team:'coral'}),b=game.join('b',{team:'coral'});a.local={x:0,y:0};b.local={x:0,y:0};b.z=8;
  ball(game,{x:100,y:91},{x:0,y:1});for(let i=0;i<20&&a.hp===100;i++)game.step(.03);
  assert.equal(a.hp,15);assert.equal(b.hp,100);
  for(let i=0;i<20;i++)game.step(.03);
  assert.equal(game.ships[1].hp,1110);assert.equal(game.ships[2].hp,1110);
  assert.equal(a.deathCause,'overboard');assert.equal(b.deathCause,null);
});
test('destroyed cannons release operators, stop fire and keep broken state after refitting',()=>{
  const {game,ship}=fixture(),actor=game.join('gunner',{team:'coral'}),gun=ship.cannons[0],object=shipObjects(ship).find(o=>o.id===gun.id);
  actor.local={...object.stand};game.interact('gunner',gun.id);
  game.damageComponent(ship,componentByRole(ship,gun.id,'cannon').id,180,'azure');assert.equal(actor.stationId,null);
  actor.stationId=gun.id;assert.equal(game.fireCannon(ship,gun,actor),false);
  ship.hardwareRevision++;game.step(.01);assert.equal(componentOperational(ship,gun.id,'cannon'),false);
});
test('broken windlass stops retrieval while emergency cable cutting stays available',()=>{
  const {game,ship}=fixture(),actor=game.join('anchor',{team:'coral'}),object=shipObjects(ship).find(o=>o.kind==='anchor');
  actor.local={...object.stand};game.interact('anchor',object.id);game.anchorCommand('anchor','activate');
  const anchor=game.anchors.get({shipId:ship.id,partId:object.id});anchor.phase='raising';anchor.retrieval=3;
  game.damageComponent(ship,componentByRole(ship,object.id,'windlass').id,180,'azure');
  assert.notEqual(anchor.phase,'raising');assert.equal(game.anchorCommand('anchor','activate').ok,false);
  assert.equal(game.anchorCommand('anchor','cut').ok,true);assert.equal(anchor.phase,'broken');
});
test('a stowed anchor can be lost and replaced; a broken mounting also destroys its windlass',()=>{
  const {game,ship}=fixture(),actor=game.join('anchor',{team:'coral'}),object=shipObjects(ship).find(o=>o.kind==='anchor');
  actor.local={...object.stand};game.interact('anchor',object.id);
  const body=componentByRole(ship,object.id,'anchor-body');game.damageComponent(ship,body.id,180,'azure');
  assert.equal(game.anchorCommand('anchor','replace').ok,true);assert.equal(body.destroyed,false);
  game.damageComponent(ship,componentByRole(ship,object.id,'mount').id,180,'azure');
  assert.equal(componentByRole(ship,object.id,'windlass').destroyed,true);
});
test('component broad phases retain swept hits through arbitrarily rotated hulls',()=>{
  for(const heading of [.43,1.8,3]){
    const{game,ship}=fixture();ship.heading=heading;
    ball(game,localToWorld(ship,{x:0,y:-6}),{x:-Math.sin(heading),y:Math.cos(heading)});
    for(let n=0;n<5;n++)game.step(.03);
    assert.equal(ship.hp,1110,'heading '+heading);
    assert.ok(ship.components.filter(c=>c.role==='hull'&&c.hp<c.maxHp).length>=2);
  }
});
