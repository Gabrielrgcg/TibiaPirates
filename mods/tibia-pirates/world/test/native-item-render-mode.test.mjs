import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../../naval/vendor/three/three.module.min.js';
import {WorldVisuals} from '../web/visuals.mjs';

test('moved native scenery rebinds geometry and material together when its representation changes',()=>{
 const scene=new T.Scene(),solid=new T.BoxGeometry(),plane=new T.PlaneGeometry(),solidMaterial=new T.MeshBasicMaterial(),billboardMaterial=new T.MeshBasicMaterial();billboardMaterial.userData.plantBillboard=true;let resources={geometry:solid,material:solidMaterial},page=0;
 const scenery={index:{models:[{id:2700,page:0}]},renderPage:()=>page,ensureModel:()=>resources,ensureGeometry:()=>resources.geometry,ensurePage:()=>solidMaterial,pinnedModels:new Set(),pinnedPages:new Set()},view={scene,coast:{world:{scenery}}},renderer={perspective:view},visuals=new WorldVisuals(renderer,{});visuals.view=view;visuals.textures=new Map();visuals.bridgeKey=0;visuals.list=()=>[{id:'moved-native',nativeSource:'source',type:2700,art:1,point:{x:5,y:6,z:1}}];visuals.images.set(1,{width:64,height:64});visuals.prepare=()=>{};visuals.feedback=()=>{};visuals.applyItems=()=>{scenery.pinnedModels=new Set();scenery.pinnedPages=new Set();};
 try{visuals.update({mechanisms:{revision:0,surfaces:[]}});const mesh=visuals.meshes.get('moved-native');assert(mesh.userData.nativeItem);assert.equal(mesh.geometry,solid);assert.equal(mesh.material,solidMaterial);
  resources={geometry:null,material:null};page='sprite:2700';visuals.update({mechanisms:{revision:0,surfaces:[]}});assert.deepEqual(mesh.position.toArray(),[4.5,1,-6.5]);assert.deepEqual(mesh.scale.toArray(),[1,1,1]);resources={geometry:plane,material:billboardMaterial};visuals.update({mechanisms:{revision:0,surfaces:[]}});assert.equal(visuals.meshes.get('moved-native'),mesh);assert.equal(mesh.geometry,plane);assert.equal(mesh.material,billboardMaterial);assert(scenery.pinnedPages.has('sprite:2700'));assert.deepEqual(mesh.position.toArray(),[4.5,1,-6.5]);
 }finally{visuals.dispose();solid.dispose();plane.dispose();solidMaterial.dispose();billboardMaterial.dispose();}
});
