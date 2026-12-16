import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../vendor/three/three.module.min.js';
import {CameraController} from '../src/camera.mjs';
import {PerspectiveRenderer} from '../../fishing/src/perspective-renderer.mjs';

test('every manual P45 entry keeps the aligned camera transform throughout the projection blend',()=>{
 for(const cardinal of [false,true])for(const arm of [4,9,24])for(let i=0;i<8;i++){
  const c=new CameraController();c.cardinal=cardinal;c.mode=c.preferred='third';c.yaw=i*Math.PI/4;c.distance=7;c.pitches.third=.6;c.p45Distance=arm;
  c.select('p45',0);const aligned=c.sample(1),view=Object.create(PerspectiveRenderer.prototype);
  Object.assign(view,{eye:new T.Vector3(12,3,-8),camera:new T.PerspectiveCamera(),host:{}});
  view.positionCamera(aligned);const position=view.camera.position.clone(),rotation=view.camera.quaternion.clone();
  c.select('third',2);
  for(const time of [2,2.05,2.2,2.4,2.6]){
   const pose=c.sample(time);view.positionCamera(pose);
   assert(view.camera.position.distanceTo(position)<1e-9,`camera moved: ${cardinal}/${arm}/${i}/${time}`);
   assert(1-Math.abs(view.camera.quaternion.dot(rotation))<1e-9,'camera rotated');
  }
  assert.equal(c.distance,arm);assert(Math.abs(Math.sin((c.yaw-aligned.yaw)/2))<1e-9);assert.equal(c.sample(3).opacity,1);
  c.look(30,10);c.zoom(-100);assert.notEqual(c.yaw,aligned.yaw);assert(c.distance<arm);
 }
});

test('P45 entry beyond the normal orbit limit does not jump on the first wheel notch',()=>{
 const c=new CameraController();c.p45Distance=24;c.select('third',0);c.sample(1);c.zoom(-1);
 assert(Math.abs(c.distance-23.996)<1e-9);
 c.p45Distance=4;c.zoom(1);assert.equal(c.distance,24,'the orbit limit stays stable after entry');
});
