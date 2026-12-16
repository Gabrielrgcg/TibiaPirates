import test from 'node:test';import assert from 'node:assert/strict';
import * as THREE from '../../naval/vendor/three/three.module.min.js';
import {surfaceTemplate,navalPoint,navalFromPoint,navalTransform,NAVAL_BASIS,rayPlanePoint} from '../src/perspective-geometry.mjs';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);
const recipe=parts=>({width:64,height:64,options:{camera:'Tibia oblique',axis:'Z',x:32,y:32,scale:1,rx:0,ry:0,rz:0,shade:35,outline:true},scene:{version:2,parts}});
const part={kind:'Cube',x:32,y:0,z:16,sx:32,sy:32,sz:32,rx:0,ry:0,rz:0,color:0xff123456};
test('naval basis preserves handedness, metric scale, heights and one coordinate conversion',()=>{
 const p={x:3,y:4,z:5};assert.deepEqual(navalFromPoint(navalPoint(p)),p);
 const m=navalTransform(10,20,2,Math.PI/2).premultiply(NAVAL_BASIS),v=new THREE.Vector3(1,0,0).applyMatrix4(m);
 near(v.x,10);near(v.y,2);near(v.z,-21);
 const t=surfaceTemplate(recipe([part]))[0],box=new THREE.Box3(new THREE.Vector3(-.5,-.5,-.5),new THREE.Vector3(.5,.5,.5)).applyMatrix4(t.matrix);
 near(box.min.x,.5);near(box.max.x,1.5);near(box.min.z,0);near(box.max.z,1);
});
test('profile fins expand into the same original solid spans; cylinders and rotations remain volumetric',()=>{
 const t=surfaceTemplate(recipe([{...part,kind:'Cylinder',rz:90},{...part,profile:{axis:'Y',width:2,height:2,rows:['10','11']}}]));
 assert.equal(t.length,3);assert.equal(t[0].kind,'Cylinder');assert.ok(t.every(p=>p.matrix.elements.every(Number.isFinite)));
 const width=new THREE.Vector3(1,0,0).transformDirection(t[0].matrix);near(width.x,0);near(width.y,1);
});
test('perspective ground aiming rejects the sky and maps hit points back to naval coordinates',()=>{
 const ray=new THREE.Ray(new THREE.Vector3(2,5,-3),new THREE.Vector3(0,-1,0));assert.deepEqual(rayPlanePoint(ray,1),{x:2,y:3,z:1});
 assert.equal(rayPlanePoint(new THREE.Ray(ray.origin,new THREE.Vector3(1,0,0)),0),null);
 assert.equal(rayPlanePoint(new THREE.Ray(ray.origin,new THREE.Vector3(0,1,0)),0),null);
});
