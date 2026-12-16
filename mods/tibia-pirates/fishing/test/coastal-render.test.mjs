import test from 'node:test';import assert from 'node:assert/strict';
import * as THREE from '../../naval/vendor/three/three.module.min.js';
import {PerspectiveCoast} from '../src/perspective-coast.mjs';
import {drawCoastalP45} from '../src/coastal-view.mjs';
import {FishingRenderer} from '../src/renderer.mjs';
import {waterAppearance} from '../../naval/src/water-material.mjs';
import {installCanvas} from '../../naval/test/helpers/canvas.mjs';
import {ShipWarsRenderer} from '../../naval/src/renderer.mjs';
const profile={id:'fixture',rects:[[100,100,12,12,0],[112,100,12,12,3]],props:[[104,104,4,4,1.2,6,4]],ports:[{name:'Test Port',x:70,y:100}]};
test('perspective coast retains bounded chunk buffers across identical snapshots and disposes them',()=>{
 const scene=new THREE.Scene(),view=new PerspectiveCoast(scene);view.sync(profile);assert.ok(view.chunks.length>0);const mesh=view.chunks[0],position=mesh.geometry.getAttribute('position');assert.ok(position.count<=108);assert.ok(view.bytes<=12000);view.sync(structuredClone(profile));assert.equal(view.chunks[0],mesh);assert.equal(view.chunks[0].geometry.getAttribute('position'),position);
 let disposed=false;mesh.geometry.addEventListener('dispose',()=>disposed=true);view.sync(null);assert.equal(scene.children.length,0);assert.ok(disposed);view.dispose();
});
test('detailed mainland rendering releases coarse forty-metre land columns instead of filling caves',()=>{
 const scene=new THREE.Scene(),view=new PerspectiveCoast(scene),detailed={...profile,land:{url:'/land-index.json',revision:'a'.repeat(64)}};view.sync(detailed);assert.ok(view.chunks.length);Object.defineProperty(view.world,'ready',{get:()=>true});view.sync(detailed);assert.equal(view.chunks.length,0);assert.equal(view.bytes,0);view.dispose();
});
test('P45 coast culls distant rectangles and shares the same visible box heights',()=>{
 let fills=0;const ctx={save(){},restore(){},beginPath(){},moveTo(){},lineTo(){},closePath(){},fill(){fills++},fillText(){},stroke(){}};
 const host={ctx,width:300,height:300,camera:{zoom:1},unit:1,project:(x,y,z=0)=>({x:x-z*.5,y:300-y-z*.5})},items=[];drawCoastalP45(host,{map:{coast:profile}},items);assert.ok(items.length>=3);for(const item of items)item.draw();assert.ok(fills>=3);
 const far=[];drawCoastalP45({...host,project:(x,y,z=0)=>({x:10000+x,y:10000+y-z})},{map:{coast:profile}},far);assert.equal(far.length,0);
});



test('native P45 skips procedural water and its reflection noise while keeping depth attenuation',t=>{
 const browser=installCanvas(t),host={ctx:browser.context,nativeCoastView:{draw(){host.nativeDraws++;},source(){}},nativeDraws:0,water:{paint(){assert.fail('procedural ocean painted over native water');}},presentation:{water:{scale:1},value:{waterPixelSize:1}}};
 FishingRenderer.prototype.drawWaterSurface.call(host,{map:{coast:{raster:{url:'/coastal-native/test/manifest.json'}}}},{width:100,height:100});assert.equal(host.nativeDraws,1);
 assert.equal(FishingRenderer.prototype.waterReflection.call(host,{map:{coast:{raster:{url:'/coastal-native/test/manifest.json'}}}}),null);
 assert.ok(waterAppearance(-1).alpha>waterAppearance(-5).alpha);assert.ok(waterAppearance(-20).alpha<.02);
 let legacy=0;host.water.paint=()=>legacy++;FishingRenderer.prototype.drawWaterSurface.call(host,{map:{}},{width:100,height:100});assert.equal(legacy,1);
});


test('perspective coast reuses the shared underwater material for deep shore walls',()=>{
 const scene=new THREE.Scene(),source=new THREE.MeshLambertMaterial(),shader=()=>{};source.onBeforeCompile=shader;
 const shaded=new PerspectiveCoast(scene,source);shaded.sync(profile);assert.equal(shaded.material.onBeforeCompile,shader);assert.equal(shaded.material.vertexColors,true);assert.notEqual(shaded.material,source);assert.ok(shaded.chunks.every(mesh=>mesh.geometry.getAttribute('seabed').array.every(n=>n===-1000)));shaded.dispose();source.dispose();
});
