import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../vendor/three/three.module.min.js';
import {primitiveTriangles} from '../scripts/surface-pirates.mjs';
import {subtractConvex,convexPlanes} from '../scripts/rigid-surface.mjs';

test('convex subtraction opens a bore and produces inward-facing watertight cap walls',()=>{
 const cube=primitiveTriangles({kind:'Cube',sx:4,sy:4,sz:4});
 const cut=primitiveTriangles({kind:'Cylinder',sx:2,sy:2,sz:6});
 const {outside,caps}=subtractConvex(cube,cut);assert.ok(caps.length>0);assert.ok(outside.length>0);
 for(const t of caps)for(const v of t)assert.ok(v.p.x*v.n.x+v.p.y*v.n.y<0,'bore normals face the hollow interior');
 const positions=[...outside,...caps].flat().flatMap(v=>v.p.toArray()),geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
 const material=new T.MeshBasicMaterial({side:T.DoubleSide}),mesh=new T.Mesh(geometry,material);mesh.updateMatrixWorld();
 assert.equal(new T.Raycaster(new T.Vector3(0,0,5),new T.Vector3(0,0,-1)).intersectObject(mesh).length,0,'axial ray crosses the empty bore');
 assert.ok(new T.Raycaster(new T.Vector3(1.5,0,5),new T.Vector3(0,0,-1)).intersectObject(mesh).length>0);
 assert.equal(convexPlanes(cube).length,6);geometry.dispose();material.dispose();
});
