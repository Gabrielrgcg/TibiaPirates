import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../naval/vendor/three/three.module.min.js';
import {PerspectiveRenderer} from '../src/perspective-renderer.mjs';
import {WorldAppearances} from '../../world/web/appearance.mjs';
import {CAMERA_SETTINGS,CameraController} from '../src/camera.mjs';
import {PreparationBudget} from '../../naval/src/preparation-budget.mjs';

test('the cold camera can build detached terrain while its persistent lighting programs compile',()=>{
 const pending=Promise.resolve(),events=[];
 const view=Object.assign(Object.create(PerspectiveRenderer.prototype),{canvas:{style:{}},host:{
  perspectivePreparing:true,worldLights:{prepareMaterials(){events.push('lights');}}},
  batches:new Map(),outline:{},programs:{ready(){events.push('compile');this.pending=pending;return false;}},
  prepareWhileWarming(){events.push('terrain');}});
 view.render({}, {opacity:0});view.render({}, {opacity:0});
 assert.deepEqual(events,['lights','compile','terrain','terrain']);
 assert.equal(view.sceneReady,false);
});

test('visible outfit, native sprite and creature rig compile in one capture scene and detach even on failure',()=>{
 const roots=Array.from({length:3},()=>new THREE.Group()),scene=new THREE.Scene(),actor={id:'hero'},npc={id:'npc',nativeLooktype:1};
 const creature={id:'worm',terrainSupport:'creature',nativeLooktype:26};
 const painter=Object.assign(Object.create(WorldAppearances.prototype),{scene,visibleActors:[actor,npc,creature],
  creatureModels:{entry:a=>a===creature?{mesh:roots[2]}:null},
  entry:()=>({instance:{root:roots[0],update(){}}}),native:{latest:new Map([['npc',{}]])},nativeEntry:()=>({mesh:roots[1]})});
 const view={camera:{},crewAtlas:{target:{},maxTiles:64},programs:{ready(s){assert.deepEqual(s.children,roots);throw Error('compile failed');}}};
 assert.throws(()=>painter.prepareCapturePrograms(view),/compile failed/);
 assert.equal(scene.children.length,0);
});

test('World warms the atlas and outline while scene variants come from the actual room',async()=>{
 const calls=[];
 const v=Object.assign(Object.create(PerspectiveRenderer.prototype),{host:{cardinalCamera:true},
  crewAtlas:{begin(){},async warmup(){calls.push('atlas');}},outline:{async warmup(){calls.push('outline');}}});
 await v.warmup();assert.deepEqual(calls,['atlas','outline']);
});

test('prepared World standby includes nearby item art and the visible capture programs',()=>{
 const events=[],v=Object.assign(Object.create(PerspectiveRenderer.prototype),{host:{crewPosition:()=>({}),landClient:{},
  prepareWorldItems:()=>{events.push('items');return true;},outfitPainter:{prepareCapturePrograms(){events.push('actors');return true;}}},
  eye:new THREE.Vector3(),standbyNearReady:true,coast:{world:{stats:{}}},controller:{target:()=>({})},outline:{},
  prepareWorld(){},prepareLand(){},programs:{ready(){events.push('scene');return true;}}});
 v.prepareStandby({state:{}},new PreparationBudget(2,()=>0));
 assert.deepEqual(events,['items','scene','actors']);assert.equal(v.standbyProgramsReady,true);
});

test('pending shader compilation pins scene resources until the first draw can finish',()=>{
 const v=Object.create(PerspectiveRenderer.prototype);Object.assign(v,{programs:{pending:Promise.resolve()},canvas:{style:{}}});
 v.prepareWorld=()=>assert.fail('a pending compile must not retire world materials');
 v.render({}, {opacity:.5});v.prepareStandby({});assert.equal(v.sceneReady,false);assert.equal(v.canvas.style.opacity,'0.5');
});

test('standby follows P45 position/floors and prepares scenery without drawing or moving the camera',()=>{
 const v=Object.create(PerspectiveRenderer.prototype),range={floor:7,range:[7,7]},position={x:20,y:40,z:2};let updates=0,compilations=0,programsReady=false;
 const camera=new THREE.PerspectiveCamera(70,1,.025,45);camera.position.set(1,2,3);
 const world={stats:{},readyNear:()=>true,update(eye,budget){updates++;assert.deepEqual(eye.toArray(),[20,2+CAMERA_SETTINGS.eye,-40]);assert.equal(budget.deadline-budget.started,2);}};
 const scene=new THREE.Scene(),target={};
 const controller=new CameraController();controller.cardinal=true;controller.yaw=2;controller.distance=9;controller.p45Distance=4;
 Object.assign(v,{scene,outline:{color:target},programs:{ready(s,c,t){compilations++;assert.equal(s,scene);assert.equal(c,camera);assert.equal(t,target);return programsReady;}},renderer:{render(){assert.fail('standby must not draw');}},camera,multiDrawScenery:true,host:{floorVisibility:range,landClient:{},crewPosition:()=>position},controller,coast:{sync(){},world,profile:{land:true}}});
 v.prepareStandby({state:{map:{coast:{}}},player:{}},new PreparationBudget(2,()=>0));assert.equal(updates,1);assert.equal(world.floorVisibility,range);assert.deepEqual(camera.position.toArray(),[1,2,3]);assert.equal(v.backgroundPreparations,1);assert.equal(compilations,1);assert.equal(world.prioritizeEntry,true);assert.equal(world.coldEntry,true);
 programsReady=true;
 v.prepareStandby({state:{map:{coast:{}}},player:{}},new PreparationBudget(2,()=>0));assert.equal(world.prioritizeEntry,true);
 v.prepareStandby({state:{map:{coast:{}}},player:{}},new PreparationBudget(2,()=>0));assert.equal(world.prioritizeEntry,true);
 v.host.perspectivePreparing=true;v.prepareWorld({state:{map:{coast:{}}},player:{}},controller.target('p45'),new PreparationBudget(2,()=>0));
 assert.equal(world.coldEntry,true,'the request retains the same room that standby prepared');
 Object.assign(v.host,{camera:{x:20,y:40,offsetY:0},width:800,height:600});
 const frame={state:{map:{coast:{}}},player:{},u:32},pose=controller.target('p45');
 v.prepareWorld(frame,pose,new PreparationBudget(2,()=>0));
 const planes=world.loadFrustum.planes.map(p=>p.clone());
 v.firstWorldShown=true;v.prepareWorld(frame,pose,new PreparationBudget(2,()=>0));
 assert.deepEqual(world.loadFrustum.planes,planes,'warm handoffs retain the native viewport');
 assert(v.preloadCamera.position.distanceTo(new THREE.Vector3(20,2+CAMERA_SETTINGS.eye+4*Math.sin(.8),-40+4*Math.cos(.8)))<1e-9,'standby must load the aligned P45 entry view rather than the discarded orbit');
});

