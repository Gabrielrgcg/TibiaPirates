import {finishSinkingAftermath} from './helpers/sinking-aftermath.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ShipWarsMatch, localToWorld } from '../src/simulation.mjs';
import { COLLISION, hullGeometry, hullContact, resolveHullCollision, kineticEnergy } from '../src/ship-collision.mjs';
import { rectangularHull, emptyBlueprint } from '../src/blueprint.mjs';
import { defaultLayout } from '../src/ship-classes.mjs';
import { readFileSync } from 'node:fs';
import { deriveHullProfiles } from '../scripts/build-hull-profiles.mjs';

function fixture() {
  const match = new ShipWarsMatch({ bots: false, oceanEffects: { waves: [], vortex: null } });
  const [a, b] = match.ships;
  Object.assign(a, { x: 100, y: 100, heading: 0, vx: 0, vy: 0, turnRate: 0 });
  Object.assign(b, { x: 100, y: 106, heading: 0, vx: 0, vy: 0, turnRate: 0 });
  return { match, a, b };
}

test('visible broadside rails cannot overlap outside the old narrow collision boxes', () => {
  const { match, a, b } = fixture();
  match.resolveShipCollision();
  assert.ok(b.y - a.y > 6, 'the rendered rails already overlap at six metres separation');
  assert.equal(a.hp, a.maxHp); assert.equal(b.hp, b.maxHp);
});

