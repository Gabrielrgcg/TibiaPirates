import test from 'node:test';
import assert from 'node:assert/strict';
import {P45Navigation,combatZoomFloor,weaponCameraRange} from '../src/p45-navigation.mjs';
import {ShipWarsRenderer} from '../src/renderer.mjs';
import {PresentationSettings} from '../src/presentation-settings.mjs';

const viewport={width:1200,height:800,unit:26,zoom:1};
const advance=(camera,options={},frames=120)=>{for(let i=0;i<frames;i++)camera.step(1/60,{...viewport,...options});return camera;};
test('edge scroll accelerates, respects logical bounds and returns without overshoot',()=>{
 const c=new P45Navigation();c.pointer={x:1199,y:400};
 c.step(1/60,viewport);const first=c.velocity.x;c.step(1/60,viewport);assert.ok(c.velocity.x>first&&first>0);
 advance(c,{},600);assert.ok(c.offset.x>0);assert.ok(c.offset.x<=1200/4/26+1e-9);
 c.pointer=null;let previous=c.offset.x;
 for(let i=0;i<300;i++){c.step(1/60,viewport);assert.ok(c.offset.x>=0&&c.offset.x<=previous+1e-9);previous=c.offset.x;}
 assert.ok(previous<.001);
});
test('weapons hold offset and preserve their full existing targeting ranges',()=>{
 for(const kind of ['cannon','harpoon','mortar']){
  const c=new P45Navigation(),range=weaponCameraRange(kind);c.pointer={x:1199,y:1};
  advance(c,{weaponRange:range},1800);assert.ok(Math.hypot(c.offset.x,c.offset.y)<=range+1e-8);assert.ok(Math.hypot(c.offset.x,c.offset.y)>range*.99);
  c.pointer=null;const held={...c.offset};advance(c,{weaponRange:range});assert.deepEqual(c.offset,held);
  advance(c,{},1);assert.ok(Math.hypot(c.offset.x,c.offset.y)<Math.hypot(held.x,held.y));
 }
});
test('disabled scrolling, drag, resize and recenter share the same bounded offset',()=>{
 const c=new P45Navigation();c.pointer={x:1199,y:400};advance(c,{enabled:false});assert.deepEqual(c.offset,{x:0,y:0});
 c.drag(-10000,10000,viewport);assert.ok(Math.hypot(c.offset.x/(1200/4/26),c.offset.y/(800/4/26))<=1+1e-8);
 advance(c,{width:390,height:844,enabled:false},1);assert.ok(Math.abs(c.offset.x)<=390/4/26);
 c.reset();assert.deepEqual(c.offset,{x:0,y:0});assert.deepEqual(c.velocity,{x:0,y:0});
});
test('combat world coverage is bounded on wide, portrait and high-DPR screens',()=>{
 for(const [width,height]of [[1920,960],[3440,1440],[390,844]]){
  const zoom=combatZoomFloor(width,height,26);assert.ok(width/(26*zoom)<=90+1e-9);assert.ok(height/(26*zoom)<=55+1e-9);
  assert.equal(zoom,combatZoomFloor(width,height,26));
 }
 assert.equal(weaponCameraRange('harpoon'),42);assert.equal(weaponCameraRange('mortar'),70);assert.equal(weaponCameraRange('cannon'),19*2.65);assert.equal(weaponCameraRange('helm'),0);
});

test('a stationary pointer follows current camera transforms and shares only same-frame picks',()=>{
 const view={camera:{x:0,y:0,zoom:1,offsetY:0},viewShips:[],cameraPose:null};let calls=0;
 const pick=(x,y)=>{calls++;return {x:x+view.camera.x,y:y+view.camera.y};},point={x:30,y:20};
 const query=()=>ShipWarsRenderer.prototype.pointerAim.call(view,point,pick);
 assert.deepEqual(query(),point);assert.deepEqual(query(),point);assert.equal(calls,1);
 view.camera.x=5;assert.equal(query().x,35);assert.equal(calls,2);
 view.viewShips=[];query();assert.equal(calls,3);
 view.cameraPose={opacity:1};query();assert.equal(calls,4);
 const settings=new PresentationSettings();assert.equal(settings.value.edgeScroll,true);
 settings.update({edgeScroll:false});assert.equal(settings.value.edgeScroll,false);settings.update({edgeScroll:'yes'});assert.equal(settings.value.edgeScroll,false);
});

test('recenter clears stationary edge input and restores the navigation-owned public pan object',()=>{
 const navigation=new P45Navigation();navigation.offset.x=8;let cleared=0;
 const view={navigation,pan:{x:90,y:90},overview:true,focusFleet:true,focusVortex:true,p45Controls:Object.assign(()=>({}),{clear(){cleared++;}})};
 ShipWarsRenderer.prototype.followPlayer.call(view);assert.equal(cleared,1);assert.equal(view.pan,navigation.offset);assert.deepEqual(view.pan,{x:0,y:0});assert.equal(view.overview,false);
});
