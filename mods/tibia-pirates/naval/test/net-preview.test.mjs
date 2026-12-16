import {test} from 'node:test';
import assert from 'node:assert/strict';
import {heroProjectileAim,advanceNet,netWaterLanding,netPreviewPaths,NET} from '../src/net-trajectory.mjs';
import {ShipWarsRenderer} from '../src/renderer.mjs';

test('water marker follows the actual net flight, gravity and release height instead of the pointer',()=>{
 const feet={x:0,y:0,z:.85},aim={x:15,y:0,z:0},launch=heroProjectileAim(feet,aim,0),preview=netWaterLanding(launch,()=>0);
 assert.ok(preview.landing);assert.ok(preview.landing.x<aim.x-1,'gravity shortens the throw');assert.equal(preview.landing.z,0);
 let p={...launch.start,direction:launch.direction,age:0},previous;
 while(p.z>0){previous=p;p={...p,...advanceNet(p,1/30)};}
 assert.ok(preview.landing.x>=previous.x&&preview.landing.x<=p.x);assert.ok(preview.points.length<=53);
 const upper=netWaterLanding(heroProjectileAim({...feet,z:4},aim,0),()=>0);assert.ok(upper.landing.x>preview.landing.x);
});
test('water landing samples waves along the throw and marks no false water impact beyond range',()=>{
 const wave=(p,t)=>.25*Math.sin(p.x*.4+t),preview=netWaterLanding(heroProjectileAim({x:0,y:0,z:2},{x:10,y:0,z:0}),wave);
 assert.ok(Math.abs(preview.landing.z-wave(preview.landing,preview.time))<.001);
 assert.equal(netWaterLanding(heroProjectileAim({x:0,y:0,z:15},{x:1,y:0,z:100}),()=>0).landing,null);
 const paths=netPreviewPaths(preview,wave);assert.equal(paths.length,2);assert.equal(paths[1].points.length,33);assert.ok(paths[1].points.every(p=>p.z>wave(p,preview.time)));
 assert.equal(NET.radius,.6);
});
test('net preview follows the selected HUD item and disappears for weapons, cards, empty nets and menus',()=>{
 let selectedSlot=3;
 const player={heroLoadout:{itemId:'net'},abilities:{netCharges:3},facing:0,itemSlot:1},state={phase:'live',time:0,oceanEffects:{waves:[]}},view={localAim:{x:12,y:0,z:0},oceanTime:0,selectedItemSlot:()=>selectedSlot},frame={state,player,playerWorld:{x:0,y:0,z:.85}};
 assert.ok(ShipWarsRenderer.prototype.netAimPreview.call(view,frame)?.landing);
 for(const slot of [1,2]){selectedSlot=slot;player.itemSlot=3;assert.equal(ShipWarsRenderer.prototype.netAimPreview.call(view,frame),null,'the actual HUD selection wins over stale actor state');}
 selectedSlot=3;player.itemSlot=1;assert.ok(ShipWarsRenderer.prototype.netAimPreview.call(view,frame));
 const selection=view.selectedItemSlot;view.selectedItemSlot=null;assert.equal(ShipWarsRenderer.prototype.netAimPreview.call(view,frame),null,'no selection source must not expose the net guide');view.selectedItemSlot=selection;
 for(const mutate of [()=>player.abilities.netCharges=0,()=>player.heroLoadout.itemId='hammer',()=>player.dead=true,()=>player.stationId='helm',()=>state.phase='harbor',()=>view.netPreviewBlocked=()=>true]){
  player.abilities.netCharges=3;player.heroLoadout.itemId='net';player.dead=false;player.stationId=null;state.phase='live';view.netPreviewBlocked=null;mutate();assert.equal(ShipWarsRenderer.prototype.netAimPreview.call(view,frame),null);
 }
});
