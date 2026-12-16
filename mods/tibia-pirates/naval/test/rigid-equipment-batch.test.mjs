import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../vendor/three/three.module.min.js';
import {RigidEquipment} from '../src/rigid-equipment.mjs';
import {installCanvas} from './helpers/canvas.mjs';

test('visible equipment misses share one bounded readback in first-draw pose order',t=>{
 const {context}=installCanvas(t),uploads=[],reads=[];context.putImageData=data=>uploads.push(new Uint8ClampedArray(data.data));
 let target=null;const renderer={getRenderTarget:()=>target,setRenderTarget:t=>target=t,getClearColor:c=>c.set(0),getClearAlpha:()=>0,setClearColor(){},clear(){},render(){},
  readRenderTargetPixels(t,x,y,w,h,raw){reads.push({w,h});for(let row=0;row<h;row++)for(let col=0;col<w;col++)raw.set([col%128,row%128,23,255],(row*w+col)*4);}};
 const equipment=new RigidEquipment(renderer);t.after(()=>equipment.dispose());equipment.assets.set('test',new T.Group());
 const requests=[{name:'test',heading:.231,pitch:.1},{name:'test',heading:.232,pitch:.1},{name:'test',heading:1.2,pitch:.2}];
 equipment.prepareP45(requests);assert.equal(reads.length,1);assert.equal(uploads.length,2);assert.equal(equipment.frameImages.size,2);assert.equal(equipment.instances.get('raster:test').root.rotation.y,1.2);
 assert.deepEqual([...uploads[0].subarray(0,4)],[0,127,23,255]);assert.deepEqual(uploads[0],uploads[1]);
 for(const r of requests)equipment.draw(context,r.name,r.heading,r.pitch,0,0,1);
 assert.equal(reads.length,1);equipment.prepareP45(requests);assert.equal(reads.length,1);
 const many=Array.from({length:80},(_,i)=>({name:'test',heading:2+i/10,pitch:0}));equipment.prepareP45(many);assert.ok(equipment.frameImages.size<=64);assert.ok(equipment.images.size<=96);
 for(const r of many)equipment.draw(context,r.name,r.heading,r.pitch,0,0,1);
 assert.ok(equipment.images.size<=96);assert.equal(target,null);const atlas=equipment.readback.target;let freed=0;atlas.addEventListener('dispose',()=>freed++);equipment.dispose();assert.equal(freed,1);assert.equal(equipment.frameImages.size,0);
});

test('P45 equipment keeps completed images while poses read asynchronously and isolates owners',async t=>{
 const {context}=installCanvas(t);let current=null,sync=0,asyncReads=0,finish;
 const renderer={getRenderTarget:()=>current,setRenderTarget:v=>current=v,getClearColor:c=>c.set(0),getClearAlpha:()=>0,setClearColor(){},clear(){},render(){},
  readRenderTargetPixels(t,x,y,w,h,raw){sync++;raw.fill(255);},
  readRenderTargetPixelsAsync(t,x,y,w,h,raw){asyncReads++;return new Promise(resolve=>{finish=()=>{raw.fill(128);resolve();};});}};
 const equipment=new RigidEquipment(renderer);t.after(()=>equipment.dispose());equipment.assets.set('test',new T.Group());
 const request=(id,heading)=>({id,name:'test',heading,pitch:0}),draw=r=>{let result;context.drawImage=image=>result=image;equipment.draw(context,r.name,r.heading,r.pitch,0,0,1,1,r.id);return result;};
 const first=request('one',0),second=request('two',1);equipment.prepareP45([first,second]);const a=draw(first),b=draw(second);assert.notEqual(a,b);assert.equal(sync,1);
 const turn=request('one',.2);equipment.prepareP45([turn,second]);assert.equal(asyncReads,1);assert.equal(sync,1);assert.equal(draw(turn),a);assert.equal(draw(second),b);
 const latest=request('one',.4);equipment.prepareP45([latest,second]);assert.equal(asyncReads,1);assert.equal(sync,1);assert.equal(draw(latest),a);
 const fresh=request('three',.6);equipment.prepareP45([latest,second,fresh]);const c=draw(fresh);assert.ok(c);assert.notEqual(c,a);assert.equal(sync,2);assert.equal(asyncReads,1);
 finish();await equipment.readback.pendingRead;equipment.prepareP45([latest,second,fresh]);assert.equal(asyncReads,2);assert.equal(sync,2);assert.notEqual(draw(latest),a);assert.equal(draw(second),b);assert.equal(draw(fresh),c);
 finish();await equipment.readback.pendingRead;equipment.prepareP45([latest,second,fresh]);assert.equal(asyncReads,2);assert.equal(sync,2);assert.ok(equipment.completedImages.size<=64);
});

