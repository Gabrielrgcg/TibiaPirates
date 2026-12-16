import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {testWorld} from './helpers/world.mjs';import {WorldMapItems} from '../map-items.mjs';import {ItemGeometry} from '../web/item-geometry.mjs';import {sampleNativeAtlasChunk} from '../../fishing/src/native-atlas.mjs';
import {WorldEncoder} from '../wire.mjs';import {SnapshotDecoder} from '../../naval/src/snapshot-codec.mjs';
import {LandGeometry,LandWorld} from '../../naval/src/land-world.mjs';
import {floorVisibility} from '../../naval/src/floor-visibility.mjs';
import {landFloorHeight} from '../../naval/src/land-surfaces.mjs';
import {backupWorld,restoreWorld} from '../backup.mjs';
import {migrateNativeRenderMetadata} from '../native-migration.mjs';

test('item geometry changes only the named static instance and supplies translated blocking geometry',()=>{
 const fixed=[0,0,1,1,0,1,0,'fixed'],moving=[2,0,1,1,0,1,0,'prop:one'],base={placementEpoch:0,query:()=>({solids:[fixed,moving],surfaces:[],doors:[]})},overlay=new ItemGeometry(base);
 assert.deepEqual(overlay.geometry.query(0,0,5,5).solids,[fixed,moving]);overlay.apply({revision:1,suppressed:['prop:one'],solids:[[4,0,1,1,0,1,0,'moved']]});assert.deepEqual(overlay.geometry.query(0,0,5,5).solids,[fixed,[4,0,1,1,0,1,0,'moved']]);assert.deepEqual(base.query().solids,[fixed,moving]);assert.throws(()=>overlay.apply({revision:2,suppressed:[],solids:[[0,0,-1,1,0,1,0,'bad']]}),/Invalid/);
});
test('P45 command suppression removes one instance without changing the atlas or ordinary sampling',()=>{
 const atlas=new Uint8ClampedArray(64*32*4);for(let i=0;i<32;i++)for(let j=0;j<32;j++){atlas.set([10,20,30,255],(i*64+j)*4);atlas.set([100,110,120,255],(i*64+j+32)*4);}const bytes=new Uint8Array(12),view=new DataView(bytes.buffer);view.setUint16(10,1,true);
 const original=sampleNativeAtlasChunk(atlas,64,bytes,[0,2],256),suppressed=sampleNativeAtlasChunk(atlas,64,bytes,[0,2],256,{skipCommands:new Set([1])});assert.deepEqual([...original.slice(0,4)],[100,110,120,255]);assert.deepEqual([...suppressed.slice(0,4)],[10,20,30,255]);assert.deepEqual(sampleNativeAtlasChunk(atlas,64,bytes,[0,2],256),original);
});
test('native instance removal and partial quest claims survive an online backup and restore',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'pirates-controls-')),f=testWorld({file:join(directory,'world.sqlite')});t.after(async()=>{f.close();await rm(directory,{recursive:true,force:true});});const {world,a,store}=f,p=world.point(a);
 await backupWorld(directory,join(directory,'before-native'));await restoreWorld(join(directory,'before-native'),join(directory,'before-restored'));
 world.atlas.data.nativeItems={version:1,revision:'native-fixture-v1',items:[{id:'map:fixture',type:2384,count:1,movable:true,point:{...p,x:p.x+.5},bounds:[],solidIds:[],draws:[[0,10]],sceneryKey:'fixture'}]};world.nativeItems=new WorldMapItems(world);
 const source=world.nativeItems.get('map:fixture'),encoder=new WorldEncoder(),decoder=new SnapshotDecoder(),before=encoder.encode({...world.nativeItems.snapshot(p),time:0}),first=decoder.receive(before.event,JSON.parse(before.data));world.command(a.id,{action:'transfer-item',uid:source.items[0].uid,count:1,from:{kind:'world',objectId:source.id},to:{kind:'inventory'},sourceRevision:0,destinationRevision:world.character(a.id).inventoryRevision,receipt:'native-pickup'});
 const after=encoder.encode({...world.nativeItems.snapshot(p),time:1}),second=decoder.receive(after.event,JSON.parse(after.data));assert.equal(first.worldItems[0].count,1);assert.equal(second.worldItems[0].count,0);
 assert.equal(world.nativeItems.get(source.id).items.length,0);assert.equal(world.nativeItems.snapshot(p).worldItems.find(i=>i.id===source.id).count,0);assert.equal(world.nativeItems.snapshot({...p,z:p.z+1.3}).worldItems.find(i=>i.id===source.id)?.count,0,'Jumping never reveals the removed static instance');
 const o={id:'persistent-chest',name:'Chest',kind:'native-chest',point:p,rewards:[{type:2148,count:10},{type:2384}]};world.content.objects.push(o);const panel=world.command(a.id,{action:'open-container',location:{kind:'quest',objectId:o.id},receipt:'open-restore-chest'}).container;
 world.command(a.id,{action:'transfer-item',uid:panel.items[0].uid,count:3,from:panel.location,to:{kind:'inventory'},sourceRevision:0,destinationRevision:world.character(a.id).inventoryRevision,receipt:'partial-restore'});
 await backupWorld(directory,join(directory,'backup'));await restoreWorld(join(directory,'backup'),join(directory,'restored'));const {WorldStore}=await import('../store.mjs'),copy=new WorldStore(join(directory,'restored/world.sqlite'));try{assert.equal(copy.object(source.id).items.length,0);assert.equal(copy.object('quest:'+a.id+':'+o.id).items.find(i=>i.type===2148).count,7);assert.equal(copy.character('owner',a.id).items.filter(i=>i.type===2384).length,1);assert(copy.db.prepare('SELECT 1 FROM world_receipts WHERE receipt=?').get('native-pickup'));}finally{copy.close();}
});
test('native furniture moves only to supported unoccupied ground, and incompatible overlays refuse startup',t=>{
 const f=testWorld();t.after(()=>f.close());const {world,a,store}=f,p=world.point(a),type='fixture:table';store.catalogue.items.set(type,{id:type,name:'Movable table',stack:1,weight:100,blockSolid:true,pickupable:false});const e={id:'map:table',type,count:1,movable:true,point:{...p,x:p.x+1},bounds:[[-.3,-.3,.6,.6,0,.75]],solidIds:[],draws:[]};world.atlas.data.nativeItems={version:1,revision:'table-v1',items:[e]};world.nativeItems=new WorldMapItems(world);const source=world.nativeItems.get(e.id),request={action:'transfer-item',uid:source.items[0].uid,count:1,from:{kind:'world',objectId:e.id},sourceRevision:0,destinationRevision:world.character(a.id).inventoryRevision,receipt:'carry-table',to:{kind:'inventory'}};assert.throws(()=>world.command(a.id,request),/ground/);
 assert.throws(()=>world.command(a.id,{...request,receipt:'occupied-table',destinationRevision:0,to:{kind:'ground',point:p}}),/occupied/);assert.equal(world.nativeItems.get(e.id).items.length,1);
 const narrowPoint={...p,x:p.x+1.5},supportMock=t.mock.method(world.land,'support',()=>({r:[narrowPoint.x-.2,narrowPoint.y-.2,.4,.4,p.z-.1,p.z,0,'narrow'],id:'narrow',z:p.z}));assert.throws(()=>world.nativeItems.requirePlacement(source.items[0],{object:{position:narrowPoint}},{object:source}),/footprint/);supportMock.mock.restore();
 const result=world.command(a.id,{...request,receipt:'move-table',destinationRevision:0,to:{kind:'ground',point:{...p,x:p.x+1.5}}});assert.equal(world.nativeItems.get(e.id).items.length,0);assert.equal(store.object(result.objectId).items[0].nativeSource,e.id);assert.equal(store.object(result.objectId).expires,Number.MAX_SAFE_INTEGER);assert(world.nativeItems.overlay.state.solids.length);
 const moved=store.object(result.objectId),surfaceId='item:'+moved.id+':0',top={...moved.position,z:moved.position.z+.75};assert.throws(()=>world.command(a.id,{action:'transfer-item',uid:moved.items[0].uid,count:1,from:{kind:'world',objectId:moved.id},to:{kind:'ground',point:top,surfaceId},sourceRevision:moved.revision,destinationRevision:0,receipt:'self-support'}),/support/);assert.deepEqual(store.object(moved.id).position,moved.position);const knife=world.character(a.id).items.find(i=>i.type===2382);assert(knife);world.command(a.id,{action:'transfer-item',uid:knife.uid,count:1,from:{kind:'inventory'},to:{kind:'ground',point:top,surfaceId},sourceRevision:world.character(a.id).inventoryRevision,destinationRevision:0,receipt:'on-moved-table'});assert.throws(()=>world.nativeItems.requireMovable({...store.object(moved.id),native:e.id},a),/resting/);
 world.atlas.data.nativeItems.revision='table-v2';assert.throws(()=>new WorldMapItems(world),/Migrate/);
});
test('an undefined native item rejects the export before persisting its overlay identity',t=>{const f=testWorld();t.after(()=>f.close());f.world.atlas.data.nativeItems={version:1,revision:'invalid-native',items:[{id:'bad',type:'undefined-map-type',children:[],point:f.world.point(f.a)}]};assert.throws(()=>new WorldMapItems(f.world),/catalogue|Rebuild/);assert.equal(f.store.db.prepare("SELECT value FROM world_metadata WHERE key='native-items'").get(),undefined);});

