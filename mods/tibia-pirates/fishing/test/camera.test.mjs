import test from 'node:test';
import assert from 'node:assert/strict';
import {CameraController,cameraRelativeInput} from '../src/camera.mjs';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);
const carry=(id='a',extra={})=>({id,kind:'carried',collisions:0,bounces:0,...extra});
const observe=(c,m,time,extra={})=>c.observe({id:'voyage',phase:'live',actor:{krakenMotion:m,respawnSerial:c.testLife??0,...extra}},time);
const respawn=(c,time)=>{c.testLife=(c.testLife??0)+1;observe(c,null,time);};
test('manual P45 entry replaces the old orbit while retaining pitch and bounded wheel controls',()=>{
 const c=new CameraController();assert.equal(c.mode,'p45');c.select('third',0);c.look(40,30);const yaw=c.yaw,pitch=c.pitches.third;c.zoom(200);const distance=c.distance;
 c.select('p45',1);c.look(50,50);near(c.yaw,yaw);near(c.distance,distance);const p45=c.sample(2);c.select('third',2);near(c.yaw,p45.yaw);near(c.pitches.third,pitch);near(c.distance,p45.arm);
 c.zoom(99999);near(c.distance,Math.max(12,c.p45Distance));c.zoom(-99999);near(c.distance,.75);
});
test('camera walking matches view axes without changing station controls or diagonal speed',()=>{
 for(const yaw of [0,Math.PI/2,Math.PI,-Math.PI/2])for(const heading of [0,.7,2.1]){
  const m=cameraRelativeInput(yaw,1,0);near(m.moveX,-Math.sin(yaw));near(m.moveY,Math.cos(yaw));
  const local={x:m.moveX*Math.cos(heading)+m.moveY*Math.sin(heading),y:-m.moveX*Math.sin(heading)+m.moveY*Math.cos(heading)};
  near(local.x*Math.cos(heading)-local.y*Math.sin(heading),m.moveX);near(local.x*Math.sin(heading)+local.y*Math.cos(heading),m.moveY);
  near(Math.hypot(...Object.values(cameraRelativeInput(yaw,1,1))),1);
 }
 assert.deepEqual(cameraRelativeInput(.9,1,-1,'helm'),cameraRelativeInput(.9,1,-1));
 assert.deepEqual(cameraRelativeInput(.9,1,-1,'rigging'),cameraRelativeInput(.9,1,-1));
});
test('grab eases to third person and keeps the preferred settings across duplicate snapshots and impacts',()=>{
 const c=new CameraController();c.p45Distance=4;c.select('third',0);c.look(10,20);const pitch=c.pitches.third;observe(c,carry(),1);
 assert.equal(c.mode,'third');assert.ok(c.sample(1.5).arm>0);near(c.sample(2.5).arm,4);
 observe(c,carry(),3);near(c.sample(3).arm,4);observe(c,carry('a',{kind:'thrown'}),4);assert.equal(c.mode,'third');
 observe(c,carry('a',{kind:'thrown',collisions:1}),4.1);assert.equal(c.mode,'third');near(c.sample(4.7).arm,4);near(c.pitches.third,pitch);
 observe(c,carry('a',{kind:'thrown',collisions:2}),5);assert.equal(c.mode,'third');
});
test('manual mode and chart overrides stay blocked from grab until actual respawn',()=>{
 const c=new CameraController();observe(c,carry(),0);c.select('p45',.3);c.setChart(true,1);assert.equal(c.mode,'third');assert.equal(c.chart,false);
 observe(c,carry('a',{kind:'thrown',collisions:2,bounces:2}),2);observe(c,null,3);assert.equal(c.mode,'third');
 observe(c,null,4,{dead:true});assert.equal(c.mode,'third');respawn(c,5);assert.equal(c.mode,'p45');
});

test('C only cycles again after the grabbed player respawns',()=>{
 const c=new CameraController();observe(c,carry(),0);c.cycle(.4);assert.equal(c.mode,'third');assert.equal(c.preferred,'p45');
 observe(c,null,2);c.cycle(3);assert.equal(c.mode,'third');respawn(c,4);c.cycle(5);assert.equal(c.mode,'third');c.cycle(6);assert.equal(c.mode,'p45');
});

