import {finishSinkingAftermath} from './helpers/sinking-aftermath.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {BountyCampaign} from '../src/bounty-campaign.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
import {BOSS_DEFEAT} from '../src/arcade-rules.mjs';
import {SINKING} from '../src/sinking.mjs';
import * as THREE from '../vendor/three/three.module.min.js';
import {BossDefeatDirector,bossDefeatShot,interpolateDefeatShot} from '../src/boss-defeat-camera.mjs';
import {shipClass} from '../src/ship-classes.mjs';

function fixture(t){const store=new BountyStore(),world=new BountyCampaign({store});t.after(()=>store.close());world.join('p',{profileId:'p'});assert.equal(world.campaignCommand('p',{action:'create',slot:1}).ok,true);world.campaignPhase='combat';return {store,world,boss:world.ships[1]};}
const advance=(w,seconds)=>{for(let t=0;t<seconds-1e-7;t+=.1)w.step(Math.min(.1,seconds-t));};
const ready=w=>w.campaignCommand('p',{action:'defeat-camera-ready',sceneId:w.defeatCutscene.id});

test('a fatal hull hit holds the actual boss afloat until a framed-camera acknowledgement',t=>{
 const {world:w,boss,store}=fixture(t);w.damage(boss,99999,'azure');w.settle();
 assert.equal(w.campaignPhase,'boss-defeat');assert.equal(boss.sinking,0);assert.notEqual(boss.phase,'sinking');assert.equal(boss.loss,null);
 assert.equal(ready(w).ok,false,'a client cannot start sinking before the minimum framing time');
 advance(w,10);assert.equal(boss.sinking,0);assert.equal(store.load('p').gold,0);assert.equal(w.receipt,null);
 assert.equal(w.campaignCommand('p',{action:'sail',act:0}).ok,false);
 assert.equal(w.campaignCommand('intruder',{action:'defeat-camera-ready',sceneId:w.defeatCutscene.id}).ok,false);
 assert.equal(w.campaignCommand('p',{action:'defeat-camera-ready',sceneId:'stale'}).ok,false);
 assert.equal(ready(w).ok,true);assert.equal(boss.phase,'sinking');assert.equal(boss.sinking,0);assert.ok(boss.loss);
 advance(w,SINKING.duration-.1);assert.equal(w.campaignPhase,'boss-defeat');assert.equal(w.receipt,null);
 advance(w,.1+BOSS_DEFEAT.holdSeconds);assert.equal(w.campaignPhase,'reward');assert.ok(w.receipt.paid>0);
 const gold=store.loadCampaign('p',w.profile.id).gold;assert.ok(gold>0);advance(w,20);assert.equal(store.loadCampaign('p',w.profile.id).gold,gold);assert.equal(ready(w).ok,false);
});
test('crew defeat also ends in a ship sinking and the cinematic does not reduce the earned rating',t=>{
 const {world:w,boss}=fixture(t);w.time=120;
 for(const actor of w.crew.filter(a=>a.team==='coral'))w.killActor(actor,'test','azure');w.settle();
 assert.equal(w.campaignPhase,'boss-defeat');assert.equal(boss.sinking,0);
 advance(w,BOSS_DEFEAT.travelSeconds);assert.equal(ready(w).ok,true);
 advance(w,SINKING.duration+BOSS_DEFEAT.holdSeconds);assert.equal(w.campaignPhase,'reward');assert.equal(w.receipt.seconds,120);assert.equal(boss.sinking,SINKING.duration);
});
test('simultaneous destruction still loses the expedition and never enters the victory sequence',t=>{
 const {world:w,store}=fixture(t);w.damageHulls([{ship:w.ships[0],amount:99999,attackingTeam:'coral'},{ship:w.ships[1],amount:99999,attackingTeam:'azure'}]);w.settle();
 finishSinkingAftermath(w);assert.equal(w.campaignPhase,'defeat');assert.equal(store.load('p').gold,0);
});
test('defeat shot frames every boss hull on desktop and mobile, and interpolation has exact endpoints',t=>{
 const {store}=fixture(t);
 for(let index=0;index<6;index++)for(const aspect of [1100/800,390/844]){
  const boss=new BountyCampaign({store,index}).ships[1],shot=bossDefeatShot(boss,55,aspect),cls=shipClass(boss);
  const camera=new THREE.PerspectiveCamera(55,aspect,.025,150);camera.position.set(shot.position.x,shot.position.z,-shot.position.y);camera.quaternion.copy(shot.rotation);camera.updateMatrixWorld();
  const frustum=new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  for(const x of [-cls.length/2,cls.length/2])for(const y of [-cls.beam/2,cls.beam/2])for(const z of [0,10]){
   const c=Math.cos(boss.heading),s=Math.sin(boss.heading);assert.ok(frustum.containsPoint(new THREE.Vector3(boss.x+x*c-y*s,z,-boss.y-x*s-y*c)),`act ${index}, aspect ${aspect}`);
  }
  const from={...shot,position:{x:0,y:0,z:4},fov:70};assert.deepEqual(interpolateDefeatShot(from,shot,0).position,from.position);assert.deepEqual(interpolateDefeatShot(from,shot,1).position,shot.position);
 }
});
test('the client cannot acknowledge until the completed shot has actually been rendered',t=>{
 const {world:w}=fixture(t);w.damage(w.ships[1],99999,'azure');w.settle();advance(w,3);
 const state=w.snapshot(),camera=new THREE.PerspectiveCamera(70,1100/800,.025,150);camera.position.set(30,8,20);camera.lookAt(0,0,0);camera.updateMatrixWorld();
 const renderer={width:1100,height:800,unit:32,zoom:1,zoomLimits:{minimum:.1,maximum:2},camera:{x:0,y:0,zoom:1},cameraController:{preferred:'third'},perspectiveActive:true,perspective:{camera},presentation:{value:{fov:70}},followPlayer(){}};
 const handle={renderer,session:{seatId:w.crew.find(a=>!a.bot).id,team:'azure'}},director=new BossDefeatDirector();
 assert.equal(director.update(handle,state,0),false);assert.equal(director.update(handle,state,3000),false);
 const view=renderer.cinematicView;camera.position.set(view.position.x,view.position.z,-view.position.y);camera.quaternion.copy(view.rotation);camera.fov=view.fov;renderer.perspective.lastCinematicSceneId=view.sceneId;
 assert.equal(director.update(handle,state,3001),true);assert.equal(renderer.presentation.value.fov,70);
 state.campaign.phase='reward';director.update(handle,state,3100);assert.equal(renderer.cinematicView,null);assert.equal(renderer.cameraController.preferred,'third');
});
test('P45 fallback waits for its real pan and cinematic zoom before releasing the ship',t=>{
 const {world:w}=fixture(t);w.damage(w.ships[1],99999,'azure');w.settle();advance(w,3);
 const state=w.snapshot(),renderer={width:390,height:844,unit:32,zoom:1,zoomLimits:{minimum:1/1.2,maximum:1/.6},camera:{x:56,y:96,zoom:1},cameraController:{preferred:'p45',p45Distance:24},perspective:null,presentation:{value:{fov:70}},followPlayer(){}};
 const handle={renderer,session:{seatId:w.crew.find(a=>!a.bot).id,team:'azure'}},director=new BossDefeatDirector();
 assert.equal(director.update(handle,state,0),false);assert.equal(director.update(handle,state,3000),false);
 Object.assign(renderer.camera,renderer.cinematicTarget,{zoom:renderer.cinematicZoom});assert.equal(director.update(handle,state,3001),true);
 state.campaign.phase='reward';director.update(handle,state,3100);assert.equal(renderer.cinematicZoom,null);assert.equal(renderer.zoom,1);
});
