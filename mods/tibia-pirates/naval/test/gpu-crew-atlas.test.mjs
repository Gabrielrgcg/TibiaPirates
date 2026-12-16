import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.min.js';
import {NativeAtlas} from '../src/native-atlas.mjs';
import {GpuCrewAtlas} from '../src/gpu-crew-atlas.mjs';
import {createHeroSurface,setHeroSurfaceTarget,disposeHeroSurface} from '../../fishing/src/perspective-heroes.mjs';

test('native atlas slots remain stable for hidden actors and growth replaces owned targets',()=>{
 const atlas=new NativeAtlas(32);atlas.begin(['a','b','c']);const a=atlas.region('a'),b=atlas.region('b');atlas.region('c');
 const old=atlas.target;let released=0;old.addEventListener('dispose',()=>released++);
 atlas.begin(['a','b']);assert.equal(atlas.region('a'),a);assert.equal(atlas.region('b'),b);
 atlas.begin(['a','b','d']);assert.equal(atlas.region('d').index,2);
 atlas.begin(['a','b','c','d','e']);assert.equal(released,1);assert.notEqual(atlas.target,old);
 assert.throws(()=>atlas.begin(Array.from({length:65},(_,i)=>i)),/bounded/);atlas.dispose();
});
test('GPU atlas updates only changed tiles without pixel reads or Canvas uploads',()=>{
 let target=null,copies=0,draws=0;
 const renderer={autoClear:true,getRenderTarget:()=>target,setRenderTarget:t=>target=t,initRenderTarget(){},copyTextureToTexture(){copies++;},render(){draws++;},readRenderTargetPixels(){throw Error('CPU readback');}};
 const atlas=new GpuCrewAtlas(renderer,32);atlas.begin(['a','b']);const region=atlas.region('a');atlas.changed(region);atlas.flush();
 assert.equal(copies,0);assert.equal(draws,1);assert.equal(target,null);assert.equal(renderer.autoClear,true);
 atlas.begin(['a','b']);atlas.flush();assert.equal(copies,0);assert.equal(draws,1);
 assert.equal(atlas.frameReads,0);assert.equal(atlas.frameBytes,0);assert.ok(atlas.colorTexture.isTexture);atlas.dispose();
});
test('GPU-only atlases support a bounded crowd without raising the CPU readback limit',()=>{
 const renderer={},atlas=new GpuCrewAtlas(renderer,128),ids=Array.from({length:100},(_,i)=>'a'+i);try{atlas.begin(ids);for(const id of ids)atlas.region(id);assert.equal(atlas.regions.size,100);assert(atlas.target.width*atlas.target.height*12<=48*1048576);assert.throws(()=>atlas.begin(Array.from({length:257},(_,i)=>i)),/bounded/);}finally{atlas.dispose();}
});
test('larger enemy rasters retain the same 48 MiB GPU atlas ceiling',()=>{const atlas=new GpuCrewAtlas({},192);try{atlas.begin(Array.from({length:atlas.maxTiles},(_,i)=>i));assert(atlas.target.width*atlas.target.height*12<=48*1048576);assert.equal(atlas.maxTiles,100);}finally{atlas.dispose();}});
test('GPU billboard color and depth use the same bounded tile coordinates',()=>{
 const target=new THREE.WebGLRenderTarget(512,512);target.depthTexture=new THREE.DepthTexture(512,512);const color=new THREE.Texture();
 const region={x:128,y:256,width:128,height:128},mesh=createHeroSurface({size:128},{target,region,colorTexture:color});
 assert.equal(mesh.material.uniforms.colorMap.value,color);assert.equal(mesh.material.uniforms.depthMap.value,target.depthTexture);
 assert.deepEqual(mesh.material.uniforms.depthRegion.value.toArray(),[.25,.5,.25,.25]);
 setHeroSurfaceTarget(mesh,target,{...region,x:256},color);assert.deepEqual(mesh.material.uniforms.depthRegion.value.toArray(),[.5,.5,.25,.25]);
 disposeHeroSurface(mesh);target.dispose();color.dispose();
});

test('GPU atlas disposal during program preparation cannot submit a late draw',async()=>{
 let finish,target=null,draws=0;
 const renderer={getRenderTarget:()=>target,setRenderTarget:t=>target=t,compileAsync:()=>new Promise(r=>finish=r),initRenderTarget(){},copyTextureToTexture(){},render(){draws++;}};
 const atlas=new GpuCrewAtlas(renderer,32);atlas.begin(['a']);let disposed=0;atlas.material.addEventListener('dispose',()=>disposed++);
 const warming=atlas.warmup();atlas.dispose();finish();await warming;atlas.dispose();assert.equal(draws,0);assert.equal(disposed,1);
});