test('low native supports cannot move while another original item rests on them',t=>{const f=testWorld();t.after(()=>f.close());const {world,store,a}=f,p={...world.point(a),x:world.point(a).x+1},type='fixture:low-support';store.catalogue.items.set(type,{id:type,name:'Low support',stack:1,weight:100,blockSolid:true,pickupable:false});const support={id:'map:low-support',type,movable:true,point:p,source:{x:1,y:1,floor:7,stack:0},bounds:[[-.3,-.3,.6,.6,0,.25]],solidIds:[],draws:[]},above={id:'map:on-support',type:2384,movable:true,point:p,source:{x:1,y:1,floor:7,stack:1},bounds:[],solidIds:[],draws:[]};world.atlas.data.nativeItems={version:1,revision:'low-support-v1',items:[support,above]};world.nativeItems=new WorldMapItems(world);assert.throws(()=>world.nativeItems.requireMovable(world.nativeItems.get(support.id),a),/resting/);const removed=structuredClone(world.nativeItems.get(above.id));removed.items=[];removed.revision=1;store.putObject('map-item',removed);world.nativeItems.invalidate();assert.doesNotThrow(()=>world.nativeItems.requireMovable(world.nativeItems.get(support.id),a));});

test('looting a native container does not move its occupied support',t=>{const f=testWorld();t.after(()=>f.close());const {world,store,a}=f,p=world.point(a),type='fixture:chest';store.catalogue.items.set(type,{id:type,name:'Chest',stack:1,weight:100,container:4,blockSolid:true,pickupable:false});const e={id:'map:occupied-chest',type,movable:true,point:p,bounds:[[-.4,-.4,.8,.8,0,.75]],solidIds:[],draws:[],children:[{type:2384,count:1}]};world.atlas.data.nativeItems={version:1,revision:'occupied-chest-v1',items:[e]};world.nativeItems=new WorldMapItems(world);t.mock.method(world,'point',()=>({...p,z:p.z+.75}));const source=world.nativeItems.get(e.id),root=source.items[0],child=source.items[1];assert.throws(()=>world.nativeItems.requireMovable(source,a),/occupant/);world.command(a.id,{action:'transfer-item',uid:child.uid,count:1,from:{kind:'world',objectId:e.id,parent:root.uid},to:{kind:'inventory'},sourceRevision:0,destinationRevision:world.character(a.id).inventoryRevision,receipt:'loot-occupied-chest'});assert(world.character(a.id).items.some(i=>i.uid===child.uid));assert.equal(world.nativeItems.get(e.id).items[0].uid,root.uid);});

