import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareWorldEntry} from '../web/world-loading.mjs';
import {RigidEquipment} from '../../naval/src/rigid-equipment.mjs';
import {WorldAppearances,openWorldSpritePainters} from '../web/appearance.mjs';

test('native actors and player outfits await one open catalog and retain separate frame caches',async()=>{
 let opens=0,finish;
 const store={open(){opens++;return new Promise(ok=>finish=ok);}};
 const native={sprites:store,frames:new Map()},painters=openWorldSpritePainters(native);
 assert.equal(opens,1);assert.equal(painters.outfits.sprites,store);
 assert.equal(painters.outfits.ready,native.ready);assert.notEqual(painters.outfits.frames,native.frames);
 finish();await painters.outfits.ready;
});


test('entry shows the first complete model frame and waits for collision without loading native tiles',async()=>{
 let frames=0;
 const r={perspective:{firstWorldShown:false},landStatus:()=>({landLoading:frames<3}),
  get nativeCoastView(){throw Error('native tiles accessed during 3D entry');}};
 await prepareWorldEntry(r,{nextFrame:async()=>{},now:()=>frames,frame(){assert(r.entryLoading);frames++;r.perspective.firstWorldShown=frames>=2;}});
 assert.equal(frames,3);assert.equal(r.entryLoading,false);
});
test('model entry surfaces GPU errors and times out when the scene cannot present',async()=>{
 for(const failure of ['WebGL unavailable',null]){
  const r={cameraError:failure,landStatus:()=>({})};let t=0;
  await assert.rejects(prepareWorldEntry(r,{now:()=>t,nextFrame:async()=>{t+=5;},frame(){},timeoutMs:10}),failure?/WebGL unavailable/:/3D.*timed out/);
  assert.equal(r.entryLoading,false);
 }
});

test('world models start without a dedicated sprite WebGL context or raster target',()=>{
 const sprites=()=>({dispose(){}}),appearance=new WorldAppearances({dispose(){}},{native:sprites(),outfits:sprites()},{retain(){}});
 const equipment=new RigidEquipment(undefined,{modelsOnly:true});
 for(const drawable of [appearance,equipment]){
  assert.equal(drawable.renderer,undefined);assert.equal(drawable.target,undefined);
  drawable.dispose();
 }
});
