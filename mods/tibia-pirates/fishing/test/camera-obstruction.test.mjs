import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../../naval/vendor/three/three.module.min.js';
import {PerspectiveRenderer} from '../src/perspective-renderer.mjs';

test('walls, ceilings, solid scenery and water never shorten or tilt the selected 3D orbit',()=>{
 const view=Object.create(PerspectiveRenderer.prototype);let queries=0;
 Object.assign(view,{eye:new T.Vector3(0,2.105,0),camera:new T.PerspectiveCamera(),follow:4,controller:{},obstacles:new Map([['0:0',[new T.Box3(new T.Vector3(-20,-20,-20),new T.Vector3(20,20,20))]]]),host:{seaLevelAt:()=>{queries++;return 10;},landClient:{world:{ceiling:()=>{queries++;return 2.955;},clearance:()=>{queries++;return false;},sweep:()=>{queries++;return {t:0};}}}}});
 for(const arm of [.75,4,12])for(const pitch of [-.15,.8,1.3])for(let i=0;i<16;i++){
  const pose={mode:'third',arm,pitch,yaw:i*Math.PI/8,opacity:1},before=structuredClone(pose);view.positionCamera(pose);
  assert(Math.abs(view.camera.position.distanceTo(view.eye)-arm)<1e-8,'camera radius must not change at an obstruction');assert.equal(view.follow,arm);assert.equal(view.renderedPitch,pitch);assert.deepEqual(pose,before);
 }
 assert.equal(queries,0,'free orbit must not perform collision or ceiling probes');
});

test('authored cinematic poses retain their exact camera transform',()=>{
 const view=Object.create(PerspectiveRenderer.prototype),rotation=new T.Quaternion().setFromEuler(new T.Euler(.2,.3,.4));Object.assign(view,{eye:new T.Vector3(),camera:new T.PerspectiveCamera(),follow:6,obstacles:new Map(),controller:{},host:{seaLevelAt:()=>-10,cinematicView:{position:{x:3,y:4,z:5},rotation},landClient:{}}});
 view.positionCamera({mode:'third',arm:6,pitch:.8,yaw:0});assert.deepEqual(view.camera.position.toArray(),[3,5,-4]);assert.deepEqual(view.camera.quaternion.toArray(),rotation.toArray());
});
