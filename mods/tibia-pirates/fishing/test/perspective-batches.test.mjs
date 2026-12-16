import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../naval/vendor/three/three.module.min.js';
import { PerspectiveRenderer } from '../src/perspective-renderer.mjs';

test('inactive world coordinate frames never allocate ship geometry or primitive budget', () => {
  const view = Object.create(PerspectiveRenderer.prototype);
  let builds = 0;
  view.host = { objectsFor() { builds++; throw Error('Synthetic ship geometry requested.'); } };
  for (let i = 0; i < 100; i++) view.ship({ id: 'frame:' + i, phase: 'inactive' }, null, 1);
  assert.equal(builds, 0);
});

test('perspective instance pools grow for a fleet without dropping transforms, colors or pick owners', () => {
  const view = Object.create(PerspectiveRenderer.prototype), scene = new THREE.Scene(), geometry = new THREE.BoxGeometry(), material = new THREE.MeshBasicMaterial();
  const mesh = new THREE.InstancedMesh(geometry, material, 2); mesh.count = 0; scene.add(mesh);
  const batch = { kind: 'Cube', mesh, capacity: 2, owners: [] };
  Object.assign(view, { batches: new Map([['Cube', batch]]), scene, color: new THREE.Color() });
  const transforms = Array.from({ length: 9 }, (_, i) => new THREE.Matrix4().makeTranslation(i, i + 1, i + 2));
  const owners = transforms.map((_, i) => ({ id: i }));
  for (let i = 0; i < transforms.length; i++) view.add('Cube', transforms[i], 0xff123456, owners[i]);
  assert.equal(batch.mesh.count, 9); assert.equal(batch.capacity, 16); assert.deepEqual(batch.owners, owners);
  for (let i = 0; i < transforms.length; i++) { const matrix = new THREE.Matrix4(); batch.mesh.getMatrixAt(i, matrix); assert.deepEqual(matrix.elements, transforms[i].elements); }
  assert.equal(scene.children.length, 1); assert.equal(batch.mesh.geometry, geometry); assert.equal(batch.mesh.material, material);
  const first = new THREE.Color(), last = new THREE.Color(); batch.mesh.getColorAt(0, first); batch.mesh.getColorAt(8, last); assert.deepEqual(first, last);
  batch.mesh.dispose(); geometry.dispose(); material.dispose();
});

test('perspective fleet pools retain an explicit maximum instead of growing without bound', () => {
  const view = Object.create(PerspectiveRenderer.prototype), geometry = new THREE.BoxGeometry(), material = new THREE.MeshBasicMaterial();
  const mesh = new THREE.InstancedMesh(geometry, material, 32768); mesh.count = 32768;
  Object.assign(view, { batches: new Map([['Cube', { kind: 'Cube', mesh, capacity: 32768, owners: [] }]]), scene: new THREE.Scene(), color: new THREE.Color() });
  assert.throws(() => view.add('Cube', new THREE.Matrix4(), 0xffffffff, {}), /bounded primitive budget/);
  mesh.dispose(); geometry.dispose(); material.dispose();
});
