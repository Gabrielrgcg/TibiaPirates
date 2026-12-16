import test from 'node:test';
import assert from 'node:assert/strict';
import {repairSites} from '../src/repair-targets.mjs';
import {constructionHull} from '../src/ship-construction.mjs';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {bountyHull} from '../src/bounty-ships.mjs';
import {componentByRole} from '../src/component-damage.mjs';

function fixture(){
 let reads=0;const layout={version:2,...constructionHull(15,7,'two-deck')};
 const components=Array.from({length:100},(_,i)=>new Proxy({id:`part-${i}:cannon`,objectId:`part-${i}`,role:'cannon',x:0,y:0,z:.85,hp:100,maxHp:100},{get(target,key,receiver){if(key==='hp')reads++;return Reflect.get(target,key,receiver);}}));
 return {ship:{classId:'custom',layout,components,hp:100,maxHp:100},reads:()=>reads,reset:()=>{reads=0;}};
}
test('warm repair queries skip healthy components and notice direct same-tick health changes',()=>{
 const f=fixture();repairSites(f.ship);f.reset();
 for(let i=0;i<10;i++)assert.deepEqual(repairSites(f.ship),[]);
 assert.equal(f.reads(),0);
 f.ship.components[80].hp=5;assert.deepEqual(repairSites(f.ship).map(s=>s.componentId),['part-80:cannon']);
 f.ship.components[3].hp=7;assert.deepEqual(repairSites(f.ship).map(s=>s.componentId),['part-3:cannon','part-80:cannon']);
 f.ship.components[80].hp=100;assert.deepEqual(repairSites(f.ship).map(s=>s.componentId),['part-3:cannon']);
 f.ship.components[3].maxHp=200;assert.equal(repairSites(f.ship)[0].progress,7/200);
});
test('health observation retains JSON data, detached clones and frozen component behavior',()=>{
 const f=fixture(),c=f.ship.components[0],before=JSON.stringify(c);repairSites(f.ship);
 assert.equal(JSON.stringify(c),before);const clone=structuredClone({...c});clone.hp=1;assert.equal(c.hp,100);
 Object.freeze(c);assert.throws(()=>{c.hp=1;},TypeError);assert.equal(c.hp,100);
});

test('dense damage restores ordinary health fields and reads subsequent changes live',()=>{
 const f=fixture();repairSites(f.ship);
 for(let n=0;n<20;n++)f.ship.components[n].hp=1;
 assert.equal(repairSites(f.ship).length,20);
 assert.equal(Object.getOwnPropertyDescriptor(f.ship.components[50],'hp').value,100);
 f.ship.components[90].hp=3;assert.equal(repairSites(f.ship).length,21);
 for(const c of f.ship.components)c.hp=100;
 assert.deepEqual(repairSites(f.ship),[]);
});

test('repair bots use the actual flat boss deck height at stern targets',()=>{
 const world=new ShipWarsMatch({bots:true,shipLoadouts:{coral:{layout:bountyHull(5)}}}),ship=world.ships[1],actor=world.crew.find(a=>a.team===ship.team&&a.role==='engineer'),component=componentByRole(ship,'mortar','mortar');
 component.hp=100;actor.local={x:-6,y:0};actor.stationId=null;const hp=component.hp;
 world.repairBotStep(actor,ship,.1);assert.ok(component.hp>hp);
});