test('ordinary solid player drops retain their dependent items until the support is cleared',t=>{const f=testWorld();t.after(()=>f.close());const {world,store,a}=f,p=world.point(a),type='fixture:solid-drop';store.catalogue.items.set(type,{id:type,name:'Solid drop',stack:1,weight:1,blockSolid:true,pickupable:true});world.update(a,c=>store.addItem(c,type,1));const item=world.character(a.id).items.find(i=>i.type===type),transfer=(uid,from,to,sourceRevision,receipt)=>world.command(a.id,{action:'transfer-item',uid,count:1,from,to,sourceRevision,destinationRevision:0,receipt}),result=transfer(item.uid,{kind:'inventory'},{kind:'ground',point:{...p,x:p.x+1.5}},world.character(a.id).inventoryRevision,'solid-drop'),object=store.object(result.objectId),knife=world.character(a.id).items.find(i=>i.type===2382);transfer(knife.uid,{kind:'inventory'},{kind:'ground',point:{...object.position,z:object.position.z+.75},surfaceId:'item:'+object.id+':0'},world.character(a.id).inventoryRevision,'on-solid-drop');assert.throws(()=>transfer(item.uid,{kind:'world',objectId:object.id},{kind:'ground',point:{...p,y:p.y+1}},object.revision,'move-occupied-drop'),/resting/);assert(store.object(object.id));});

