import test from 'node:test';
import assert from 'node:assert/strict';
import {actionHudState} from '../src/action-hud-state.mjs';
import {ShipWarsMatch,shipObjects} from '../src/simulation.mjs';
import {componentByRole} from '../src/component-damage.mjs';

function fixture(){const world=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}}),actor=world.join('hud',{team:'azure'}),ship=world.ships[0];world.crew=[actor];return {world,actor,ship};}
function read(f,slot=1){const state=f.world.snapshot();return actionHudState(state,state.ships[0],state.crew.find(a=>a.id===f.actor.id),slot);}
test('interaction panel reports real server reload progress and remaining seconds, then ready',()=>{
 const f=fixture(),station=shipObjects(f.ship).find(o=>o.id==='port-0');f.actor.local={...station.stand};f.actor.stationId=station.id;
 const weapon=f.ship.cannons.find(w=>w.id===station.id);Object.assign(weapon,{loaded:false,reloading:true,reloadProgress:.4,cooldown:2.7});
 let data=read(f);assert.equal(data.interaction.status,'Reloading');assert.equal(data.interaction.progress,.4);assert.equal(data.interaction.value,'2.7s');assert.match(data.interaction.title,/cannon/i);
 weapon.reloading=false;data=read(f);assert.equal(data.interaction.status,'Reload paused');assert.equal(data.interaction.progress,.4);
 weapon.loaded=true;weapon.reloadProgress=1;data=read(f);assert.equal(data.interaction.status,'Loaded · Ready');assert.equal(data.interaction.progress,1);
});
test('hammer progress follows the actual contacted damaged part and never invents work out of reach',()=>{
 const f=fixture(),part=componentByRole(f.ship,'port-0','cannon');part.hp=part.maxHp*.25;f.ship.damageRevision++;f.actor.local={x:part.x,y:part.y+.65};f.actor.facing=-Math.PI/2;f.actor.itemSlot=3;f.actor.hammer={startedAt:0};
 let data=read(f,3);assert.equal(data.interaction.status,'Repairing');assert.equal(data.interaction.progress,.25);assert.equal(data.interaction.value,'25%');assert.match(data.interaction.detail,/supplies/);
 f.ship.supplies=0;data=read(f,3);assert.equal(data.interaction.status,'Out of supplies');assert.equal(data.interaction.progress,.25);
 f.actor.facing=Math.PI/2;data=read(f,3);assert.equal(data.interaction.progress,null);assert.notEqual(data.interaction.status,'Repairing');
});
test('ultimate uses authoritative time for the sweep and cooldown, and never enables during noncombat/death',()=>{
 const f=fixture();f.world.time=100;f.world.natureCall.cooldowns.set('player:hud',280);
 let data=read(f);assert.equal(data.ultimate.remaining,180);assert.equal(data.ultimate.fraction,.5);assert.equal(data.ultimate.canCast,false);assert.equal(data.ultimate.label,'180');
 f.world.time=280;data=read(f);assert.equal(data.ultimate.label,'Ready');assert.equal(data.ultimate.canCast,true);
 f.actor.dead=true;data=read(f);assert.equal(data.ultimate.canCast,false);assert.equal(data.interaction.status,'Respawning');
 f.actor.dead=false;const state=f.world.snapshot();state.campaign={phase:'approach'};assert.equal(actionHudState(state,state.ships[0],state.crew[0],1).ultimate.canCast,false);
});
test('fishing keeps the ultimate unavailable and read-only presentation does not mutate snapshots',()=>{
 const f=fixture(),state=f.world.snapshot();state.mode='fishing';delete state.crew[0].natureCall;const before=JSON.stringify(state),data=actionHudState(state,state.ships[0],state.crew[0],1);
 assert.equal(data.ultimate.supported,false);assert.equal(data.ultimate.canCast,false);assert.equal(data.ultimate.label,'Naval only');assert.equal(JSON.stringify(state),before);
});
test('busy stations show their operator and extraction uses server work progress',()=>{
 const f=fixture(),station=shipObjects(f.ship).find(o=>o.id==='helm');f.actor.local={...station.stand};f.actor.z=station.z;const helper={...f.actor,id:'helper',bot:false,name:'Captain',stationId:'helm'};f.world.crew.push(helper);
 let data=read(f);assert.equal(data.interaction.status,'In use');assert.match(data.interaction.detail,/Captain/);
 f.actor.extraction={targetId:'line',progress:2};f.actor.stationId=null;data=read(f);assert.equal(data.interaction.status,'Removing harpoon');assert.equal(data.interaction.progress,.4);
});