test('the first 3D fade finishes the nearby scene before loading distant shaders',()=>{
 const v=Object.create(PerspectiveRenderer.prototype),world={update(){},readyNear:()=>true},camera=new THREE.PerspectiveCamera();
 const controller=new CameraController();controller.cardinal=true;
 Object.assign(v,{camera,controller,presented:true,host:{cardinalCamera:true,perspectivePreparing:false,floorVisibility:{floor:7,range:[7,7]},landClient:{},crewPosition:()=>({x:20,y:40,z:2})},coast:{profile:{land:true},sync(){},world}});
 controller.select('aligned',0);
 const frame={state:{map:{coast:{}}},player:{}};
 v.prepareWorld(frame,controller.sample(.1),new PreparationBudget(2));assert.equal(world.coldEntry,true);assert.equal(world.prioritizeEntry,true);
 v.firstWorldShown=true;v.prepareWorld(frame,controller.sample(1),new PreparationBudget(2));assert.equal(world.coldEntry,false);
});

test('idle cold preparation coalesces frames and yields to input, shader compilation and camera cancellation',t=>{
 let idle,scheduled=0,calls=0;
 const prior=globalThis.requestIdleCallback;globalThis.requestIdleCallback=cb=>{idle=cb;return ++scheduled;};
 t.after(()=>{if(prior)globalThis.requestIdleCallback=prior;else delete globalThis.requestIdleCallback;});
 const v=Object.assign(Object.create(PerspectiveRenderer.prototype),{host:{perspectivePreparing:true},programs:{},prepareWorld(frame,pose,budget){
  assert.equal(frame.id,2);assert.equal(pose.arm,3);assert(budget.deadline<=budget.started+6);calls++;
 }});
 v.prepareWhenIdle({id:1},{arm:1});v.prepareWhenIdle({id:2},{arm:3});assert.equal(scheduled,1);
 idle({timeRemaining:()=>12});assert.equal(calls,1);
 for(const reason of ['busy','compiling','cancelled']){
  v.prepareWhenIdle({id:2},{arm:3});v.programs.pending=reason==='compiling';v.host.perspectivePreparing=reason!=='cancelled';
  idle({timeRemaining:()=>reason==='busy'?0:12});assert.equal(calls,1);v.programs.pending=false;
 }
});

test('standby compiles the same terrain shadow variants used by the presented world',()=>{
 const events=[],v=Object.assign(Object.create(PerspectiveRenderer.prototype),{host:{landClient:{world:{}},crewPosition:()=>({}),worldLights:{prepareMaterials(view,meshes){events.push(['lights',...meshes]);}}},
  programs:{ready(){events.push(['compile']);}},coast:{chunks:[1],world:{chunks:[2],stats:{}}},landScene:{mesh:3},outline:{},controller:{target:()=>({})},prepareWorld(){},prepareLand(){}});
 v.prepareStandby({state:{},player:{}},new PreparationBudget(2,()=>0));
 assert.deepEqual(events,[['lights',1,2,3],['compile']]);
});

test('first-switch actor captures prepare while data streams and stop once the capture programs are ready',()=>{
 const v=Object.create(PerspectiveRenderer.prototype),camera=new THREE.PerspectiveCamera(),calls=[];
 Object.assign(v,{camera,host:{cardinalCamera:false},visibility:{update(){}},programs:{},positionCamera(){},crew(){calls.push('capture');this.programs.pending=calls.length===1;}});
 const frame={},pose={opacity:0};
 v.prepareEntryActors(frame,pose);assert.equal(v.entryActorsReady,false);
 v.programs.pending=false;v.prepareEntryActors(frame,pose);assert.equal(v.entryActorsReady,true);
 v.prepareEntryActors(frame,pose);assert.equal(calls.length,2);
});

test('visible 3D spends idle time on approaching scenery and stops when returning to P45',t=>{
 let idle,calls=0;
 const prior=globalThis.requestIdleCallback;globalThis.requestIdleCallback=cb=>{idle=cb;return 1;};
 t.after(()=>{if(prior)globalThis.requestIdleCallback=prior;else delete globalThis.requestIdleCallback;});
 const view=Object.assign(Object.create(PerspectiveRenderer.prototype),{host:{perspectiveActive:true,cameraController:{mode:'third'}},firstWorldShown:true,programs:{},prepareWorld(){calls++;}});
 view.prepareWhenIdle({},{});assert.ok(idle);idle({timeRemaining:()=>8});assert.equal(calls,1);
 view.prepareWhenIdle({},{});view.host.cameraController.mode='p45';idle({timeRemaining:()=>8});assert.equal(calls,1);
});
