import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../naval/vendor/three/three.module.min.js';
import {PerspectiveRenderer} from '../src/perspective-renderer.mjs';

test('visible fish share depth and colour instances and empty frames submit neither',()=>{
 const view=Object.create(PerspectiveRenderer.prototype);
 Object.assign(view,{scene:new THREE.Scene(),batches:new Map(),seaUniforms:{},color:new THREE.Color()});
 const geometry=new THREE.BoxGeometry(),base=new THREE.InstancedMesh(geometry,new THREE.MeshBasicMaterial(),4);
 view.batches.set('Cube',{kind:'Cube',mesh:base,capacity:4,owners:[]});base.count=0;
 const owner={type:'creature',creature:{id:'shark'}},matrix=new THREE.Matrix4();
 for(let i=0;i<75;i++)view.add('Cube',matrix,0xffffffff,owner);
 const batch=view.batches.get('Marine:Cube');
 assert.equal(base.count,0);
 assert.equal(batch.mesh.count,75);
 view.syncMarineDepth(batch);
 assert.equal(batch.depth.instanceMatrix,batch.mesh.instanceMatrix);
 assert.equal(batch.depth.count,75);
 assert.ok(batch.depth.renderOrder>1&&batch.mesh.renderOrder>batch.depth.renderOrder);
 assert.equal(batch.depth.material.colorWrite,false);
 assert.equal(batch.mesh.material.depthFunc,THREE.EqualDepth);
 batch.mesh.count=0;view.syncMarineDepth(batch);
 assert.equal(batch.depth.visible,false);assert.equal(batch.mesh.visible,false);
});

test('fully submerged schools are culled before model lookup while deep troughs keep near-surface fish',()=>{
 const view=Object.create(PerspectiveRenderer.prototype);
 let lookups=0;
 view.host={viewCreatures:[{x:0,y:0,z:-20,length:2,speciesId:'fish',swimPhase:0}],
  painter:{models:{get(){lookups++;}}}};
 view.templates=new Map();view.visibility={sphere:()=>true};
 view.entities({seaLevel:0});assert.equal(lookups,0);
 view.entities({seaLevel:0,vortex:{depth:12}});assert.equal(lookups,1);
});
