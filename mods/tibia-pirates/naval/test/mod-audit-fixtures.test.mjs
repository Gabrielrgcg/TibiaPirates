import test from 'node:test';
import assert from 'node:assert/strict';
import {navalFixture,protect,configureStress,commonSnapshot} from '../scripts/mod-audit-fixtures.mjs';
import {validateAuditView} from '../scripts/performance-audit.mjs';

test('private stress protection preserves normal HP and blocks death rather than inflating derived stats',()=>{
 const world=navalFixture('calm-2'),actor=world.crew[0],ship=world.ships[0];
 const hp=actor.hp,maxHp=actor.maxHp,hull=ship.hp;
 protect(world);
 assert.equal(actor.hp,hp);assert.equal(actor.maxHp,maxHp);
 world.damageActor(actor,1e9,'other-team');world.damage(ship,1e9,'other-team');
 assert.equal(actor.dead,false);assert.equal(actor.hp,hp);assert.equal(ship.hp,hull);assert.equal(ship.phase,'sailing');
});

test('camera comparisons reject automatic cinematic switches and changing campaign phases',()=>{
 assert.throws(()=>validateAuditView({camera:'p45',cameraModes:{p45:40,third:50},campaignPhases:{combat:40,'boss-defeat':50}},'combat'),/camera/i);
 assert.throws(()=>validateAuditView({camera:'p45',cameraModes:{p45:90},campaignPhases:{combat:40,'boss-defeat':50}},'combat'),/phase/i);
 assert.doesNotThrow(()=>validateAuditView({camera:'p45',cameraModes:{p45:90},campaignPhases:{combat:90}},'combat'));
});

test('private projectile stress stays near its ship instead of drifting out of the tested view',()=>{
 const world=navalFixture('turning-combat-3'),maintain=configureStress(world,'turning-combat-3','naval');maintain(0);
 assert.equal(world.projectiles.length,120);
 world.projectiles[0].x+=1000;world.projectiles[0].y-=1000;maintain(1/30);
 assert.ok(world.projectiles.every(p=>Math.hypot(p.x-world.ships[0].x,p.y-world.ships[0].y)<20));
 assert.ok(world.projectiles.every(p=>p.z===4&&p.vz===0));
 assert.equal(new Set(world.projectiles.map(p=>p.id)).size,120);
});

test('common-scene crew controls keep the ship and effect workload while changing only actors',()=>{
 const one=commonSnapshot({crewCount:1}),idle=commonSnapshot({moving:false});
 assert.equal(one.crew.length,1);assert.equal(one.ships.length,3);assert.equal(one.projectiles.length,120);assert.equal(one.effects.length,24);
 assert.equal(idle.crew.length,15);assert.ok(idle.crew.every(a=>a.moving===false));
 assert.throws(()=>commonSnapshot({crewCount:0}),/crew/i);
});
