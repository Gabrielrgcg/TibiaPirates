import {PreparationBudget} from '../../naval/src/preparation-budget.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import * as THREE from '../../naval/vendor/three/three.module.min.js';
import {StreamedCoastWorld} from '../src/streamed-coast-world.mjs';import {STOREY_HEIGHT,GROUND_HEIGHT} from '../src/coast-world.mjs';
test('optional mainland world streams nearby regions and releases distant meshes and textures',async()=>{
 const regions=Array.from({length:8},(_,i)=>({x:i*128,y:0,width:128,height:128,filename:`w${i}_0/world.json`,atlas:`w${i}_0/world-atlas.png`,revision:'b'.repeat(64)})),m={version:2,chunkSize:256,pixelsPerTile:32,tileSize:1,worldHeight:512,origin:{x:64,y:448},floors:[0,7],commandBytes:6,sectors:[[0,6]],chunks:[[0,0,0,0,1]],atlas:{filename:'atlas.png',width:1024,height:32,sprites:1,revision:'a'.repeat(64)},water:{filename:'water.png',width:32,height:32},overview:{filename:'overview.png',x:0,y:0,width:256,height:256,stride:32},worldRegions:regions};
 const calls=[],scene=new THREE.Scene();let closed=0;
 const view=new StreamedCoastWorld(scene,{fetchImpl:async url=>{calls.push(url);const i=Number(/w(\d+)_0/.exec(url)?.[1]??0),world={version:1,storeyHeight:STOREY_HEIGHT,groundHeight:GROUND_HEIGHT,origin:{x:i*128,y:128},revision:'b'.repeat(64),atlas:{filename:'world-atlas.png',width:1020,height:34},materials:[[0,0,0]],chunks:[{x:0,y:0,records:[[0,0,7,22,0,1,0,0,0,0]]}]};return new Response(JSON.stringify(url.endsWith('manifest.json')?m:world));},decode:async()=>({width:1020,height:34,close(){closed++;}}),byteBudget:10000});
 try{view.source('/coastal-native/mainland/manifest.json');await view.loading;
  const native={url:view.url,manifest:view.manifest},additional=[],reuse=new StreamedCoastWorld(scene,{fetchImpl:async url=>{additional.push(url);return new Response(JSON.stringify(m));}});
  try{reuse.source(native.url,native);assert.equal(reuse.manifest,native.manifest);assert.deepEqual(additional,[]);
   reuse.source('/other/manifest.json',native);await reuse.loading;assert.deepEqual(additional,['/other/manifest.json']);
  }finally{reuse.dispose();}
  for(let i=0;i<5;i++){view.update(new THREE.Vector3(1,2,-127));await new Promise(r=>setImmediate(r));}assert.equal(view.error,null);assert.ok(view.chunks.length>0);assert.ok(calls.filter(u=>u.includes('/w')).every(u=>/w[01]_0/.test(u)));assert.ok(view.bytes<=10000);
  for(let i=0;i<5;i++){view.update(new THREE.Vector3(900,2,-127));await new Promise(r=>setImmediate(r));}assert.ok(closed>=1);assert.ok([...view.regions.keys()].every(k=>!k.startsWith('w0_')));view.dispose();assert.equal(view.bytes,0);assert.equal(view.stats.textureBytes,0);assert.equal(scene.children.length,0);
 }finally{view.dispose();}
});

test('cold handoff defers outer region files and resumes prefetch while stationary',()=>{
 const world=new StreamedCoastWorld(new THREE.Scene(),{fetchImpl:async()=>new Response('',{status:404})});
 world.url='/map/manifest.json';world.manifest={worldRegions:[0,32].map((x,i)=>({x,y:0,width:16,height:16,filename:'w'+i+'_0/world.json',revision:'a'.repeat(64)}))};
 const eye=new THREE.Vector3(1,2,-1);
 try{
  world.prioritizeEntry=true;world.update(eye);assert.deepEqual([...world.regions.keys()],['w0_0/world.json']);
  world.prioritizeEntry=false;world.update(eye);assert.equal(world.regions.size,2);
  world.prioritizeEntry=true;world.update(eye);assert.equal(world.regions.size,2,'warm regions stay resident');
 }finally{world.dispose();}
});

test('descending at the same position drops terrain beyond cave fog and restores it on ascent',()=>{
 const world=new StreamedCoastWorld(new THREE.Scene(),{fetchImpl:async()=>new Response('',{status:404})});
 const eye=new THREE.Vector3(1,2,-1);
 world.url='/map/manifest.json';world.manifest={worldRegions:[0,38].map((x,i)=>({x,y:0,width:16,height:16,filename:'w'+i+'_0/world.json',revision:'a'.repeat(64)}))};
 try{
  world.floor=7;world.update(eye);assert.equal(world.regions.size,2);
  world.floor=8;world.update(eye);assert.deepEqual([...world.regions.keys()],['w0_0/world.json']);
  world.floor=7;world.update(eye);assert.equal(world.regions.size,2);
 }finally{world.dispose();}
});

test('terrain building leaves scenery preparation time while travelling after entry',()=>{
 const world=new StreamedCoastWorld(new THREE.Scene()),eye=new THREE.Vector3(1,2,-1);
 let t=0,scenerySteps=0;
 const budget=new PreparationBudget(4,()=>t);
 world.manifest={worldRegions:[{x:0,y:0,width:64,height:64,filename:'near'}]};
 world.regions.set('near',{supportBounds:[],update(_eye,b){while(b.available)t+=.25;}});
 world.scenery.source=()=>{};world.scenery.index={};
 world.scenery.update=(_eye,_supports,b)=>{if(b.available){scenerySteps++;t+=.25;}};
 world.update(eye,budget);
 assert.ok(scenerySteps>0);assert.ok(t<=4);
});

test('terrain for the approaching region runs before distant unfinished chunks in the current region',()=>{
 const world=new StreamedCoastWorld(new THREE.Scene()),order=[];
 const regions=[{x:0,y:0,width:32,height:32,filename:'current'},{x:32,y:0,width:32,height:32,filename:'next'}];
 world.manifest={worldRegions:regions};world.scenery.source=()=>{};world.scenery.update=()=>{};
 for(const [i,r] of regions.entries())world.regions.set(r.filename,{supportBounds:[],get pendingDistance(){return i===0?26:4;},update(){order.push(r.filename);}});
 world.update(new THREE.Vector3(28,2,-10));
 assert.deepEqual(order,['next','current']);
});

test('dense entry terrain can use the unused shares of distant regions inside the same total budget',()=>{
 const world=new StreamedCoastWorld(new THREE.Scene(),{byteBudget:2400});
 const regions=[0,16,24,32].map((x,i)=>({x,y:0,width:16,height:16,filename:'r'+i,textureBytes:100}));
 world.manifest={worldRegions:regions};world.scenery.source=()=>{};world.scenery.update=()=>{};
 for(const [i,r] of regions.entries())world.regions.set(r.filename,{near:i===0?[{d:0,bytes:500},{d:7,bytes:400},{d:18,bytes:800}]:[],supportBounds:[],update(){}});
 for(const prioritize of [true,false]){
  world.prioritizeEntry=prioritize;world.update(new THREE.Vector3(1,2,-1));
  const budgets=[...world.regions.values()].map(view=>view.byteBudget);
  assert(budgets[0]>=900,'both entry chunks must fit');
  assert(budgets.slice(1).every(n=>n>0),'outer regions can still prefetch');
  assert(budgets.reduce((a,b)=>a+b,0)<=world.byteBudget);
 }
});
