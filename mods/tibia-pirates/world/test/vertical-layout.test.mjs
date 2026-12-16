import test from 'node:test';
import assert from 'node:assert/strict';
import {WorldStore} from '../store.mjs';
import {migrateVerticalLayout} from '../vertical-layout.mjs';
import {LandGeometry,LandWorld} from '../../naval/src/land-world.mjs';
import {landFloorHeight} from '../../naval/src/land-surfaces.mjs';

function setup(){
 const store=new WorldStore(),geometry=new LandGeometry({version:1,revision:'a'.repeat(64),width:64,height:64,size:32,chunks:[[0,0,0,1]]});
 geometry.install('0:0',{surfaces:[[8,8,4,4,landFloorHeight(8),0,0,0,0,8],[20,8,4,4,landFloorHeight(9),0,0,0,0,9],[8,8,4,4,landFloorHeight(6,true),.4,.4,.4,.4,6]],solids:[],doors:[]});
 store.db.exec("CREATE TABLE IF NOT EXISTS world_metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL); INSERT OR REPLACE INTO world_metadata VALUES('vertical-layout','1');");
 return {store,land:new LandWorld(geometry)};
}

test('vertical save migration preserves floors, roof offsets, ownership, inventory, receipts and ships exactly once',()=>{
 const {store,land}=setup();try{
  const a=store.createCharacter('land-owner',{name:'Legacy Below',sex:'male'}),b=store.createCharacter('ship-owner',{name:'Deck Sailor',sex:'male'}),c=store.createCharacter('roof-owner',{name:'Roof Sailor',sex:'male'});
  store.change('land-owner',a.id,d=>{d.position={x:10,y:10,z:1.205-1.75};d.experience=321;store.addGold(d,56);});
  store.transact('land-owner',a.id,'saved-receipt',{operation:1},()=>({ok:true}));
  store.change('ship-owner',b.id,d=>{d.position={x:10,y:10,z:.85};d.support={kind:'ship',shipId:'owned-boat',local:{x:1,y:2,z:.85}};});
  store.change('roof-owner',c.id,d=>{d.position={x:10,y:10,z:1.205+1.75+.09+.4};});
  store.putObject('corpse',{id:'ground-corpse',owner:a.id,position:{x:21,y:10,z:1.205-3.5},items:[],expires:99999});
  store.putObject('corpse',{id:'salvage:owned-boat:0',owner:b.id,position:{x:20,y:10,z:0},items:[],expires:99999});
  const items=JSON.stringify(store.character('land-owner',a.id).items);
  migrateVerticalLayout(store,land);
  assert.equal(store.character('land-owner',a.id).position.z,landFloorHeight(8));
  assert(Math.abs(store.character('roof-owner',c.id).position.z-landFloorHeight(6,true)-.4)<1e-6);
  assert.equal(store.character('ship-owner',b.id).position.z,.85);assert.equal(store.character('ship-owner',b.id).support.shipId,'owned-boat');
  assert.equal(store.object('ground-corpse').position.z,landFloorHeight(9));assert.equal(store.object('salvage:owned-boat:0').position.z,0);
  assert.equal(store.character('land-owner',a.id).experience,321);assert.equal(store.gold(store.character('land-owner',a.id)),56);assert.equal(JSON.stringify(store.character('land-owner',a.id).items),items);
  assert.equal(store.db.prepare('SELECT COUNT(*) n FROM world_receipts').get().n,1);assert.throws(()=>store.character('intruder',a.id),/own|found/i);
  const saved=JSON.stringify(store.character('land-owner',a.id));assert.equal(migrateVerticalLayout(store,land),false);assert.equal(JSON.stringify(store.character('land-owner',a.id)),saved);
 }finally{store.close();}
});

test('unknown future layouts refuse migration and preserve the original save',()=>{
 const {store,land}=setup();try{store.db.prepare("UPDATE world_metadata SET value='999' WHERE key='vertical-layout'").run();assert.throws(()=>migrateVerticalLayout(store,land),/layout/i);assert.equal(store.db.prepare("SELECT value FROM world_metadata WHERE key='vertical-layout'").get().value,'999');}finally{store.close();}
});
