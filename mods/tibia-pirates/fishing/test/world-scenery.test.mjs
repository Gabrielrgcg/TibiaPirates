import test from 'node:test';
import assert from 'node:assert/strict';
import {validateSceneryDescriptor,validateSceneryIndex,decodeSceneryPlacements,decodeSceneryGeometry,scenerySectors,SCENERY_LIMITS} from '../src/world-scenery.mjs';
const revision='a'.repeat(64),descriptor={filename:'scenery/index.json',revision,files:[{filename:'scenery/index.json',bytes:400},{filename:'scenery/geometry.bin',bytes:108},{filename:'scenery/placements.bin',bytes:8},{filename:'scenery/p0-lit.png',bytes:10},{filename:'scenery/p0-glow.png',bytes:10}]};
function index(){return {version:1,revision,origin:{x:64,y:448},pages:[{lit:'scenery/p0-lit.png',glow:'scenery/p0-glow.png',width:512,height:32}],models:[{id:2767,offset:0,length:108,vertices:3,indices:3,page:0,bounds:[0,0,0,1,2,1]}],sectors:[[0,0,0,8,1]]};}
test('scenery contracts permit only bounded declared immutable binary/image resources',()=>{
 assert.equal(validateSceneryDescriptor(descriptor),descriptor);const value=index();assert.equal(validateSceneryIndex(value),value);
});
test('scenery contracts reject traversal, duplicate resources and oversized geometry',()=>{
 for(const bad of [{...descriptor,filename:'../index.json'},{...descriptor,files:[...descriptor.files,descriptor.files[0]]},{...descriptor,files:[{filename:'scenery/geometry.bin',bytes:SCENERY_LIMITS.geometry+1}]}])assert.throws(()=>validateSceneryDescriptor(bad),/scenery/i);
 const bad=index();bad.models[0].vertices=1000000;assert.throws(()=>validateSceneryIndex(bad),/scenery/i);
});
test('placements preserve source floors, tile positions, model IDs and elevation in bounded sectors',()=>{
 const bytes=new Uint8Array([12,0,24,0,0,0,3,8]),items=decodeSceneryPlacements(bytes,1);assert.deepEqual(items,[{x:12,y:24,model:0,z:3,elevation:8}]);assert.throws(()=>decodeSceneryPlacements(bytes.subarray(1),1),/scenery/i);
 assert.deepEqual(scenerySectors(index(),{x:70,z:-440},64).map(s=>s.slice(0,2)),[[0,0]]);assert.equal(scenerySectors(index(),{x:1000,z:1000},64).length,0);
});
test('decoded shared geometry validates finite buffers and triangle indices before allocation',()=>{
 const bytes=new Uint8Array(108),view=new DataView(bytes.buffer);for(let i=0;i<24;i++)view.setFloat32(i*4,i*.01,true);for(let i=0;i<3;i++)view.setUint32(96+i*4,i,true);const g=decodeSceneryGeometry(bytes,index().models[0]);assert.equal(g.position.length,9);assert.equal(g.normal.length,9);assert.equal(g.uv.length,6);assert.deepEqual([...g.index],[0,1,2]);view.setUint32(96,9,true);assert.throws(()=>decodeSceneryGeometry(bytes,index().models[0]),/scenery/i);view.setUint32(96,0,true);view.setFloat32(0,NaN,true);assert.throws(()=>decodeSceneryGeometry(bytes,index().models[0]),/scenery/i);
});


test('adaptive sectors retain tight spatial selection and reject unsupported sizes or misaligned origins',()=>{
 const value=index();value.sectors=[[0,0,0,8,1,16],[16,0,8,8,1,16]];validateSceneryIndex(value);assert.deepEqual(scenerySectors(value,{x:66,z:-446},1).map(s=>s.slice(0,2)),[[0,0]]);for(const s of [[0,0,0,8,1,8],[1,0,0,8,1,16]])assert.throws(()=>validateSceneryIndex({...index(),sectors:[s]}));
});

test('packed assembly variants reference an existing native identity and their own unique model row',()=>{
 const value=index(),base=value.models[0],variant={...base,offset:108,variant:1};
 value.models.push(variant);assert.equal(validateSceneryIndex(value),value);
 for(const invalid of [{...variant,variant:undefined},{...variant,variant:0},{...variant,id:900}]){
  assert.throws(()=>validateSceneryIndex({...value,models:[base,invalid]}),/scenery/i);
 }
});
