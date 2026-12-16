import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import * as THREE from '../../naval/vendor/three/three.module.min.js';
import {FishingRenderer} from '../src/renderer.mjs';import {CameraController} from '../src/camera.mjs';import {PerspectiveRenderer} from '../src/perspective-renderer.mjs';
import {FishingCompetition} from '../src/competition.mjs';import {installCanvas} from '../../naval/test/helpers/canvas.mjs';
import {krakenReviewExpedition} from '../scripts/preview-kraken-encounter.mjs';import {setupKrakenReview} from '../src/development-kraken.mjs';
const models=JSON.parse(readFileSync(new URL('../assets/creatures.json',import.meta.url)));
test('perspective shares interpolation and poses without painting the inactive classic world',t=>{
 const browser=installCanvas(t),f=krakenReviewExpedition(),actor=f.join('p');f.start();
 const r=new FishingRenderer(browser.makeCanvas(),{},models,{useWorker:false,outfitPainter:{draw(){}}});t.after(()=>r.dispose());
 let paints=0,frames=0,rendered;r.painter.draw=()=>paints++;r.cameraController=new CameraController();r.cameraController.select('third',0);
 r.perspective={canvas:{style:{}},render(frame){rendered=frame;frames++;},dispose(){}};r.update(f.snapshot(),actor.id);r.frame(r.received+1000);
 assert.equal(frames,1);assert.equal(paints,0);assert.ok(r.viewArms.length===8);assert.equal(rendered.player.id,actor.id);assert.equal(rendered.state,r.viewState);
 setupKrakenReview(f,'grabs');r.update(f.snapshot(),actor.id);r.frame(r.received);assert.equal(r.cameraController.mode,'third');
 const arm=r.viewArms.find(a=>a.target?.actorId===actor.id);assert.ok(arm);const a=r.viewState.crew.find(a=>a.id===actor.id),p=r.crewPosition(a,r.viewShips[0],1),pose=r.tentaclePose(arm,{smooth:true}),tip=pose.pose.points.at(-1),scale=arm.reach/224;
 assert.ok(Math.abs(p.x-arm.x-tip.x*scale)<1e-6);assert.ok(Math.abs(p.z-r.seaLevelAt(arm)-pose.offset-tip.z*scale)<1e-6);
 r.toggleChart();r.frame(r.received+500);assert.equal(r.overview,false);assert.equal(r.cameraController.chart,false);
 f.krakens.close(f.time);f.krakenPlayers.close();f.respawnActor(actor);r.update(f.snapshot(),actor.id);r.frame(r.received+1000);
 r.toggleChart();r.frame(r.received+1500);assert.equal(r.overview,true);assert.equal(r.cameraController.chart,true);
 r.toggleChart();r.frame(r.received+1000);assert.equal(r.cameraController.mode,'third');
});
test('competition cameras follow the local actor team and do not add input or state authority',t=>{
 const browser=installCanvas(t),f=new FishingCompetition({seed:42}),actor=f.join('p',{team:'coral'});f.start();
 const r=new FishingRenderer(browser.makeCanvas(),{},models,{useWorker:false,outfitPainter:{draw(){}}});t.after(()=>r.dispose());
 let own;r.painter.draw=()=>{};r.cameraController=new CameraController();r.cameraController.select('third',0);r.perspective={canvas:{style:{}},render(frame){own=frame.own;},dispose(){}};
 r.update(f.snapshot(),actor.id);r.frame(r.received+1000);assert.equal(own.team,'coral');const before=JSON.stringify(f.snapshot());r.cameraLook(100,40);r.cameraZoom(100);assert.equal(JSON.stringify(f.snapshot()),before);
});
test('perspective ray picking returns nearest geometry with its authoritative source id',()=>{
 const geometry=new THREE.BoxGeometry(1,1,1),material=new THREE.MeshBasicMaterial(),mesh=new THREE.InstancedMesh(geometry,material,2);
 try{
  mesh.setMatrixAt(0,new THREE.Matrix4().makeTranslation(0,0,-4));mesh.setMatrixAt(1,new THREE.Matrix4().makeTranslation(0,0,-8));mesh.updateMatrixWorld();
  const context={width:100,height:100,camera:new THREE.PerspectiveCamera(70,1,.025,250),pointer:new THREE.Vector2(),raycaster:new THREE.Raycaster(),batches:new Map([['Cube',{mesh,owners:[{type:'object',object:{id:'harpoon-port'},shipId:'s'},{type:'creature',creature:{id:'fish'}}]}]])};
  context.ray=PerspectiveRenderer.prototype.ray;
  context.frame={};let raycasts=0;const intersect=context.raycaster.intersectObjects.bind(context.raycaster);context.raycaster.intersectObjects=(...args)=>{raycasts++;return intersect(...args);};
  const hit=PerspectiveRenderer.prototype.pick.call(context,50,50);assert.equal(hit.object.id,'harpoon-port');assert.ok(hit.point.y>3&&hit.point.y<4);
  assert.equal(PerspectiveRenderer.prototype.pick.call(context,50,50,owner=>owner.type==='creature'),null,'a solid nearer object occludes creature picking');
  assert.equal(raycasts,1,'aiming and selection share one intersection query for the same frame/pixel');
  mesh.setMatrixAt(0,new THREE.Matrix4().makeTranslation(5,0,-4));mesh.boundingSphere=null;
  context.frame={};
  assert.equal(PerspectiveRenderer.prototype.pick.call(context,50,50).creature.id,'fish');
 }finally{geometry.dispose();material.dispose();mesh.dispose();}
});
