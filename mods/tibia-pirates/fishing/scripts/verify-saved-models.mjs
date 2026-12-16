import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {assemblyScenerySource} from './scenery-library.mjs';
import {validateSceneryIndex,decodeSceneryGeometry} from '../src/world-scenery.mjs';
import {loadCatalogueLand} from '../../world/scripts/build-data.mjs';
import {migrateNativeGeometry} from '../../world/native-migration.mjs';

const directory=resolve(process.argv[2]??'assets/map/mainland'),editorRoot=resolve(process.env.MODEL_EDITOR_ROOT??'../ModelEditor'),receipt=JSON.parse(await readFile(join(directory,'model-refresh.json'))),index=validateSceneryIndex(JSON.parse(await readFile(join(directory,'scenery/index.json')))),source=JSON.parse(await readFile(join(directory,'scenery-source.json'))),settings=JSON.parse(await readFile(join(editorRoot,'.local/settings.json'))),bytes=await readFile(join(directory,'scenery/geometry.bin'));
const {bakeSceneryModel}=await import(pathToFileURL(join(editorRoot,'core/world-scenery.mjs')).href);
for(const [file,expected]of receipt.editorInputs)assert.equal(createHash('sha256').update(await readFile(file)).digest('hex'),expected,'Saved input changed: '+file);
const verified=[],entries=new Map(settings.library.map(e=>[e.id,e])),items=new Map(source.items.map(i=>[i.id,i]));
function verifyMesh(packed,model,native,{compareTriangles=false}={}){
 const actual=decodeSceneryGeometry(bytes.subarray(packed.offset,packed.offset+packed.length),packed);
 const expected=bakeSceneryModel(model,native,images=>images.map(i=>({page:0,pageWidth:1024,x:1,y:1,width:i.width,height:i.height})));
 if(compareTriangles){
  // Atlas UVs are part of the vertex deduplication key. The ordered triangles are invariant.
  assert.equal(actual.index.length,expected.indices.length,'Saved triangle count: '+packed.id);
  for(let i=0;i<actual.index.length;i++)for(let axis=0;axis<3;axis++){
   const a=actual.index[i]*3+axis,b=expected.indices[i]*3+axis;
   assert.equal(actual.position[a],Math.fround(expected.positions[b]),'Saved triangle position: '+packed.id);
   assert.equal(actual.normal[a],Math.fround(expected.normals[b]),'Saved triangle normal: '+packed.id);
  }
 }else{
  assert.deepEqual(actual.position,new Float32Array(expected.positions),'Saved mesh positions: '+packed.id);
  assert.deepEqual(actual.normal,new Float32Array(expected.normals),'Saved mesh normals: '+packed.id);
  assert.deepEqual(actual.index,new Uint32Array(expected.indices),'Saved mesh triangles: '+packed.id);
 }
 assert.deepEqual(packed.bounds,expected.bounds);
}
for(const [id,count]of receipt.authoredModels){
 const model=JSON.parse(await readFile(entries.get('world-item-'+id).model)),packed=index.models.find(m=>m.id===id);
 assert.equal(packed.placementKind,'tile');verifyMesh(packed,model,items.get(id));
 verified.push({id,count,vertices:packed.vertices,bounds:packed.bounds});
}
const report=JSON.parse(await readFile(join(directory,'scenery/export-report.json'))),variants=report.assemblyVariants??[];
assert.deepEqual(variants.map(v=>v[0]),index.models.filter(m=>m.variant!==undefined).map(m=>m.variant));
for(const [row,id,key,sha] of variants){
 const [master,x,y]=key.split(':'),file=await readFile(entries.get(master).model),packed=index.models[row];
 assert.equal(packed.id,id);assert.equal(createHash('sha256').update(file).digest('hex'),sha);
 const model=JSON.parse(file),assembly=model.spriteAssembly;
 const member=[assembly.members,...assembly.equivalentLayouts??[]].flat().find(m=>m.itemId===id&&m.x===Number(x)&&m.y===Number(y));
 assert.ok(member,'Native piece missing from saved assembly '+key);
 const clip=assemblyScenerySource(model,items.get(id),member);
 verifyMesh(packed,clip.model,clip.source,{compareTriangles:true});
}
let migration;
if(process.argv[3]){
 const oldFile=resolve(process.argv[3]),oldDirectory=dirname(oldFile);
 const before=JSON.parse(await readFile(oldFile)),after=JSON.parse(await readFile(join(directory,'world-catalogue.json')));
 const previousLand=existsSync(join(oldDirectory,'profile.json'))?loadCatalogueLand(oldDirectory):null;
 const db=new DatabaseSync(':memory:');
 try{
  db.exec('CREATE TABLE world_metadata(key TEXT PRIMARY KEY,value TEXT)');
  db.prepare('INSERT INTO world_metadata VALUES(?,?)').run('native-items',before.nativeItems.revision);
  migration=migrateNativeGeometry(db,before.nativeItems,after.nativeItems,loadCatalogueLand(directory),{previousLand});
 }finally{db.close();}
}
console.log(JSON.stringify({verified,assemblyVariants:variants.length,editorInputs:receipt.editorInputs.length,models:index.models.length,sectors:index.sectors.length,...(migration?{migration}:{})}));
