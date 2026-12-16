import test from 'node:test';import assert from 'node:assert/strict';
import {ShipWarsMatch,sanitizeInput,localToWorld} from '../src/simulation.mjs';
import {componentHits,componentCentre} from '../src/component-damage.mjs';
import {aimWeapon,projectileLaunch} from '../src/weapon-ballistics.mjs';
import {advanceBallistic} from '../src/ballistics.mjs';
const shot=(p={})=>({id:'3d',kind:'cannon',team:'azure',x:110,y:100,z:20,vx:100,vy:0,vz:0,age:0,ttl:4,damage:90,...p});
function fixture(){const m=new ShipWarsMatch({bots:false});Object.assign(m.ships[0],{x:100,y:100,heading:0});Object.assign(m.ships[1],{x:120,y:100,heading:0});return m;}
test('aim height is finite and bounded; clients cannot supply launch power',()=>{assert.equal(sanitizeInput({aimZ:NaN}).aimZ,null);assert.equal(sanitizeInput({aimZ:1e9}).aimZ,null);assert.equal(sanitizeInput({aimZ:-7,speed:500}).aimZ,-7);assert.equal(sanitizeInput({speed:500}).speed,undefined);});
test('server computes a launch that reaches the clamped cursor including ship velocity',()=>{
 const m=fixture(),s=m.ships[0],w=s.cannons[0];s.vx=2;s.vy=-1;s.turnRate=.05;
 const input={aimX:s.x-4,aimY:s.y-25,aimZ:0},a=aimWeapon(m,s,w,'cannon',input),p=projectileLaunch(m,s,w,'cannon',input),end=advanceBallistic(p,a.flightTime);
 assert.ok(Math.hypot(end.x-a.target.x,end.y-a.target.y,end.z-a.target.z)<.001);assert.ok(w.pitch>0);assert.ok(Number.isFinite(w.launchSpeed));
});
test('overhead cannon and piercing shells do not hit planar hulls',()=>{for(const shotType of ['explosive','piercing']){const m=fixture();m.projectiles=[shot({shotType})];m.stepWeaponProjectiles(.15);assert.equal(m.ships[1].hp,1200);assert.equal(m.projectiles.length,1);}});
test('descending shell hits a deck before reaching water',()=>{const m=fixture();m.projectiles=[shot({x:120,z:3,vx:0,vz:-20})];m.stepWeaponProjectiles(.2);assert.ok(m.ships[1].hp<1200);assert.equal(m.projectiles.length,0);});
test('cannon water contact emits one real splash; expiry emits none',()=>{
 const m=fixture();m.projectiles=[shot({x:200,y:200,z:1,vx:0,vz:-10})];m.stepWeaponProjectiles(.2);assert.equal(m.projectiles.length,0);assert.equal(m.effects.filter(e=>e.kind==='splash').length,1);assert.ok(m.effects.find(e=>e.kind==='splash').scale>0);
 m.effects=[];m.projectiles=[shot({ttl:.01})];m.stepWeaponProjectiles(.2);assert.equal(m.effects.length,0);
});
test('harpoon crosses water only once and continues underwater',()=>{
 const m=fixture();m.projectiles=[shot({kind:'harpoon',x:200,y:200,z:1,vx:0,vz:-10})];m.stepWeaponProjectiles(.2);m.stepWeaponProjectiles(.2);assert.equal(m.projectiles.length,1);assert.ok(m.projectiles[0].z<0);assert.equal(m.effects.filter(e=>e.kind==='splash').length,1);
});
test('swept crew bodies include torso height above their feet while projectiles remain small',()=>{
 const m=fixture(),ship=m.ships[1],c=ship.components.find(c=>c.role==='cannon'),p=localToWorld(ship,componentCentre(ship,c)),z=c.z+c.minZ-.7;
 const start={x:p.x-.2,y:p.y,z},end={x:p.x+.2,y:p.y,z};
 assert.ok(!componentHits(m,ship,start,end,.35).some(h=>h.component===c));
 assert.ok(componentHits(m,ship,start,end,.35,1.1).some(h=>h.component===c));
});
