import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../../naval/vendor/three/three.module.min.js';
import {flatSpriteGeometry,flatSpriteRaycast} from '../src/scenery-sprites.mjs';
import {validatePlacements} from '../src/world-placements.mjs';

test('flat sprites retain native UV orientation, a fixed ground pivot and upward normals',()=>{
 const b={rect:[0,0,64,32],pivot:[48,24],anchor:[.5,0,.75]},g=flatSpriteGeometry(b,{width:64,height:32});
 try{const p=g.attributes.position;assert.equal(p.getX(0),-1);assert.equal(p.getZ(0),0);assert.equal(p.getX(2),1);assert.equal(p.getZ(2),1);for(let i=0;i<4;i++){assert(Math.abs(p.getY(i)-.003)<1e-8);assert.equal(g.attributes.normal.getY(i),1);}assert.deepEqual([...g.attributes.uv.array],[0,1,1,1,1,0,0,0]);const a=new T.Vector3().fromBufferAttribute(p,0),c=new T.Vector3().fromBufferAttribute(p,2),d=new T.Vector3().fromBufferAttribute(p,1);assert(c.sub(a).cross(d.sub(a)).y>0);assert(g.boundingBox.min.x<=-1&&g.boundingBox.max.x>=1);assert.equal(validatePlacements({version:1,entries:{},renderModes:{'scenery:2700':'flat'}}).renderModes['scenery:2700'],'flat');}
 finally{g.dispose();}
});
test('flat picking accepts opaque pixels and passes through transparency',()=>{
 const b={rect:[0,0,32,32],pivot:[16,16],anchor:[0,0,0]},geometry=flatSpriteGeometry(b,{width:32,height:32}),material=new T.MeshBasicMaterial({side:T.DoubleSide}),mesh=new T.InstancedMesh(geometry,material,1),pixels=new Uint8Array(32*32*4).fill(255);mesh.setMatrixAt(0,new T.Matrix4().makeTranslation(2,1,3));mesh.updateMatrixWorld();mesh.raycast=flatSpriteRaycast({width:32,height:32,pixels});
 try{const ray=new T.Raycaster(new T.Vector3(2.1,4,3.2),new T.Vector3(0,-1,0)),hits=[];mesh.raycast(ray,hits);assert.equal(hits.length,1);assert.equal(hits[0].instanceId,0);pixels.fill(0);const empty=[];mesh.raycast(ray,empty);assert.equal(empty.length,0);}finally{mesh.dispose();geometry.dispose();material.dispose();}
});
import {encodeScenerySprites,decodeScenerySprite,sourceBillboard,scenerySpritePage,billboardRaycast,validateScenerySpriteSpec} from '../src/scenery-sprites.mjs';

test('any scenery sprite retains exact RGBA, bounded ranges and its original ground anchor',()=>{
 const index={models:[{id:2700,bounds:[0,0,0,1,2,1]}]},source={items:[{id:2700,image:{width:2,height:2,runs:[1,0xff030201,1,0,2,0xff060504]},nativeOrigin:{x:-32,y:-32}}]};
 const bytes=encodeScenerySprites(index,source,new Map([[2700,{x:16,y:31}]])),s=index.models[0].sprite;
 assert.equal(bytes.length,16);assert.deepEqual([...decodeScenerySprite(bytes,s)],[1,2,3,255,0,0,0,0,4,5,6,255,4,5,6,255]);assert.deepEqual(s.anchor,[-.5,0,-1/32]);assert.equal(sourceBillboard(index.models[0]).rect[2],2);assert.equal(scenerySpritePage(index.models[0]),'sprite:2700');
 assert.throws(()=>decodeScenerySprite(bytes.subarray(1),s));assert.throws(()=>encodeScenerySprites({models:[{id:999}]},source,new Map()));
 for(const bad of [{width:10000},{offset:-1},{length:999},{anchor:[Infinity,0,0]},{pivot:[0,99]},{rotation:0}])assert.throws(()=>validateScenerySpriteSpec({...s,...bad}));
});
test('God editor billboard picking follows camera yaw and rejects transparent sprite pixels',()=>{
 const b={rect:[0,0,2,2],pivot:[1,2],anchor:[0,0,0],rotation:Math.PI/4},pixels=new Uint8Array(16).fill(255),geometry=new T.PlaneGeometry(),material=new T.MeshBasicMaterial(),mesh=new T.InstancedMesh(geometry,material,1);mesh.setMatrixAt(0,new T.Matrix4());mesh.raycast=billboardRaycast(b,{width:2,height:2,pixels});mesh.updateMatrixWorld();
 try{for(const heading of [0,Math.PI/2,Math.PI,Math.PI*1.5]){const camera=new T.PerspectiveCamera();camera.position.set(3*Math.sin(heading),0,3*Math.cos(heading));camera.lookAt(0,0,0);camera.updateMatrixWorld();const up=1/32,ray=new T.Raycaster(camera.position.clone().add(new T.Vector3(0,up,0)),new T.Vector3(-camera.position.x,0,-camera.position.z).normalize());ray.camera=camera;const hits=[];mesh.raycast(ray,hits);assert.equal(hits.length,1);assert.equal(hits[0].instanceId,0);assert(Math.abs(hits[0].point.y-up)<1e-6);pixels.fill(0);const transparent=[];mesh.raycast(ray,transparent);assert.equal(transparent.length,0);pixels.fill(255);}}finally{mesh.dispose();geometry.dispose();material.dispose();}
});
