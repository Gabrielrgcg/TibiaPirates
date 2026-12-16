import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {triangleSurface} from '../../naval/src/land-surfaces.mjs';
import {LandGeometry,LandWorld} from '../../naval/src/land-world.mjs';
import {shoreStandard} from '../../naval/src/shore-banks.mjs';
import {exportShoreProfile} from '../../naval/src/shore-profile.mjs';
import {migrateNativeGeometry} from '../native-migration.mjs';

function fixture(){
 const db=new DatabaseSync(':memory:');db.exec("CREATE TABLE world_metadata(key TEXT PRIMARY KEY,value TEXT);INSERT INTO world_metadata VALUES('native-items','old');CREATE TABLE world_objects(data TEXT);INSERT INTO world_objects VALUES('player moved this item');");
 const item={id:'map:bank',type:1293,count:1,point:{x:3.5,y:4.5,z:1.205},source:{floor:7},children:[],bounds:[],solidIds:[],draws:[[0,1]],sceneryKey:'bank',elevation:0};
 const before={version:1,revision:'old',sourceSha256:'source',renderRevision:'render',items:[item]},after=structuredClone(before);after.revision='new';after.items[0].point.z=.705;
 const bank=triangleSurface([[3,4,.705],[4,4,.705],[3,5,.705]],7,'bank',1293),land={geometry:{query:()=>({surfaces:[bank],solids:[]})}};
 return {db,before,after,land,bank};
}

test('geometry migration accepts verified bank anchors and changes only the export marker',()=>{
 const f=fixture();try{const report=migrateNativeGeometry(f.db,f.before,f.after,f.land);assert.equal(report.heights,1);assert.equal(f.db.prepare("SELECT value FROM world_metadata").get().value,'new');assert.equal(f.db.prepare('SELECT data FROM world_objects').get().data,'player moved this item');}finally{f.db.close();}
});

test('geometry migration rejects content, identity, raster and unverified height changes without writing',()=>{
 for(const change of [f=>f.after.items[0].count++,f=>f.after.items[0].id='different',f=>f.after.renderRevision='other',f=>f.after.items[0].point.x++,f=>f.after.items[0].draws=[[0,2]],f=>f.land.geometry.query=()=>({surfaces:[],solids:[]}),f=>f.bank.shore=false,f=>f.bank.r[9]=8,f=>f.bank.r.triangle.forEach(p=>p[2]+=.1),f=>f.bank.r.triangle.forEach(p=>p[0]+=10)]){
  const f=fixture();try{change(f);assert.throws(()=>migrateNativeGeometry(f.db,f.before,f.after,f.land));assert.equal(f.db.prepare('SELECT value FROM world_metadata').get().value,'old');}finally{f.db.close();}
 }
});

test('geometry migration accepts bounds only when they match the authoritative exported solid',()=>{
 const f=fixture();try{f.after.items[0].bounds=[[-.5,-.5,1,1,0,.8]];f.before.items[0].solidIds=f.after.items[0].solidIds=['prop:test'];f.land.geometry.query=()=>({surfaces:[f.bank],solids:[[3,4,1,1,.705,1.505,0,'prop:test']]});const report=migrateNativeGeometry(f.db,f.before,f.after,f.land);assert.equal(report.bounds,1);}finally{f.db.close();}
 const bad=fixture();try{bad.after.items[0].bounds=[[0,0,1,1,0,2]];assert.throws(()=>migrateNativeGeometry(bad.db,bad.before,bad.after,bad.land),/bounds/);assert.equal(bad.db.prepare('SELECT value FROM world_metadata').get().value,'old');}finally{bad.db.close();}
});


test('stationary items on steep authored banks verify geometry without requiring player walkability',()=>{
 const f=fixture(),profile=exportShoreProfile({width:32,inclination:50,seaLevel:0,handles:[[.25,.85],[.75,.15]]}),g=new LandGeometry({version:1,revision:'a'.repeat(64),shoreline:shoreStandard(profile),size:32,width:32,height:32,chunks:[[0,0,0,1]]});
 try{g.install('0:0',{surfaces:[],solids:[],doors:[],banks:[[3,4,7,4644,8]]});f.land=new LandWorld(g);f.after.items[0].point=f.land.floorPoint(f.after.items[0].point,7);assert.equal(f.land.support(f.after.items[0].point),null);assert.equal(migrateNativeGeometry(f.db,f.before,f.after,f.land).heights,1);}finally{g.clear();f.db.close();}
});


