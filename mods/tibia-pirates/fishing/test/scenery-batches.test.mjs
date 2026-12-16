import test from 'node:test';import assert from 'node:assert/strict';
import * as THREE from '../../naval/vendor/three/three.module.min.js';
import {SceneryBatches} from '../src/scenery-batches.mjs';

test('retiring the final geometry does not upload unchanged surviving buffers',()=>{
 const batches=new SceneryBatches(new THREE.Scene()),geometry=new THREE.BoxGeometry(),material=new THREE.MeshLambertMaterial(),group=id=>({key:String(id),signature:String(id),model:id,page:0,geometry,material,items:[{x:id,y:0,z:0}]});
 try{batches.update([group(1),group(2)]);const mesh=batches.pages.get(0),attributes=[...Object.values(mesh.geometry.attributes),mesh.geometry.index];for(const attribute of attributes)attribute.clearUpdateRanges();const versions=attributes.map(a=>a.version);batches.update([group(1)]);assert.deepEqual(attributes.map(a=>a.version),versions);assert.equal(mesh.instanceCount,1);}finally{batches.dispose();geometry.dispose();material.dispose();}
});

test('retiring a model uploads compacted geometry before surviving instances draw',()=>{
 const batches=new SceneryBatches(new THREE.Scene()),red=new THREE.BoxGeometry(),green=new THREE.BoxGeometry(1,2,1),material=new THREE.MeshBasicMaterial({vertexColors:true});
 for(const [g,color]of [[red,[1,0,0]],[green,[0,1,0]]]){const data=new Float32Array(g.attributes.position.count*3);for(let i=0;i<data.length;i+=3)data.set(color,i);g.setAttribute('color',new THREE.BufferAttribute(data,3));}
 const group=(id,g)=>({key:String(id),signature:String(id),page:0,model:id,geometry:g,material,items:[{x:id*4,y:0,z:0}]});
 try{
  batches.update([group(1,red),group(2,green)]);const mesh=batches.pages.get(0),colors=mesh.geometry.attributes.color,index=mesh.geometry.index,oldColorVersion=colors.version,oldIndexVersion=index.version;
  const before=mesh.getGeometryRangeAt(mesh.userData.models.get(2).id);assert(before.vertexStart>0);
  batches.update([group(2,green)]);const after=mesh.getGeometryRangeAt(mesh.userData.models.get(2).id);assert.equal(after.vertexStart,0);assert.equal(colors.getY(0),1,'CPU geometry correctly contains the surviving green model');
  assert(colors.version>oldColorVersion,'GPU must upload moved vertex attributes instead of drawing the retired red model');assert(index.version>oldIndexVersion,'GPU must upload rebased indices');
 }finally{batches.dispose();red.dispose();green.dispose();material.dispose();}
});
test('different scenery models share one page draw while retaining exact instance transforms',()=>{
 const scene=new THREE.Scene(),batches=new SceneryBatches(scene),g=new THREE.BoxGeometry(),m=new THREE.MeshLambertMaterial(),a={key:'a',signature:'a1',page:0,model:1,geometry:g,material:m,items:[{x:20,y:3,z:-5},{x:21,y:4,z:-6}]},b={...a,key:'b',model:2,signature:'b1',items:[{x:22,y:5,z:-7}]};
 try{batches.update([a,b]);assert.equal(batches.chunks.length,1);const mesh=batches.chunks[0];assert(mesh.isBatchedMesh);assert.equal(mesh.instanceCount,3);const matrix=new THREE.Matrix4();mesh.getMatrixAt(2,matrix);assert.deepEqual(matrix.elements.slice(12,15),[22,5,-7]);assert(batches.has('a','a1'));batches.update([a,b]);assert.equal(batches.chunks[0],mesh);assert(mesh.boundingBox.containsPoint(new THREE.Vector3(22,5,-7)));batches.update([]);assert.equal(scene.children.length,0);}finally{batches.dispose();g.dispose();m.dispose();}
});
test('queued page replacements preserve common models instead of blanking a whole page',()=>{
 const scene=new THREE.Scene(),batches=new SceneryBatches(scene),g=new THREE.BoxGeometry(),m=new THREE.MeshLambertMaterial(),a={key:'a',signature:'a1',page:0,model:1,geometry:g,material:m,items:[{x:0,y:0,z:0}]},b={...a,key:'b',page:1};
 try{batches.update([a,b]);batches.update([a,b]);assert.equal(batches.chunks.length,2);const old=batches.pages.get(1);batches.update([a,{...a,key:'new-a',model:2},b,{...b,key:'new-b',model:2}]);assert(batches.pages.has(1),'a page deferred by the build budget must keep its common instances');assert.equal(batches.pages.get(1),old);batches.update([]);}finally{batches.dispose();g.dispose();m.dispose();}
});
test('moving the visible set reuses model buffers and updates instances in place',()=>{
 const batches=new SceneryBatches(new THREE.Scene()),g=new THREE.BoxGeometry(),m=new THREE.MeshLambertMaterial(),a={key:'a',signature:'1',page:0,model:1,geometry:g,material:m,items:[{x:0,y:0,z:0},{x:1,y:0,z:0}]};
 try{batches.update([a]);const mesh=batches.chunks[0],geometry=mesh.geometry;batches.update([{...a,signature:'2',items:[{x:1,y:0,z:0},{x:2,y:0,z:0}]}]);assert.equal(batches.chunks[0],mesh);assert.equal(mesh.geometry,geometry);assert(batches.has('a','2'));assert.equal(mesh.instanceCount,2);}finally{batches.dispose();g.dispose();m.dispose();}
});
test('streaming another model grows the existing page within its geometry budget',()=>{
 const batches=new SceneryBatches(new THREE.Scene(),{byteBudget:12000}),g=new THREE.BoxGeometry(),m=new THREE.MeshLambertMaterial(),a={key:'a',signature:'1',page:0,model:1,geometry:g,material:m,items:[{x:0,y:0,z:0}]};
 try{batches.update([a]);const mesh=batches.chunks[0];batches.update([a,{...a,key:'b',model:2}]);assert.equal(batches.chunks[0],mesh,'a new model must not recreate every existing instance');assert.equal(mesh.instanceCount,2);assert(batches.bytes<=12000);assert.equal(batches.builds,1);}finally{batches.dispose();g.dispose();m.dispose();}
});