test('render masks survive floor changes and preserve indistinguishable scenery until its last owner moves',t=>{
 const f=testWorld();t.after(()=>f.close());const {world,store,a}=f,p=world.point(a),entries=[0,1].map(stack=>({id:'map:peer:'+stack,type:2384,count:1,movable:true,point:{...p,x:p.x+.5},source:{x:1,y:1,floor:7,stack},solidIds:[],bounds:[],sceneryKey:'shared-placement',draws:[[0,10+stack]]}));
 world.atlas.data.nativeItems={version:1,revision:'peer-fixture',items:entries};world.nativeItems=new WorldMapItems(world);const remove=entry=>{const object=structuredClone(world.nativeItems.get(entry.id));object.items=[];object.revision++;store.putObject('map-item',object);world.nativeItems.invalidate();};
 const initial=world.nativeItems.snapshot(p);assert.strictEqual(world.nativeItems.snapshot({...p,z:p.z+.1}),initial,'Sub-floor height changes reuse the interest snapshot');remove(entries[0]);const one=world.nativeItems.snapshot(p);assert.deepEqual(one.itemMasks.draws,[[0,10]]);assert.deepEqual(one.itemMasks.scenery,[]);assert.equal(one.worldItems.find(i=>i.id===entries[1].id).renderStatic,true);
 remove(entries[1]);const both=world.nativeItems.snapshot({...p,z:p.z+10});assert.deepEqual(both.itemMasks.draws,[[0,10],[0,11]]);assert.deepEqual(both.itemMasks.scenery,['shared-placement']);assert.notEqual(both.itemMasks.key,one.itemMasks.key);assert.equal(JSON.stringify(both).includes('children'),false);
});

test('explicit render-metadata migration retains tombstones and rejects gameplay or identity changes atomically',t=>{
 const f=testWorld();t.after(()=>f.close());const {store,world,a}=f,p=world.point(a),entry={id:'map:migrate',type:2384,count:1,movable:true,point:p,solidIds:[],bounds:[],draws:[[0,1]],sceneryKey:'old'};
 const before={version:1,revision:'before',items:[entry]},after={version:1,revision:'after',items:[{...entry,elevation:.25,sceneryKey:'new'}]};world.atlas.data.nativeItems=before;world.nativeItems=new WorldMapItems(world);const tombstone=structuredClone(world.nativeItems.get(entry.id));tombstone.items=[];tombstone.revision=1;store.putObject('map-item',tombstone);const original=store.db.prepare('SELECT data FROM world_objects WHERE id=?').get(entry.id).data;
 assert.throws(()=>migrateNativeRenderMetadata(store.db,before,{...after,items:[{...after.items[0],count:2}]}),/contents/);assert.equal(store.db.prepare("SELECT value FROM world_metadata WHERE key='native-items'").get().value,'before');migrateNativeRenderMetadata(store.db,before,after);assert.equal(store.db.prepare('SELECT data FROM world_objects WHERE id=?').get(entry.id).data,original);world.atlas.data.nativeItems=after;world.nativeItems=new WorldMapItems(world);assert.equal(world.nativeItems.get(entry.id).items.length,0);assert.throws(()=>migrateNativeRenderMetadata(store.db,before,after),/match/);
});