test('geometry migration accepts only an exact declared authored-cap lift on the matching source floor',()=>{
 for(const valid of [true,false]){const f=fixture();try{f.before.items[0].source.floor=f.after.items[0].source.floor=6;f.before.items[0].point.z=3.06;f.after.items[0].point.z=3.127;f.land={geometry:{authoredModels:new Set(valid?[919]:[]),query:()=>({surfaces:[],solids:[[3,4,1,1,3,3.127,0,'terrain:7:919']]})}};if(valid)assert.equal(migrateNativeGeometry(f.db,f.before,f.after,f.land).heights,1);else{assert.throws(()=>migrateNativeGeometry(f.db,f.before,f.after,f.land),/height/);assert.equal(f.db.prepare('SELECT value FROM world_metadata').get().value,'old');}}finally{f.db.close();}}
});

function immutableFixture(){
 const f=fixture();f.before.items[0].point.z=1.105;f.after.items[0].point.z=1.205;
 f.land={geometry:{index:{revision:'a'.repeat(64)},query:()=>({surfaces:[{shore:false,r:[3,4,1,1,1.205,0,0,0,0,7]}],solids:[]})},floorPoint:p=>({...p,z:1.205})};
 f.runtimeLand={geometry:{index:{revision:'a'.repeat(64)}},floorPoint:p=>({...p,z:f.before.items[0].point.z})};return f;
}

test('a lowered saved terrain cap must match the same authored solid in both map exports',()=>{
 for(const valid of [true,false]){
  const f=fixture(),floor=6;f.before.items[0].source.floor=f.after.items[0].source.floor=floor;
  f.before.items[0].point.z=3.127;f.after.items[0].point.z=3.061;
  const landAt=(height,id)=>({floorPoint:p=>({...p,z:height}),geometry:{authoredModels:new Set([919]),
   query:()=>({surfaces:[],solids:[[3,4,1,1,3,height,0,'terrain:'+id+':919']]})}});
  try{
   const previousLand=landAt(3.127,7),land=landAt(3.061,valid?7:8);
   if(valid)assert.equal(migrateNativeGeometry(f.db,f.before,f.after,land,{previousLand}).heights,1);
   else assert.throws(()=>migrateNativeGeometry(f.db,f.before,f.after,land,{previousLand}),/Unverified/);
  }finally{f.db.close();}
 }
});
test('explicit immutable-anchor migration verifies small baked GOD offsets against the same raw and live geometry',()=>{
 const f=immutableFixture();try{
  assert.throws(()=>migrateNativeGeometry(f.db,f.before,f.after,f.land),/Unverified/);const report=migrateNativeGeometry(f.db,f.before,f.after,f.land,{runtimeLand:f.runtimeLand});assert.equal(report.unbaked,1);assert.equal(report.heights,1);assert.equal(f.db.prepare('SELECT data FROM world_objects').get().data,'player moved this item');
 }finally{f.db.close();}
});
test('immutable-anchor mode rejects mismatched geometry, slopes, floors, excessive shifts and contents without writing',()=>{
 for(const change of [f=>f.runtimeLand.geometry.index.revision='b'.repeat(64),f=>f.before.items[0].point.z=.9,f=>f.runtimeLand.floorPoint=p=>({...p,z:1.205}),f=>f.land.floorPoint=p=>({...p,z:1.3}),f=>f.land.geometry.query=()=>({surfaces:[{shore:false,r:[3,4,1,1,1.205,0,.1,0,0,7]}],solids:[]}),f=>f.land.geometry.query=()=>({surfaces:[{shore:false,r:[3,4,1,1,1.205,0,0,0,0,8]}],solids:[]}),f=>f.after.items[0].count++]){
  const f=immutableFixture();try{change(f);assert.throws(()=>migrateNativeGeometry(f.db,f.before,f.after,f.land,{runtimeLand:f.runtimeLand}),/Unverified|contents/);assert.equal(f.db.prepare('SELECT value FROM world_metadata').get().value,'old');assert.equal(f.db.prepare('SELECT data FROM world_objects').get().data,'player moved this item');}finally{f.db.close();}
 }
});

test('a native rooftop prop keeps its mapped slab height across a transparent roof texel',async()=>{
 const {landFloorHeight}=await import('../../naval/src/land-surfaces.mjs');
 const {roofCell}=await import('../../naval/src/roof-coverage.mjs');
 const floor=6,p={x:953.5,y:312.5,z:landFloorHeight(floor)},roof=landFloorHeight(floor,true);
 const r=[953,312,1,1,roof,0,0,0,0,floor];
 r.roofCoverage=new Map([[roofCell(953,312,floor),new Array(32).fill(0)]]);
 const world={geometry:{placements:{version:1,entries:{}},query:()=>({surfaces:[{r,itemId:0}],solids:[]})}};
 const point=(p,opts)=>LandWorld.prototype.floorPoint.call(world,p,floor,opts);
 assert.equal(point(p).z,p.z);
 assert.equal(point(p,{nativeItem:true}).z,roof);
 assert.equal(point({...p,x:955},{nativeItem:true}).z,p.z);
});
