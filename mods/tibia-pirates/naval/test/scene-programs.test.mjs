import test from 'node:test';import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.min.js';
import {ScenePrograms} from '../src/scene-programs.mjs';
test('repeated scenery meshes prepare each material variant once',()=>{const scene=new THREE.Scene(),g=new THREE.BoxGeometry(),m=new THREE.MeshLambertMaterial();for(let i=0;i<200;i++)scene.add(new THREE.InstancedMesh(g,m,1));const gate=new ScenePrograms({});assert.equal(gate.entries(scene,null).length,1);g.dispose();m.dispose();gate.dispose();});
test('new scene variants wait for asynchronous compilation before their first draw',async()=>{
 const scene=new THREE.Scene(),material=new THREE.MeshBasicMaterial(),mesh=new THREE.Mesh(new THREE.BoxGeometry(),material);scene.add(mesh);let linked,target='screen',calls=0;const r={getRenderTarget:()=>target,setRenderTarget:t=>target=t,properties:{get:()=>({currentProgram:{isReady:()=>linked}})},compile:()=>{linked=false;calls++;material.needsUpdate=true;assert.equal(target,'atlas');return new Set([material]);}},gate=new ScenePrograms(r);
 assert.equal(gate.ready(scene,{},'atlas'),false);assert.equal(target,'screen');assert.equal(gate.ready(scene,{},'atlas'),false);assert.equal(calls,1);linked=true;await gate.pending;assert.equal(gate.ready(scene,{},'atlas'),true);
 material.needsUpdate=true;assert.equal(gate.ready(scene,{},'atlas'),false);linked=true;await gate.pending;assert.equal(gate.ready(scene,{},'atlas'),true);
 material.needsUpdate=true;gate.rendered(scene,'atlas');assert.equal(gate.ready(scene,{},'atlas'),true);for(let i=0;i<500;i++){material.needsUpdate=true;gate.rendered(scene,'atlas');}assert.equal(gate.prepared.get(material).size,1);mesh.instanceColor={};assert.equal(gate.ready(scene,{},'atlas'),false);linked=true;await gate.pending;gate.dispose();assert.equal(gate.ready(scene,{},'atlas'),false);mesh.geometry.dispose();material.dispose();
});
test('failed shader preparation is surfaced instead of leaving the camera pending forever',async()=>{
 const scene=new THREE.Scene();scene.add(new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial()));const gate=new ScenePrograms({getRenderTarget:()=>null,setRenderTarget(){},compile:()=>new Set([scene.children[0].material]),properties:{get(){throw Error('compile lost');}}});assert.equal(gate.ready(scene,{},null),false);await Promise.resolve();assert.throws(()=>gate.ready(scene,{},null),/compile lost/);gate.dispose();
});

test('a cave change may release a compiled material while another shader is still linking',async()=>{
 const scene=new THREE.Scene(),m=new THREE.MeshBasicMaterial();scene.add(new THREE.Mesh(new THREE.BoxGeometry(),m));
 let alive=true;
 const renderer={getRenderTarget:()=>null,setRenderTarget(){},compile:()=>new Set([m]),properties:{get:()=>alive?{currentProgram:{isReady:()=>false}}:{}}};
 const gate=new ScenePrograms(renderer);
 try{
  assert.equal(gate.ready(scene,new THREE.Camera(),null),false);alive=false;
  scene.clear();m.dispose();await gate.pending;
  assert.equal(gate.ready(scene,new THREE.Camera(),null),true);
 }finally{gate.dispose();}
});

test('resident terrain keeps drawing while a new cave material links',()=>{
 const scene=new THREE.Scene(),g=new THREE.BoxGeometry(),ground=new THREE.Mesh(g,new THREE.MeshBasicMaterial()),wall=new THREE.Mesh(g,new THREE.MeshLambertMaterial());
 const gate=new ScenePrograms({});scene.add(ground);gate.remember(gate.entries(scene,null));scene.add(wall);
 let draws=0;
 gate.drawPrepared(scene,null,()=>{draws++;assert(ground.visible);assert(!wall.visible);});
 assert.equal(draws,1);assert(wall.visible);assert(!gate.prepared.has(wall.material));
 ground.material.dispose();wall.material.dispose();g.dispose();
});