test('impacts, landing and deck death retain the lock; disconnect and new voyage release it',()=>{
 for(const outcome of ['bounce','landing','dead','disconnect','finish','voyage']){
 const c=new CameraController();observe(c,carry(),0);observe(c,carry('a',{kind:'thrown',mode:'drop'}),2);
 if(outcome==='bounce')observe(c,carry('a',{kind:'thrown',bounces:1}),3);
 if(outcome==='landing')observe(c,null,3);if(outcome==='dead')observe(c,null,3,{dead:true});
 if(outcome==='disconnect')c.observe({id:'voyage',phase:'live',actor:{disconnected:true}},3);
 if(outcome==='finish')c.observe({id:'voyage',phase:'finished',actor:{}},3);
 if(outcome==='voyage')c.observe({id:'next',phase:'live',actor:{}},3);
 const locked=!['disconnect','voyage'].includes(outcome);assert.equal(c.mode,locked?'third':'p45',outcome);near(c.sample(3.6).opacity,locked?1:0);
 }
});

test('late snapshots during a throw still lock third person without restarting duplicate transitions',()=>{
 const c=new CameraController();observe(c,carry('late',{kind:'thrown',bounces:2}),0);assert.equal(c.mode,'third');
 const arm=c.sample(.1).arm;observe(c,carry('late',{kind:'thrown',bounces:2}),.1);near(c.sample(.1).arm,arm);
 observe(c,null,2);assert.equal(c.mode,'third');respawn(c,3);assert.equal(c.mode,'p45');
});

test('respawn releases the old lock and permits a new carry with a reused arm id',()=>{
 const c=new CameraController();observe(c,carry(),0);observe(c,null,2);assert.equal(c.mode,'third');respawn(c,3);observe(c,carry(),4);assert.equal(c.mode,'third');assert.ok(c.ragdollReturn);
});

test('automatic throw framing tracks the moving home ship using naval axes and a level horizon',()=>{
 const c=new CameraController();observe(c,carry(),0);observe(c,carry('a',{kind:'thrown'}),2);
 for(let i=0;i<90;i++)c.trackShip({kind:'thrown',mode:'sea'},{x:10,y:0,z:8},{x:0,y:0,z:1.5},1/60);
 near(c.yaw,Math.PI/2);assert.ok(Math.abs(c.pitches.third-Math.atan2(6.5,10))<1e-6);
 for(let i=0;i<90;i++)c.trackShip({kind:'thrown',mode:'ship'},{x:0,y:10,z:8},{x:0,y:0,z:1.5},1/60);
 assert.ok(Math.abs(Math.cos(c.yaw)+1)<1e-6);assert.ok(c.pitches.third>0);
});
test('ship framing yields to manual look and completed impacts while the third-person lock remains',()=>{
 const c=new CameraController(),p={x:10,y:0,z:8},ship={x:0,y:0,z:1};observe(c,carry(),0);
 assert.equal(c.trackShip({kind:'carried'},p,ship,.05),false);assert.equal(c.trackShip({kind:'thrown',mode:'drop'},p,ship,.05),false);
 observe(c,carry('a',{kind:'thrown'}),2);c.look(20,10);const yaw=c.yaw;assert.equal(c.trackShip({kind:'thrown'},p,ship,.05),false);near(c.yaw,yaw);
 respawn(c,3);observe(c,carry('b'),4);assert.equal(c.trackShip({kind:'thrown',collisions:1},p,ship,.05),false);assert.equal(c.mode,'third');
});

test('a manual-look override does not suppress ship tracking in the next life and reused grip',()=>{
 const c=new CameraController();observe(c,carry(),0);c.look(10,0);respawn(c,1);observe(c,carry(),2);observe(c,carry('a',{kind:'thrown'}),4);
 assert.equal(c.trackShip({kind:'thrown'},{x:10,y:0,z:8},{x:0,y:0,z:1},.05),true);
});
