import test from 'node:test';
import assert from 'node:assert/strict';
import {ShipWarsMatch,objectById,localToWorld} from '../src/simulation.mjs';
import {defaultLayout} from '../src/ship-classes.mjs';
import {validateLayout,includedUnlocks} from '../src/fitting-rules.mjs';
import {projectileLaunch} from '../src/weapon-ballistics.mjs';
import {advanceBallistic} from '../src/ballistics.mjs';

test('new heavy presets include one accessible mortar and old saved layouts remain valid',()=>{
 for(const id of ['caravel','galleon']){const l=defaultLayout(id),owned=[...includedUnlocks(),'cannon-small',id];assert.equal(l.fittings.filter(f=>f.model==='pirate-heavy-mortar').length,1);assert.equal(validateLayout(l,owned).ok,true);l.fittings=l.fittings.filter(f=>f.model!=='pirate-heavy-mortar');assert.equal(validateLayout(l,owned).ok,true);}
 assert.equal(defaultLayout('wooden-boat').fittings.some(f=>f.model==='pirate-heavy-mortar'),false);
});
test('mortar launches from the muzzle on a high arc and arrives exactly at cursor height',()=>{
 const w=new ShipWarsMatch({bots:false}),s=w.ships[0],gun=s.mortars[0];assert.ok(gun);
 s.vx=3;s.turnRate=.2;const target={x:s.x+40,y:s.y+10,z:2};
 const shot=projectileLaunch(w,s,gun,'mortar',{aimX:target.x,aimY:target.y,aimZ:target.z});
 const end=advanceBallistic(shot,gun.aim.flightTime);assert.ok(Math.hypot(end.x-target.x,end.y-target.y,end.z-target.z)<.01);assert.ok(gun.pitch>1);
});
test('mortar firing is station gated, consumes ammunition and uses a twelve second reload',()=>{
 const w=new ShipWarsMatch({bots:false}),s=w.ships[0],a=w.join('p',{team:'azure'}),gun=s.mortars[0],o=objectById(gun.id,s);
 assert.equal(w.fireMortar(s,gun,a),false);a.local={...o.stand};assert.ok(w.interact('p',gun.id));
 a.input={aimX:s.x+40,aimY:s.y,aimZ:0};assert.ok(w.fireMortar(s,gun,a));assert.equal(gun.loaded,false);assert.equal(gun.cooldown,12);
 assert.equal(w.fireMortar(s,gun,a),false);assert.equal(w.projectiles.at(-1).kind,'mortar');
 w.beginReload(s,a);w.reloadWeapon(s,gun,a,6,true);assert.equal(gun.reloadProgress,.5);
});
test('descending mortar breaks enemy floor and cannot damage friendly decks',()=>{
 const w=new ShipWarsMatch({bots:false}),s=w.ships[1],p=localToWorld(s,{x:0,y:0});
 w.mortarExplosion({...p,z:.85},s.team,{x:0,y:0});assert.equal(s.deckHoles?.length??0,0);
 w.mortarExplosion({...p,z:.85},'azure',{x:0,y:0});assert.ok(s.deckHoles.length>0);assert.equal(w.effects.filter(e=>e.kind==='splash').length,1);assert.equal(w.effects.find(e=>e.kind==='splash').style,'deck-breach');
});
test('a real descending mortar opens the earliest enemy floor once; water entry splashes once and expiry stays silent',()=>{
 const w=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}}),s=w.ships[1],p=localToWorld(s,{x:0,y:0});
 w.projectiles=[{id:'drop',kind:'mortar',team:'azure',...p,z:3,vz:-20,vx:0,vy:0,age:0,ttl:5,damage:180}];w.stepWeaponProjectiles(.2);
 assert.ok(s.deckHoles.length);assert.equal(s.hp,1020);assert.equal(w.projectiles.length,0);
 w.effects=[];w.projectiles=[{id:'water',kind:'mortar',team:'azure',x:10,y:10,z:.05,vz:-5,vx:0,vy:0,age:0,ttl:5,damage:180}];w.stepWeaponProjectiles(.1);assert.equal(w.effects.filter(e=>e.kind==='splash').length,1);
 w.effects=[];w.projectiles=[{id:'expiry',kind:'mortar',team:'azure',x:10,y:10,z:20,vz:0,vx:0,vy:0,age:.99,ttl:1,damage:180}];w.stepWeaponProjectiles(.1);assert.equal(w.effects.length,0);
});
