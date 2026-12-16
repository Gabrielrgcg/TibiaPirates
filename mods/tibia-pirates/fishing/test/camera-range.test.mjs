import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../naval/vendor/three/three.module.min.js';
import {cameraRenderBudget} from '../src/camera.mjs';
import {PerspectiveRenderer} from '../src/perspective-renderer.mjs';
import {PerspectiveVisibility} from '../src/perspective-visibility.mjs';

test('third person uses a 30 tile horizontal limit and smaller water grid without changing P45',()=>{
 const third=cameraRenderBudget('third',80),p45=cameraRenderBudget('p45',80);
 assert.equal(third.far,45);assert.equal(third.radius,30);assert.equal(p45.far,250);assert.equal(third.fogNear,17.5);assert.equal(third.fogFar,30);
 assert.equal(third.waterSegments,12);assert.equal(third.waterSize,84);
 assert.equal(cameraRenderBudget('third',40).waterSegments,6);assert.equal(p45.waterSegments,80);assert.equal(p45.waterSize,520);
});
test('shorter far plane rejects distant uploads but retains geometry crossing its boundary',()=>{
 const camera=new THREE.PerspectiveCamera(70,1,.025,cameraRenderBudget('third').far);camera.updateMatrixWorld();
 const visibility=new PerspectiveVisibility();visibility.update(camera);
 assert.equal(visibility.box(new THREE.Box3(new THREE.Vector3(-1,-1,-201),new THREE.Vector3(1,1,-199))),false);
 assert.equal(visibility.sphere({x:0,y:0,z:-27},2),true);
 assert.equal(visibility.sphere({x:0,y:0,z:-32},4),true);
 camera.far=cameraRenderBudget('p45').far;camera.updateProjectionMatrix();visibility.update(camera);
 assert.equal(visibility.sphere({x:0,y:0,z:-200},2),false,'horizontal render radius still applies independently of the projection far plane');
});
test('distant crew are rejected before native posing/readback and retain their authoritative state',()=>{
 const view=Object.create(PerspectiveRenderer.prototype),camera=new THREE.PerspectiveCamera(70,1,.025,150);camera.updateMatrixWorld();
 const visibility=new PerspectiveVisibility();visibility.update(camera);let poses=0;
 Object.assign(view,{camera,visibility,host:{outfitPainter:{raster:{size:128},perspectiveTile(){poses++;return null;}},crewPosition:a=>a.position},crews:new Map(),textures:new Map(),crewAtlas:{begin(){},flush(){}}});
 const actor={id:'far',team:'azure',position:{x:0,y:200,z:0}},state={crew:[actor]},before=JSON.stringify(state),frame={state,ships:[{team:'azure'}],alpha:1,now:0,player:actor};
 view.crew(frame,{});assert.equal(poses,0);assert.equal(JSON.stringify(state),before);
 actor.position.y=20;view.crew(frame,{});assert.equal(poses,1);
});