const near = (a, b, tolerance = 1e-7) => assert.ok(Math.abs(a - b) < tolerance, `${a} != ${b}`);
test('collision profiles match the original rendered structural recipes', () => {
  const models = JSON.parse(readFileSync(new URL('../assets/models.json', import.meta.url)));
  const profiles = JSON.parse(readFileSync(new URL('../assets/hull-profiles.json', import.meta.url)));
  assert.deepEqual(profiles, deriveHullProfiles(models));
});
test('all class and rotated broadside combinations fully separate, including deep initial overlap', () => {
  for (const classId of ['wooden-boat', 'caravel', 'galleon']) for (const heading of [0, .37, 1.4, 2.8]) {
    const match = new ShipWarsMatch({ bots: false, shipLoadouts: { azure: defaultLayout(classId), coral: defaultLayout(classId) } });
    const [a,b] = match.ships;
    Object.assign(a, { x: 100, y: 100, heading, vx: 0, vy: 0 });
    Object.assign(b, { x: 100.2, y: 100.3, heading: heading + .4, vx: 0, vy: 0 });
    match.resolveShipCollision(); assert.equal(hullContact(a,b), null, classId);
  }
});
test('custom hulls resolve all cells and preserve an empty concave bay', () => {
  const layout = { ...emptyBlueprint(), structures: rectangularHull(9, 5) };
  const { match, a, b } = fixture();
  a.classId = b.classId = 'custom'; a.layout = b.layout = layout;
  b.x = a.x + .2; b.y = a.y + .2;
  match.resolveShipCollision(); assert.equal(hullContact(a,b), null);
  const deck = [];
  for (let x=-2;x<=2;x++) for(let y=-2;y<=2;y++) if(x<0||Math.abs(y)===2) deck.push({kind:'deck',x,y,z:.85,rotation:0});
  a.layout = { ...emptyBlueprint(), structures: deck };
  b.layout = { ...emptyBlueprint(), structures: [{kind:'deck',x:0,y:0,z:.85,rotation:0}] };
  Object.assign(b, { x: a.x + 1, y: a.y, heading: a.heading });
  assert.equal(hullContact(a,b), null, 'empty bays must not become a filled bounding box');
});
test('impulses conserve linear/angular momentum and damage uses actual total KE lost', () => {
  const { a, b } = fixture(); Object.assign(a, { vy: 4, vx: 2, turnRate: .25 }); Object.assign(b, { vy: -1, vx: 2, turnRate: -.1, mass: 220, inertia: 3300 });
  const energy = kineticEnergy(a) + kineticEnergy(b), px = a.mass*a.vx+b.mass*b.vx, py = a.mass*a.vy+b.mass*b.vy;
  const angular = a.inertia*a.turnRate+b.inertia*b.turnRate+a.mass*(a.x*a.vy-a.y*a.vx)+b.mass*(b.x*b.vy-b.y*b.vx);
  const originA={x:a.x,y:a.y},originB={x:b.x,y:b.y};
  const result = resolveHullCollision(a,b);
  assert.ok(result.energyLost > 0);
  near(result.energyLost, energy - kineticEnergy(a) - kineticEnergy(b));
  near(a.mass*a.vx+b.mass*b.vx, px); near(a.mass*a.vy+b.mass*b.vy, py);
  near(a.inertia*a.turnRate+b.inertia*b.turnRate+a.mass*(originA.x*a.vy-originA.y*a.vx)+b.mass*(originB.x*b.vy-originB.y*b.vx),angular);
  near(result.damageA+result.damageB, result.energyLost/COLLISION.energyPerHp);
  assert.equal(hullContact(a,b), null);
});
test('doubling closing speed quadruples energy damage; common drift contributes no damage', () => {
  const run = (speed, drift=0) => { const {a,b}=fixture(); a.vy=speed+drift;b.vy=drift;return resolveHullCollision(a,b); };
  near(run(4).energyLost, 4*run(2).energyLost);
  near(run(4,100).energyLost,run(4).energyLost);
  const {a,b}=fixture(); a.vx=b.vx=100; a.vy=b.vy=3;
  assert.equal(resolveHullCollision(a,b).energyLost,0);
});
test('bow-first ramming reduces only the rammer damage by exactly 30 percent', () => {
  const { match,a,b } = fixture();
  a.vx=8; b.heading=Math.PI/2; b.x=109.4; b.y=100;
  const energy=kineticEnergy(a)+kineticEnergy(b);
  match.resolveShipCollision();
  const lost=energy-kineticEnergy(a)-kineticEnergy(b), base=lost/(2*COLLISION.energyPerHp);
  assert.ok(base>0); near(a.maxHp-a.hp,base*.7); near(b.maxHp-b.hp,base);
  assert.ok(a.lastImpact.x>105, 'impact is on the bow, not at the hull centre');
});
test('side or stern contact and a flat custom bow never receive the pointed-bow reduction', () => {
  const {a,b}=fixture(); a.vy=4;
  const side=resolveHullCollision(a,b); assert.equal(side.protectedA,false); near(side.damageA,side.damageB);
  Object.assign(a,{x:100,y:100,heading:0,vx:-4,vy:0,turnRate:0});Object.assign(b,{x:91,y:100,heading:Math.PI/2,vx:0,vy:0,turnRate:0});
  const stern=resolveHullCollision(a,b);assert.equal(stern.protectedA,false);
  a.classId='custom';a.layout={...emptyBlueprint(),structures:rectangularHull(9,5)};
  Object.assign(a,{x:100,y:100,heading:0,vx:4,vy:0,turnRate:0});Object.assign(b,{x:107.4,y:100,heading:Math.PI/2,vx:0,vy:0,turnRate:0});
  const flat=resolveHullCollision(a,b);assert.ok(flat);assert.equal(flat.protectedA,false);
});
test('an authored bow piece behind the front of a custom hull cannot grant ram protection',()=>{
  const {a}=fixture();a.classId='custom';a.layout={...emptyBlueprint(),structures:[...rectangularHull(9,5),{kind:'caravel-bow',x:-2,y:2.5,z:0,rotation:0}]};
  assert.equal(hullGeometry(a).bowTips.length,0);
});
test('rotating a bow ram preserves its energy and exactly 30 percent protection', () => {
  for(const heading of [0,.72,2.1,4.7]){
    const {a,b}=fixture();a.heading=heading;a.vx=Math.cos(heading)*8;a.vy=Math.sin(heading)*8;
    Object.assign(b,localToWorld(a,{x:9.4,y:0}),{heading:heading+Math.PI/2});
    const result=resolveHullCollision(a,b);assert.equal(result.protectedA,true);near(result.damageA,result.damageB*.7);
  }
});
test('contact resolution and damage do not depend on ship argument order',()=>{
  const f=fixture(),g=fixture();for(const pair of [f,g]){pair.a.vy=4;pair.b.vy=-2;}
  const first=resolveHullCollision(f.a,f.b),second=resolveHullCollision(g.b,g.a);
  near(first.energyLost,second.energyLost);near(f.a.vx,g.a.vx);near(f.a.vy,g.a.vy);near(f.a.turnRate,g.a.turnRate);
  near(first.damageA,second.damageB);near(first.point.x,second.point.x);near(first.point.y,second.point.y);
});
test('nearly flat gunwales share a broad contact instead of pivoting on sub-pixel timber detail',()=>{
  const {a,b}=fixture();b.y=106.1633;a.vy=6;
  const result=resolveHullCollision(a,b);assert.ok(result);
  assert.ok(Math.abs(result.point.x-a.x)<2,'broadside contact should lie on the shared gunwale span');
});
test('stationary, separating or sustained resting contact does not repeatedly deal damage', () => {
  const { match,a,b }=fixture();a.vy=-1;b.vy=1;
  match.resolveShipCollision();assert.equal(a.hp,a.maxHp);assert.equal(b.hp,b.maxHp);
  a.vy=b.vy=0;
  for(let n=0;n<100;n++)match.resolveShipCollision();
  assert.equal(a.hp,a.maxHp);assert.equal(b.hp,b.maxHp);
});
test('physics substeps stop a fast pair crossing completely through each other in one game tick', () => {
  const {match,a,b}=fixture();Object.assign(a,{x:100,y:100,vx:200});Object.assign(b,{x:130,y:100,vx:-200});
  for(const s of [a,b]){s.throttle=0;s.sails.forEach(s=>s.deployment=0);s.hp=s.maxHp=1e9;}
  match.integrateFleet(.1,new Map());
  assert.ok(a.x<b.x,'boats must remain on their original contact sides');
  assert.equal(hullContact(a,b),null);assert.ok(a.hp<a.maxHp&&b.hp<b.maxHp);
});
test('a simultaneous lethal collision damages and scores both ships before ending the watch', () => {
  const {match,a,b}=fixture();a.vy=4;b.vy=-4;a.hp=b.hp=.01;
  match.score.azure=match.score.coral=2;
  match.resolveShipCollision();
  assert.equal(a.hp,0);assert.equal(b.hp,0);assert.equal(match.score.azure,3);assert.equal(match.score.coral,3);
  finishSinkingAftermath(match);assert.equal(match.phase,'finished');assert.equal(match.winner,'draw');
});
test('pure rotation loses rotational energy at contact while tangential sliding adds no damage',()=>{
  const {a,b}=fixture();a.turnRate=-.7;
  const before=kineticEnergy(a)+kineticEnergy(b),result=resolveHullCollision(a,b);
  assert.ok(result.energyLost>0);near(result.energyLost,before-kineticEnergy(a)-kineticEnergy(b));
  const other=fixture(),normal=hullContact(other.a,other.b).normal;
  other.a.vx=-normal.y*5;other.a.vy=normal.x*5;
  assert.equal(resolveHullCollision(other.a,other.b).energyLost,0);
});
test('custom collision separation stays finite and complete over varied contact angles',()=>{
  const {a,b}=fixture();a.classId=b.classId='custom';a.layout=b.layout={...emptyBlueprint(),structures:rectangularHull(9,5)};
  for(let n=0;n<50;n++){
    Object.assign(a,{x:100,y:100,heading:n*.137,vx:0,vy:0,turnRate:0});
    Object.assign(b,{x:100+Math.sin(n*.7)*4,y:100+Math.cos(n*.9)*3,heading:n*.311,vx:0,vy:0,turnRate:0});
    const hit=resolveHullCollision(a,b);assert.ok(hit);assert.ok(Number.isFinite(hit.point.x)&&Number.isFinite(hit.point.y));
    assert.equal(hullContact(a,b),null);
  }
});
test('the same collision converges at 30 and 60 game ticks per second',()=>{
  function run(hz){
    const {match,a,b}=fixture();Object.assign(b,{x:118,y:100});a.vx=8;b.vx=-4;
    for(const ship of [a,b]){ship.throttle=0;ship.sails.forEach(s=>s.deployment=0);}
    match.environment.sample=()=>({wind:{x:0,y:0},current:{x:0,y:0}});
    for(let n=0;n<hz;n++)match.step(1/hz);
    return [a,b];
  }
  const first=run(30),second=run(60);
  for(let n=0;n<2;n++){near(first[n].x,second[n].x,.01);near(first[n].hp,second[n].hp,.05);}
});