test('P45 equipment rejects late completions after world replacement or disposal',async t=>{
 const {context}=installCanvas(t);let target=null,finish,sync=0;
 const renderer={getRenderTarget:()=>target,setRenderTarget:v=>target=v,getClearColor:c=>c.set(0),getClearAlpha:()=>0,setClearColor(){},clear(){},render(){},
  readRenderTargetPixels(t,x,y,w,h,raw){sync++;raw.fill(255);},readRenderTargetPixelsAsync(t,x,y,w,h,raw){return new Promise(resolve=>{finish=()=>{raw.fill(64);resolve();};});}};
 const equipment=new RigidEquipment(renderer);t.after(()=>equipment.dispose());equipment.assets.set('test',new T.Group());
 const r=heading=>({id:'same',name:'test',heading,pitch:0});let displayed;context.drawImage=image=>displayed=image;
 equipment.prepareP45([r(0)],{generation:'old',clock:10});equipment.prepareP45([r(.2)],{generation:'old',clock:11});
 equipment.prepareP45([r(.4)],{generation:'new',clock:0});equipment.draw(context,'test',.4,0,0,0,1,1,'same');const fresh=displayed;assert.equal(sync,2);
 finish();await equipment.readback.pendingRead;equipment.prepareP45([r(.4)],{generation:'new',clock:1});equipment.draw(context,'test',.4,0,0,0,1,1,'same');assert.equal(displayed,fresh);
 equipment.prepareP45([r(.8)],{generation:'new',clock:2});const pending=equipment.readback.pendingRead;equipment.dispose();finish();await pending;assert.equal(equipment.images.size,0);assert.equal(equipment.completedImages.size,0);
});

test('changed equipment poses have a fair per-frame budget while first images remain valid',t=>{
 const {context}=installCanvas(t);let target=null,renders=0;
 const renderer={getRenderTarget:()=>target,setRenderTarget:v=>target=v,getClearColor:c=>c.set(0),getClearAlpha:()=>0,setClearColor(){},clear(){},render(){renders++;},readRenderTargetPixels(t,x,y,w,h,raw){raw.fill(255);}};
 const equipment=new RigidEquipment(renderer);t.after(()=>equipment.dispose());equipment.assets.set('test',new T.Group());
 const requests=Array.from({length:10},(_,i)=>({id:'gun'+i,name:'test',heading:i,pitch:0}));equipment.prepareP45(requests,{maxUpdates:2});assert.equal(equipment.frameImages.size,10);
 const turned=requests.map(r=>({...r,heading:r.heading+.2}));let before=renders;
 equipment.prepareP45(turned,{maxUpdates:2});assert.equal(renders-before,2);assert.equal(equipment.frameImages.size,10);
 for(let n=0;n<8;n++){before=renders;equipment.prepareP45(turned,{maxUpdates:2});assert.ok(renders-before<=2);}
 for(const r of turned)assert.equal(equipment.completedImages.get(r.id).key,equipment.imageKey(r.name,r.heading,r.pitch));
 let draws=0;context.drawImage=()=>draws++;for(const r of turned)equipment.draw(context,r.name,r.heading,r.pitch,0,0,1,1,r.id);assert.equal(draws,10);
});

