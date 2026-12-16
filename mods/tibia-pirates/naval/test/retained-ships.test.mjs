import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../vendor/three/three.module.min.js';
import {RetainedShips} from '../../fishing/src/retained-ships.mjs';
test('root movement retains instance buffers, local damage rebuilds one chunk and removal disposes resources',()=>{
 const scene=new T.Scene(),material=new T.MeshLambertMaterial(),base=new T.BoxGeometry(),cache=new RetainedShips(scene,material,()=>base,{chunkSize:4});
 const a={kind:'deck',x:0,y:0,z:.85},b={kind:'deck',x:8,y:0,z:4,deck:1},record=()=>[{kind:'Cube',matrix:new T.Matrix4(),color:0xff49759e}];
 const draw=(root,damage='')=>{cache.begin(['a']);cache.retain('a',a,'',record,root,{type:'deck',shipId:'a'});cache.retain('a',b,damage,record,root,{type:'deck',shipId:'a'});cache.end();};
 draw(new T.Matrix4());const batches=[...cache.batches.values()],first=batches.map(b=>b.mesh.instanceMatrix.array),versions=batches.map(b=>b.mesh.instanceMatrix.version),builds=cache.builds;
 draw(new T.Matrix4().makeTranslation(10,3,4));assert.equal(cache.builds,builds);
 [...cache.batches.values()].forEach((b,i)=>{assert.equal(b.mesh.instanceMatrix.array,first[i]);assert.equal(b.mesh.instanceMatrix.version,versions[i]);assert.equal(b.mesh.matrix.elements[12],10);});
 draw(new T.Matrix4(),'damaged');assert.equal(cache.builds,builds+1);
 const alive=[...cache.batches.values()];let disposed=0;for(const b of alive)b.mesh.geometry.addEventListener('dispose',()=>disposed++);
 cache.begin([]);cache.end();assert.equal(cache.batches.size,0);assert.equal(disposed,2);assert.equal(scene.children.length,0);cache.dispose();base.dispose();material.dispose();
});
test('visibility changes rebuild only affected chunks and owners preserve stacked deck identities',()=>{
 const scene=new T.Scene(),material=new T.MeshLambertMaterial(),base=new T.BoxGeometry(),cache=new RetainedShips(scene,material,()=>base);
 const lower={kind:'deck',x:0,y:0,z:.85},upper={...lower,z:4,deck:1};const put=p=>cache.retain('s',p,'',()=>[{kind:'Cube',matrix:new T.Matrix4().makeTranslation(0,0,p.z),color:0xffffffff}],new T.Matrix4(),{shipId:'s',piece:p});
 cache.begin(['s']);put(lower);put(upper);cache.end();assert.equal(cache.batches.size,2);const first=[...cache.batches.values()].find(b=>b.owners[0].piece===lower);
 cache.begin(['s']);put(lower);cache.end();assert.equal(cache.batches.size,1);assert.equal([...cache.batches.values()][0],first);cache.dispose();base.dispose();material.dispose();
});

test('native ray picking resolves each retained floor through its current parent transform',()=>{
 const scene=new T.Scene(),material=new T.MeshLambertMaterial(),base=new T.BoxGeometry(),cache=new RetainedShips(scene,material,()=>base);
 const upper={kind:'deck',x:0,y:0,z:4,deck:1},lower={...upper,z:.85,deck:0},root=new T.Matrix4().makeTranslation(12,3,-7);
 cache.begin(['s']);for(const piece of [lower,upper])cache.retain('s',piece,'',()=>[{kind:'Cube',matrix:new T.Matrix4().makeTranslation(0,piece.z,0).scale(new T.Vector3(1,.15,1)),color:0xffffffff}],root,{type:'deck',shipId:'s',floor:piece.deck});cache.end();scene.updateMatrixWorld(true);
 const pick=y=>{const ray=new T.Raycaster(new T.Vector3(12,y,-7),new T.Vector3(0,-1,0));return [...cache.batches.values()].flatMap(b=>ray.intersectObject(b.mesh).map(hit=>({...hit,owner:b.owners[hit.instanceId]}))).sort((a,b)=>a.distance-b.distance)[0];};
 assert.equal(pick(9).owner.floor,1);assert.equal(pick(6).owner.floor,0);
 const arrays=[...cache.batches.values()].map(b=>b.mesh.instanceMatrix.array);cache.begin(['s']);cache.reuse('s',new T.Matrix4().makeTranslation(12,5,-7));cache.end();scene.updateMatrixWorld(true);
 assert.equal(pick(12).owner.floor,1);[...cache.batches.values()].forEach((b,i)=>assert.equal(b.mesh.instanceMatrix.array,arrays[i]));cache.dispose();base.dispose();material.dispose();
});
