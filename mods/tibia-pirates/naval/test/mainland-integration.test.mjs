import test from 'node:test';import assert from 'node:assert/strict';
import {ShipWarsMatch,TUNING} from '../src/simulation.mjs';
import {FishingExpedition} from '../../fishing/src/simulation.mjs';
import {FishingCompetition} from '../../fishing/src/competition.mjs';
import {coastBlocked,validateCoastalMap} from '../../fishing/src/coastal-map.mjs';
import {coastProfile as profile} from './helpers/mainland.mjs';
test('validated immutable mainland metadata is shared across matches',()=>{
 const map=validateCoastalMap(profile),a=new ShipWarsMatch({coastalMap:map}),b=new FishingExpedition({coastalMap:map});assert.equal(a.map.coast,map);assert.equal(b.map.coast,map);assert.equal(validateCoastalMap(map),map);
});
test('PvP mainland spawns, marine life and respawns use safe coastal water',()=>{
 const w=new ShipWarsMatch({seed:1,coastalMap:profile,bots:false});assert.equal(w.map.id,'mainland');assert.ok(w.coast);assert.ok(Math.hypot(w.ships[0].x-w.ships[1].x,w.ships[0].y-w.ships[1].y)>=45);
 for(const s of w.ships)assert.equal(coastBlocked(profile,s,23),false);for(const c of w.creatures)assert.equal(coastBlocked(profile,c,Math.max(4,c.length/2)),false);
 const s=w.ships[0];s.phase='sinking';s.sinking=TUNING.respawnSeconds;w.stepSinking(s,.1);assert.equal(coastBlocked(profile,s,23),false);assert.equal(s.phase,'sailing');assert.ok(Math.hypot(s.x-profile.ports[0].x,s.y-profile.ports[0].y)<150);
});
test('coast stops hulls and all mounted shot kinds, without leaving dangling harpoon tethers',()=>{
 for(const kind of ['cannon','mortar','harpoon']){
  const w=new ShipWarsMatch({coastalMap:profile,bots:false});w.creatures=[];w.marine.creatures=[];
  const s=w.ships[0];Object.assign(s,{x:242,y:250,heading:0,vx:20,vy:0});w.resolveShipCollision();assert.ok(s.x<240);
  w.projectiles=[{id:'test',kind,team:s.team,x:239,y:250,z:1,vx:60,vy:0,vz:0,age:0,ttl:1,damage:90}];w.stepWeaponProjectiles(.1);assert.equal(w.projectiles.length,0);assert.equal(w.tethers.length,0);
 }
});
test('Fishing mainland is supported outside the private preview and gives competitions separate berths',()=>{
 const voyage=new FishingExpedition({coastalMap:profile});assert.equal(voyage.map.id,'mainland');assert.equal(voyage.ships[0].x,100);
 const w=new FishingCompetition({coastalMap:profile,forcePrototype:true,teams:['a','b','c','d','e']});w.start();assert.equal(w.map.id,'mainland');assert.equal(w.prototype.world,w);
 for(const s of w.allShips){assert.equal(coastBlocked(profile,s,23),false);assert.equal(s.extraction.x,100);assert.equal(s.extraction.name,'Home');}
 for(let i=0;i<w.allShips.length;i++)for(let j=0;j<i;j++)assert.ok(Math.hypot(w.allShips[i].x-w.allShips[j].x,w.allShips[i].y-w.allShips[j].y)>=45);
});
