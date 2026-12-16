import test from 'node:test';import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.min.js';import {RigidEquipment} from '../src/rigid-equipment.mjs';
test('leaving perspective detaches view instances without touching P45 equipment assets or images',()=>{
 const e=Object.create(RigidEquipment.prototype),scene=new THREE.Scene(),root=new THREE.Group(),raster=new THREE.Group();scene.add(root);
 e.instances=new Map([['view:mortar',{root}],['raster:mortar',{root:raster}]]);e.viewUsed=new Set(['view:mortar']);e.assets=new Map([['mortar',{}]]);e.images=new Map([['pose',{}]]);
 e.wanted=new Set(['mortar']);e.releaseView();assert.equal(e.wanted.size,0);assert.equal(root.parent,null);assert.equal(scene.children.length,0);assert.equal(e.instances.size,1);assert.ok(e.instances.has('raster:mortar'));assert.equal(e.assets.size,1);assert.equal(e.images.size,1);assert.equal(e.viewUsed.size,0);
});
