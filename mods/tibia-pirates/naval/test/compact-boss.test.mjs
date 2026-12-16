import test from 'node:test';
import assert from 'node:assert/strict';
import {BountyCampaign} from '../src/bounty-campaign.mjs';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
import {SHIP_DESIGNS} from '../src/bounty-ships.mjs';
import {shipObjects,createCaravelBlueprint} from '../src/naval-core.mjs';
import {shipClass} from '../src/ship-classes.mjs';
import {walkable,planDeckPath} from '../src/navigation.mjs';
import {footprintsOverlap} from '../src/deck-collision.mjs';
import {canReachObject} from '../src/interaction.mjs';
import {hydrateSnapshot} from '../src/snapshot-codec.mjs';
import {defaultLayout} from '../src/ship-classes.mjs';
import {validateLayout,catalog} from '../src/fitting-rules.mjs';

const sizes=[[7,3],[9,3],[11,5],[11,7],[13,5],[15,7]];
test('renderer bootstrap can still prepare the default ship without a snapshot',()=>{assert.ok(createCaravelBlueprint().length>0);});
test('all boss hulls use the accepted compact dimensions',()=>{
 assert.deepEqual(SHIP_DESIGNS.map(d=>[d.length,d.beam]),sizes);
});
for(let index=0;index<6;index++)test(`boss ${index+1} fitting stands are on deck and mutually reachable`,()=>{
 const store=new BountyStore();try{
  const world=new BountyCampaign({store,index}),ship=world.ships[1],objects=shipObjects(ship),helm=objects.find(o=>o.id==='helm');
  assert.deepEqual([shipClass(ship).length,shipClass(ship).beam],sizes[index]);
  for(const object of objects.filter(o=>o.kind!=='decoration')){
   assert.ok(walkable(object.stand,objects,ship),`${object.id}: ${JSON.stringify(object.stand)}`);
   assert.ok(canReachObject({local:object.stand,z:object.z},object,ship),object.id+' is in interaction range');
   const path=planDeckPath(helm.stand,object.stand,objects,ship);
   assert.ok(path.length||Math.hypot(object.stand.x-helm.stand.x,object.stand.y-helm.stand.y)<.01,object.id+' is reachable from helm');
  }
  const solids=objects.filter(o=>o.kind!=='decoration');
  for(let a=0;a<solids.length;a++)for(let b=a+1;b<solids.length;b++)assert.ok(!footprintsOverlap(solids[a],solids[b],0),`${solids[a].id}/${solids[b].id} overlap`);
  if(index===5)assert.equal(ship.sails.length,3);
  const received=hydrateSnapshot(world.snapshot()).ships.find(s=>s.id===ship.id);
  assert.deepEqual(shipObjects(received).map(o=>[o.id,o.stand]),objects.map(o=>[o.id,o.stand]));
 }finally{store.close();}
});

test('player loadout validation discards client-supplied station stands',()=>{
 const layout=defaultLayout();layout.fittings[0].stand={x:1000,y:1000};layout.oarX=1000;
 const result=validateLayout(layout,[...catalog.items.map(i=>i.id),...catalog.classes.map(c=>c.id)]);assert.equal(result.ok,true);assert.equal(result.layout.fittings[0].stand,undefined);assert.equal(result.layout.oarX,undefined);
});

test('a bot near its standing point keeps approaching until the station is in range',()=>{
 const world=new ShipWarsMatch({bots:true}),ship=world.ships[0],actor=world.crew.find(a=>a.team===ship.team&&a.role==='port'),object=shipObjects(ship).find(o=>o.id==='port-0');
 actor.stationId=null;actor.local={x:object.stand.x,y:object.stand.y+.14};
 assert.equal(canReachObject(actor,object,ship),false);
 for(let n=0;n<30&&!actor.stationId;n++){world.time+=1/30;world.crewStep(actor,ship,1/30);}
 assert.equal(actor.stationId,object.id);
});
