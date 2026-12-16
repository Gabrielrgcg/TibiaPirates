import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../naval/vendor/three/three.module.min.js';
import { PerspectiveVisibility } from '../src/perspective-visibility.mjs';
import { PerspectiveRenderer } from '../src/perspective-renderer.mjs';
import { createHeroSurface,disposeHeroSurface,setHeroSurfaceTarget } from '../src/perspective-heroes.mjs';

test('visibility rejects offscreen bounds but keeps geometry crossing the view edge', () => {
  const camera = new THREE.PerspectiveCamera(70, 1, .025, 250);
  camera.updateMatrixWorld();
  const visibility = new PerspectiveVisibility(); visibility.update(camera);
  assert.equal(visibility.box(new THREE.Box3(new THREE.Vector3(-1,-1,-10), new THREE.Vector3(1,1,-8))), true);
  assert.equal(visibility.box(new THREE.Box3(new THREE.Vector3(40,0,-10), new THREE.Vector3(45,5,-8))), false);
  assert.equal(visibility.box(new THREE.Box3(new THREE.Vector3(-100,-1,-10), new THREE.Vector3(100,1,-8))), true);
  camera.rotation.y = Math.PI; camera.updateMatrixWorld(); visibility.update(camera);
  assert.equal(visibility.sphere({x:0,y:0,z:10}, 1), true);
});

test('visibility combines the frustum and horizontal fog radius and retains crossing bounds', () => {
  const camera = new THREE.PerspectiveCamera(100, 2, .025, 250); camera.updateMatrixWorld();
  const visibility = new PerspectiveVisibility(); visibility.update(camera);
  assert.equal(visibility.sphere({x:250,y:0,z:-200}, 5), false);
  assert.equal(visibility.sphere({x:0,y:0,z:-32}, 4), true);
  assert.equal(visibility.segment({x:-50,y:10,z:0},{x:50,y:10,z:0}),true,'a cable crossing the screen remains');
  assert.equal(visibility.segment({x:0,y:-10,z:0},{x:0,y:-20,z:0}),false,'geometry behind the camera is rejected');
});

test('solid terrain no longer collects camera blockers and culling preserves picking owners', () => {
  const view=Object.create(PerspectiveRenderer.prototype),camera=new THREE.PerspectiveCamera(70,1,.025,250);
  Object.assign(view,{camera,visibility:new PerspectiveVisibility(),eye:new THREE.Vector3(),obstacles:new Map(),queue:[],collecting:true});
  const owner={type:'terrain',islandId:'shore'},matrix=new THREE.Matrix4().makeTranslation(0,0,2);
  view.add('Cube',matrix,0,owner,true);
  assert.equal(view.obstacles.size,0);
  camera.updateMatrixWorld();view.flush();assert.equal(view.culled,1);assert.equal(view.obstacles.size,0);
  view.collecting=true;view.add('Cube',matrix,0,owner,true);camera.rotation.y=Math.PI;camera.updateMatrixWorld();
  const submitted=[];view.add=(...args)=>submitted.push(args);view.flush();
  assert.equal(submitted.length,1);assert.equal(submitted[0][3],owner);
});

test('hidden crew retain reusable targets and removed crew release their resources',()=>{
  const view=Object.create(PerspectiveRenderer.prototype),raster={size:128,x:80,y:80},surface=createHeroSurface(raster);
  let disposed=0;surface.userData.target.addEventListener('dispose',()=>disposed++);
  Object.assign(view,{host:{outfitPainter:{raster}},crews:new Map([['a',surface]]),crewAtlas:{begin(){},flush(){}}});
  view.crew({state:{crew:[{id:'a',team:'azure',water:{consumed:true}}]},ships:[{team:'azure'}]},{});
  assert.equal(view.crews.size,1);assert.equal(surface.visible,false);assert.equal(disposed,0);
  view.crew({state:{crew:[]},ships:[]},{});
  assert.equal(view.crews.size,0);assert.equal(disposed,1);
});

test('removed crew leave the scene immediately and keep materials until the active shader compile finishes',async()=>{
 const view=Object.create(PerspectiveRenderer.prototype),surface=createHeroSurface(),scene=new THREE.Scene();scene.add(surface);
 let complete,releases=0;surface.material.addEventListener('dispose',()=>releases++);
 const pending=new Promise(ok=>{complete=ok;});
 Object.assign(view,{programs:{pending},host:{outfitPainter:{}},crews:new Map([['gone',surface]]),crewAtlas:{begin(){},flush(){}}});
 view.crew({state:{crew:[]},ships:[]},{});
 assert.equal(surface.parent,null);assert.equal(view.crews.size,0);assert.equal(releases,0);
 complete();await pending;assert.equal(releases,1);
});

test('shared depth tiles map to the right atlas region and releasing one actor keeps the atlas alive',()=>{
  const target=new THREE.WebGLRenderTarget(512,512);target.depthTexture=new THREE.DepthTexture(512,512);
  const surface=createHeroSurface({size:128},{target,region:{x:128,y:256,width:128,height:128}});let released=0;
  target.addEventListener('dispose',()=>released++);
  assert.deepEqual(surface.material.uniforms.depthRegion.value.toArray(),[.25,.5,.25,.25]);
  setHeroSurfaceTarget(surface,target,{x:256,y:0,width:128,height:128});
  assert.deepEqual(surface.material.uniforms.depthRegion.value.toArray(),[.5,0,.25,.25]);
  disposeHeroSurface(surface);assert.equal(released,0);target.dispose();assert.equal(released,1);
});

test('shader warmup accepts an empty hero-preview cache without adding an undefined object',async t=>{
 const errors=t.mock.method(console,'error',()=>{}),view=Object.create(PerspectiveRenderer.prototype);
 const color={},target={},targets=[];let active=null;
 Object.assign(view,{host:{outfitPainter:{raster:{size:128,x:80,y:80},previews:new Map(),scene:new THREE.Scene()}},scene:new THREE.Scene(),camera:new THREE.PerspectiveCamera(),crewAtlas:{target,begin(){},async warmup(){}},outline:{color,async warmup(){}},renderer:{getRenderTarget:()=>active,setRenderTarget:value=>active=value,render(){},async compileAsync(){targets.push(active);}}});
 await view.warmup();t.after(()=>disposeHeroSurface(view.warmSurface));
 assert.equal(errors.mock.callCount(),0);
 assert.equal(targets[0],color,'scene shaders use the real outline color target');assert.equal(active,null,'warmup restores the caller target');
});