test('the MMO floor view follows streamed roofs, doors and a moved item on the same tile',()=>{
 const geometry=new LandGeometry({version:1,revision:'a'.repeat(64),size:32,width:32,height:32,chunks:[[0,0,0,1000]]});
 const world=new LandWorld(geometry),overlay=new ItemGeometry(geometry);
 world.geometry=overlay.geometry;
 const point={x:10.5,y:10.5,z:1.205},actor={terrainSupport:'land',groundSurface:{floor:7}};
 const cache={},first=()=>floorVisibility(actor,point,world,cache).first;
 const id='door:9:10:7',roof=[9,10,1,1,landFloorHeight(6),0,0,0,0,6];
 const data={surfaces:[roof],surfaceItems:[42],solids:[[9,10,1,1,1.205,3,1,id]],doors:[[id,9.5,10.5,1.205,0,0,0,51]]};
 assert.equal(first(),0);
 geometry.install('0:0',data);
 world.applyMechanisms({revision:0,surfaces:[]});
 assert.equal(first(),0,'the closed door blocks the covered neighbour');
 world.applyDoors({revision:1,values:[[id,true]]});
 assert.equal(first(),7,'opening the door reveals the covered neighbour');
 world.applyDoors({revision:2,values:[[id,false]]});
 assert.equal(first(),0);
 overlay.apply({revision:1,suppressed:[id],solids:[]});
 assert.equal(first(),7);
 overlay.apply({revision:1,suppressed:[],solids:[]});
 assert.equal(first(),0,'changing interest can restore a blocker under the same item revision');
 world.applyDoors({revision:3,values:[[id,true]]});
 geometry.setPlacements({version:1,entries:{'tile:42':[4,4,0]}});
 assert.equal(first(),0,'moving the roof invalidates coverage');
 geometry.setPlacements({version:1,entries:{}});
 assert.equal(first(),7);
 geometry.remove('0:0');
 assert.equal(first(),0);
 geometry.install('0:0',data);
 assert.equal(first(),7);
 geometry.clear();
 assert.equal(first(),0);
});

test('underground item snapshots omit undisturbed surface art and retain cave loot',t=>{
 const f=testWorld();t.after(()=>f.close());
 const {world,a}=f,p=world.point(a);
 const items=[7,8,9].map(floor=>({id:'map:'+floor,type:2384,point:{...p,z:landFloorHeight(floor)},source:{floor},draws:[],sceneryKey:'item'+floor}));
 world.atlas.data.nativeItems={version:1,revision:'sewer-interest',items};
 const native=new WorldMapItems(world);
 const ids=native.snapshot({...p,z:landFloorHeight(8)}).worldItems.map(item=>item.id);
 assert.deepEqual(ids.sort(),['map:8','map:9']);
 assert.ok(native.snapshot({...p,z:landFloorHeight(7)}).worldItems.some(item=>item.id==='map:7'));
});
test('a balcony snapshot includes fields and map items visible on the street below',t=>{
 const {world,a,close}=testWorld();t.after(close);
 const p=world.point(a),street={x:p.x,y:p.y,z:landFloorHeight(7)},balcony={...street,z:landFloorHeight(5)};
 const field={...street,id:'street-fire',type:'firefield'};
 world.fields.set(field.id,field);
 world.atlas.data.nativeItems={version:1,revision:'balcony',items:[{id:'map:street',type:2384,point:street,source:{floor:7},draws:[]}]};
 world.nativeItems=new WorldMapItems(world);
 const interest=world.presentationInterest(balcony,5),snapshot=world.buildSnapshot(a.id,interest);
 assert(snapshot.fields.some(f=>f.id===field.id));assert(snapshot.worldItems.some(i=>i.id==='map:street'));
});
