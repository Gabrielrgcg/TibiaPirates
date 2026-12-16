import test from 'node:test';
import assert from 'node:assert/strict';
import {coastChunkBytes,coastChunkBytesJob,CoastWorldView} from '../src/coast-world-view.mjs';
import {PreparationBudget} from '../../naval/src/preparation-budget.mjs';
import * as THREE from '../../naval/vendor/three/three.module.min.js';
import {PerspectiveRenderer} from '../src/perspective-renderer.mjs';

test('structural cost estimation yields before doing all bank work and retains its exact result',()=>{
 const chunk={records:Array.from({length:30},(_,i)=>[i%16,Math.floor(i/16),7,22,0,4644,0,0,0,0,8|512,...Array(8).fill(0)])},job=coastChunkBytesJob(chunk,[7,7]);assert.equal(job.next().done,false);let step;do{step=job.next();}while(!step.done);assert.equal(step.value,coastChunkBytes(chunk,[7,7]));
});

test('standby preparation does not start land or shader work after consuming its deadline',()=>{
 const view={programs:{pending:false,ready(){throw Error('Shader work started after deadline');}},controller:{target:()=>({})},prepareWorld(frame,pose,budget){budget.deadline=-Infinity;},prepareLand(){throw Error('Land work started after deadline');},coast:{world:{stats:{}}}};
 PerspectiveRenderer.prototype.prepareStandby.call(view,{});
});

test('an exhausted background budget cannot build or mistake unmeasured chunks for ready terrain',()=>{
 const view=new CoastWorldView(new THREE.Scene()),chunk={x:0,y:0,records:[[0,0,7,22,0,4644,0,0,0,0,8|512,...Array(8).fill(0)]]};view.world={origin:{x:0,y:0},chunks:[chunk]};view.entries=[{c:chunk,index:0,bytes:null}];view.floorVisibility={range:[7,7]};
 let now=0;const budget=new PreparationBudget(1,()=>now);now=2;view.update(new THREE.Vector3(.5,1,-.5),budget);assert.equal(view.meshes.size,0);assert.equal(view.readyNear(new THREE.Vector3(.5,1,-.5)),false);assert(view.pendingChunks>0);view.dispose();
});
