import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../naval/vendor/three/three.module.min.js';
import { markActiveRange } from '../src/perspective-geometry.mjs';

test('dynamic GPU updates transfer the visible prefix instead of unused pool capacity',()=>{
  const attribute=new THREE.BufferAttribute(new Float32Array(8192*16),16);
  markActiveRange(attribute,12*16);
  assert.deepEqual(attribute.updateRanges,[{start:0,count:192}]);assert.equal(attribute.version,1);
  markActiveRange(attribute,3*16);
  assert.deepEqual(attribute.updateRanges,[{start:0,count:48}]);assert.equal(attribute.version,2);
  markActiveRange(attribute,0);
  assert.deepEqual(attribute.updateRanges,[]);assert.equal(attribute.version,2,'empty batches issue no upload');
});