test('busy equipment readbacks retain their update cursor and weapon aiming bypasses the decorative limit',async t=>{
 installCanvas(t);let target=null,finish;
 const renderer={getRenderTarget:()=>target,setRenderTarget:v=>target=v,getClearColor:c=>c.set(0),getClearAlpha:()=>0,setClearColor(){},clear(){},render(){},readRenderTargetPixels(t,x,y,w,h,raw){raw.fill(255);},readRenderTargetPixelsAsync(t,x,y,w,h,raw){return new Promise(resolve=>{finish=()=>resolve(raw);});}};
 const equipment=new RigidEquipment(renderer);t.after(()=>equipment.dispose());equipment.assets.set('test',new T.Group());equipment.assets.set('pirate-heavy-mortar',new T.Group());
 const requests=Array.from({length:8},(_,i)=>({id:'shot'+i,name:'test',heading:i,pitch:0}));requests.push({id:'gun',name:'pirate-heavy-mortar',heading:0,pitch:0});equipment.prepareP45(requests);
 const turned=requests.map(r=>({...r,heading:r.heading+.2}));equipment.prepareP45(turned,{maxUpdates:2});const cursor=equipment.updateCursor;
 for(let n=0;n<4;n++)equipment.prepareP45(turned,{maxUpdates:2});assert.equal(equipment.updateCursor,cursor);
 finish();await equipment.readback.pendingRead;equipment.prepareP45(turned,{maxUpdates:0});assert.equal(equipment.completedImages.get('gun').key,equipment.imageKey('pirate-heavy-mortar',.2,0));
});

test('visible mortar demand shares one model, keeps independent barrels and rejects late scenes',async t=>{
 const {readFile}=await import('node:fs/promises');
 const {ShipWarsRenderer}=await import('../src/renderer.mjs');
 const name='pirate-heavy-mortar',bytes=await readFile(new URL('../assets/mortar/'+name+'.glb',import.meta.url));
 const responses=[];
 t.mock.method(globalThis,'fetch',url=>new Promise(resolve=>{
  assert.ok(String(url).endsWith('/'+name+'.glb'));
  responses.push(()=>resolve(new Response(bytes)));
 }));
 const originalBitmap=globalThis.createImageBitmap;
 globalThis.createImageBitmap=async()=>({width:4,height:4,close(){}});
 t.after(()=>{if(originalBitmap)globalThis.createImageBitmap=originalBitmap;else delete globalThis.createImageBitmap;});
 const host={modelsOnly:true},setup=ShipWarsRenderer.prototype.loadEquipment.call(host);
 assert.equal(responses.length,0,'street startup must not request the launcher');
 await setup;
 const e=host.equipment,scene=new T.Scene(),p={x:1,y:2,z:3};
 t.after(()=>e.dispose());
 assert.equal(e.pick({},p,0,0),null);
 const place=(id,pitch)=>e.place(scene,id,name,p,0,pitch,{id});
 assert.equal(place('one',.7),null);assert.equal(place('two',1.1),null);
 assert.equal(responses.length,1);
 const first=e.pending.get(name);responses.shift()();await first;
 const a=place('one',.7),b=place('two',1.1);
 assert.notEqual(a.getObjectByName('BarrelPivot'),b.getObjectByName('BarrelPivot'));
 assert.ok(Math.abs(b.getObjectByName('BarrelPivot').rotation.z-a.getObjectByName('BarrelPivot').rotation.z-.4)<1e-8);
 assert.deepEqual(a.position.toArray(),[1,3,-2]);assert.equal(responses.length,0);
 for(const end of ['despawn','close']){
  const model=new RigidEquipment(undefined,{modelsOnly:true});t.after(()=>model.dispose());
  model.place(scene,end,name,p,0,1,null);
  const load=model.pending.get(name);
  if(end==='close')model.dispose();else model.beginFrame();
  responses.shift()();await load;
  assert.equal(model.assets.size,0);assert.equal(model.instances.size,0);assert.equal(scene.children.length,2);
 }
 const model=new RigidEquipment(undefined,{modelsOnly:true});t.after(()=>model.dispose());
 let started,finish,closed=0;
 const decoding=new Promise(resolve=>{started=resolve;}),resume=new Promise(resolve=>{finish=resolve;});
 globalThis.createImageBitmap=async()=>{started();await resume;return {width:4,height:4,close(){closed++;}};};
 model.place(scene,'departing',name,p,0,1,null);
 const decoded=model.pending.get(name);responses.shift()();await decoding;
 model.beginFrame();finish();await decoded;
 assert.equal(model.assets.size,0);assert.equal(model.instances.size,0);assert.equal(closed,7);
 model.place(scene,'replacement',name,p,0,1,null);
 const replacement=model.pending.get(name);responses.shift()();await replacement;
 assert.ok(model.place(scene,'replacement',name,p,0,1,null));
});