test('model churn compacts page buffers and preserves surviving instance transforms',()=>{
 const batches=new SceneryBatches(new THREE.Scene(),{byteBudget:12000}),g=new THREE.BoxGeometry(),m=new THREE.MeshLambertMaterial(),group=id=>({key:String(id),signature:String(id),page:0,model:id,geometry:g,material:m,items:[{x:id,y:2,z:-id}]});
 try{batches.update([group(1),group(2)]);const mesh=batches.chunks[0];for(let id=3;id<40;id++){batches.update([group(1),group(id)]);assert.equal(batches.chunks[0],mesh);assert.equal(mesh.instanceCount,2);assert.equal(mesh.userData.models.size,2);assert(batches.bytes<=12000);const matrix=new THREE.Matrix4();mesh.getMatrixAt(mesh.userData.instances.get([id,id,2,-id].join(':')),matrix);assert.deepEqual(matrix.elements.slice(12,15),[id,2,-id]);}assert.equal(batches.builds,1);}finally{batches.dispose();g.dispose();m.dispose();}
});

test('buffered models beyond the fog limit do not draw and become visible without rebuilding',()=>{
 const batches=new SceneryBatches(new THREE.Scene()),g=new THREE.BoxGeometry(2,2,2),m=new THREE.MeshLambertMaterial(),a={key:'a',signature:'1',page:0,model:1,geometry:g,material:m,items:[{x:20,y:0,z:0},{x:36,y:0,z:0}]};
 try{batches.update([a]);const mesh=batches.chunks[0];batches.cull(new THREE.Vector3(),30);assert.equal(mesh.getVisibleAt(0),true);assert.equal(mesh.getVisibleAt(1),false);batches.cull(new THREE.Vector3(10,80,0),30);assert.equal(mesh.getVisibleAt(1),true,'ground-distance visibility ignores elevation');assert.equal(batches.builds,1);}finally{batches.dispose();g.dispose();m.dispose();}
});

test('an exhausted geometry budget retains common models and retries after another page retires',()=>{
 const batches=new SceneryBatches(new THREE.Scene(),{byteBudget:3300}),g=new THREE.BoxGeometry(),m=new THREE.MeshLambertMaterial(),group=(id,page=0)=>({key:String(id),signature:String(id),page,model:id,geometry:g,material:m,items:[{x:id,y:0,z:0}]});
 try{batches.update([group(1),group(2,1)]);batches.update([group(1),group(2,1)]);const mesh=batches.pages.get(0);batches.update([group(1),group(3),group(4),group(2,1)]);assert(batches.pending);assert.equal(batches.pages.get(0),mesh);assert(batches.has('1','1'));assert(batches.bytes<=3300);batches.update([group(1),group(3),group(4)]);assert.equal(batches.pending,false);assert.equal(mesh.instanceCount,3);assert.equal(batches.builds,2);assert(batches.bytes<=3300);}finally{batches.dispose();g.dispose();m.dispose();}
});
