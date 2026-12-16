import test from 'node:test';
import assert from 'node:assert/strict';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {repairSites,repairPlacementStats} from '../src/repair-targets.mjs';
import {componentByRole} from '../src/component-damage.mjs';
import {constructionHull} from '../src/ship-construction.mjs';

const fixture=()=>{const world=new ShipWarsMatch({bots:false}),ship=world.ships[0];return {world,ship};};
test('HP, progress and root motion reuse placements, while ordinary snapshots own their stands',()=>{
 const {world,ship}=fixture(),gun=componentByRole(ship,'port-0','cannon');gun.hp=1;ship.hp--;
 repairSites(ship);const before=repairPlacementStats(ship).builds;
 for(let n=0;n<10;n++){gun.hp++;ship.hp--;ship.damageRevision++;ship.repairRevision++;ship.x++;ship.heading+=.1;
  assert.equal(repairSites(ship).find(t=>t.componentId===gun.id).progress,gun.hp/gun.maxHp);
 }
 assert.equal(repairPlacementStats(ship).builds,before);
 const snapshot=world.snapshot(),site=snapshot.ships[0].repairSites.find(t=>t.componentId===gun.id);
 const x=site.stand.x;site.stand.x=999;site.progress=0;
 assert.equal(repairSites(ship).find(t=>t.componentId===gun.id).stand.x,x);
 assert.equal(world.snapshot().ships[0].repairSites.find(t=>t.componentId===gun.id).stand.x,x);
 const hullX=ship.repairHullSites[0].x;snapshot.ships[0].repairHullSites[0].x=999;
 assert.equal(ship.repairHullSites[0].x,hullX);
});
test('same-tick parent restoration, completion and supplies are observed immediately',()=>{
 const {world,ship}=fixture(),mast=componentByRole(ship,'rigging','mast'),sail=componentByRole(ship,'rigging','sail');
 mast.hp=mast.maxHp-1;mast.destroyed=true;sail.hp=0;sail.destroyed=true;
 assert.ok(!repairSites(ship).some(t=>t.componentId===sail.id));
 world.repairShip(ship,1,world.crew.find(a=>a.team===ship.team),repairSites(ship).find(t=>t.componentId===mast.id));
 assert.ok(!repairSites(ship).some(t=>t.componentId===mast.id));
 assert.ok(repairSites(ship).some(t=>t.componentId===sail.id));
 const bot=world.crew.find(a=>a.role==='engineer'&&a.team===ship.team);ship.supplies=0;
 world.repairBotStep(bot,ship,.1);assert.equal(bot.repair,null);
});
test('failed stands persist across health changes; holes, poses and refits invalidate dependencies',()=>{
 const hull=constructionHull(15,7,'two-deck'),ship={classId:'custom',layout:{version:2,...hull},deckRevision:0,
  components:[{id:'a:gun',objectId:'a',role:'cannon',x:1,y:1,z:4,hp:1,maxHp:100,rotation:0}],deckHoles:[],hp:100,maxHp:100};
 assert.equal(repairSites(ship)[0].stand.z,4);
 ship.deckHoles=[{x:1,y:1,z:4,progress:0}];ship.deckRevision++;
 assert.ok(!repairSites(ship).some(t=>t.componentId==='a:gun'));
 assert.ok(repairSites(ship).some(t=>t.repairKind==='deck'));
 ship.deckHoles=[];ship.deckRevision++;assert.equal(repairSites(ship)[0].stand.z,4);
 ship.components[0].z=9;assert.equal(repairSites(ship).length,0);
 const misses=repairPlacementStats(ship).builds;ship.components[0].hp++;
 assert.equal(repairSites(ship).length,0);assert.equal(repairPlacementStats(ship).builds,misses);
 ship.components[0].z=.85;assert.equal(repairSites(ship)[0].stand.z,.85);
 ship.components=[{...ship.components[0],id:'b:gun',objectId:'b'}];
 assert.equal(repairSites(ship)[0].id,'repair:b:gun');
});
test('stacked equipment and floor-specific holes retain distinct repair support',()=>{
 const hull=constructionHull(15,7,'two-deck'),ship={classId:'custom',layout:{version:2,...hull},components:[],hp:100,maxHp:100,deckHoles:[]};
 for(const [id,z]of [['lower',.85],['upper',4]])ship.components.push({id:id+':gun',objectId:id,role:'cannon',x:1,y:1,z,hp:0,maxHp:100});
 assert.deepEqual(repairSites(ship).map(t=>[t.id,t.stand.z]),[['repair:lower:gun',.85],['repair:upper:gun',4]]);
 ship.deckHoles=[{x:1,y:1,z:4,progress:.2}];
 assert.deepEqual(repairSites(ship).filter(t=>t.componentId).map(t=>t.id),['repair:lower:gun']);
 ship.deckHoles[0].progress=.7;assert.equal(repairSites(ship).find(t=>t.repairKind==='deck').progress,.7);
 ship.deckHoles=[];assert.equal(repairSites(ship).filter(t=>t.componentId).length,2);
});
test('ships sharing hull geometry keep independent layout revisions without cache churn',()=>{
 const hull=constructionHull(15,7,'two-deck'),base={classId:'custom',layout:{version:2,...hull},hp:100,maxHp:100};
 const a={...base,hardwareRevision:'a',components:[{id:'a:gun',role:'cannon',objectId:'a',x:1,y:1,z:4,hp:1,maxHp:100}]};
 const b={...base,hardwareRevision:'b',components:[{id:'b:gun',role:'cannon',objectId:'b',x:2,y:1,z:4,hp:1,maxHp:100}]};
 repairSites(a);repairSites(b);const misses=repairPlacementStats(a).builds;
 for(let n=0;n<5;n++){a.components[0].hp++;repairSites(a);repairSites(b);}
 assert.equal(repairPlacementStats(a).builds,misses);
 assert.equal(repairSites(a)[0].objectId,'a');assert.equal(repairSites(b)[0].objectId,'b');
});
