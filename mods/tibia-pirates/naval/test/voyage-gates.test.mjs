import test from 'node:test';
import assert from 'node:assert/strict';
import {BountyCampaign} from '../src/bounty-campaign.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
import {voyageRoute,routeProgress} from '../src/arcade-rules.mjs';
import {starterBoat} from '../src/campaign-shipyard.mjs';
import {hullGeometry} from '../src/ship-collision.mjs';
import {MORTAR} from '../src/weapon-profile.mjs';
import {checkpointLines,waypointScreen} from '../src/arcade-presentation.mjs';

function fixture(t,index=0,boat=null){
 const store=new BountyStore();t.after(()=>store.close());
 const w=new BountyCampaign({store,index,...(boat?{profile:{boat,crew:[]}}:{})});w.campaignPhase='approach';w.bots=false;w.terrain=[];w.ships[0].throttle=0;
 return w;
}
test('each checkpoint is a full-height eastward crossing, not a beacon collision',t=>{
 for(let index=0;index<6;index++)for(const y of [12,48,144,180]){
  const w=fixture(t,index),ship=w.ships[0];
  for(let checkpoint=1;checkpoint<w.route.length;checkpoint++){
   const gate=w.waypoint;Object.assign(ship,{x:gate.x-.25,y,vx:0,vy:0});w.step(1/120);
   assert.equal(w.routeIndex,checkpoint,'approaching a line does not cross it');assert.equal(w.campaignPhase,'approach');
   Object.assign(ship,{x:gate.x+.1,y,vx:0,vy:0});w.step(1/120);
   assert.equal(w.routeIndex,Math.min(checkpoint+1,w.route.length-1),`act ${index+1}, y=${y}, gate ${checkpoint}`);
   assert.equal(w.campaignPhase,checkpoint===w.route.length-1?'cinematic':'approach');
  }
 }
});
test('passed gates advance in order without skipped thin lines or duplicate encounters',t=>{
 const w=fixture(t),ship=w.ships[0];Object.assign(ship,{x:w.waypoint.x+1,y:12});w.step(1/120);assert.equal(w.routeIndex,2);
 ship.x=w.route[1].x-10;w.step(1/120);assert.equal(w.routeIndex,2,'reversing does not undo a checkpoint');
 ship.x=w.route.at(-1).x+.1;w.step(1/120);assert.equal(w.campaignPhase,'cinematic');assert.equal(w.sailingProgress,1);
 assert.deepEqual(w.events.filter(e=>e.type==='beacon-reached').map(e=>e.checkpoint),[1,2,3]);
 for(let i=0;i<10;i++)w.step(1/120);assert.equal(w.events.filter(e=>e.type==='bounty-sighted').length,1);
});
test('route progress follows crossed lines and does not depend on north-south position',()=>{
 const route=voyageRoute(0),x=(route[1].x+route[2].x)/2;
 for(const y of [0,48,96,192]){
  assert.equal(routeProgress(route,2,{x,y}),.375);
  assert.equal(routeProgress(route,route.length-1,{x:route.at(-1).x,y}),1);
 }
});
test('boss introduction begins outside mortar range with the largest player and every boss hull',t=>{
 for(let index=0;index<6;index++){
  const w=fixture(t,index,{...starterBoat(),length:15,width:9}),[own,boss]=w.ships;
  Object.assign(own,{x:w.route.at(-1).x+.1,y:boss.y});w.step(1/120);assert.equal(w.campaignPhase,'cinematic');
  const clearance=Math.hypot(boss.x-own.x,boss.y-own.y)-hullGeometry(own).radius-hullGeometry(boss).radius;
  assert.ok(clearance>MORTAR.range,`act ${index+1}: minimum hull clearance ${clearance} must exceed mortar range ${MORTAR.range}`);
 }
});
test('chart gates span the whole map and the marker points to the nearby crossing rather than its old beacon',()=>{
 const state={map:{height:192},ships:[{team:'azure',y:24}],campaign:{phase:'approach',checkpoint:2,route:voyageRoute(0),waypoint:voyageRoute(0)[2]}};
 const samples=[],r={width:1200,height:800,project(x,y,z){samples.push({x,y,z});return {x:400,y:350-y};}},handle={renderer:r,session:{team:'azure'}};
 const lines=checkpointLines(handle,state);assert.equal(lines.length,4);
 assert.deepEqual(lines.map(l=>l.current),[false,true,false,false]);assert.deepEqual(lines.map(l=>l.passed),[true,false,false,false]);
 assert.ok(samples.filter((_,i)=>i%2===0).every(p=>p.y===0));assert.ok(samples.filter((_,i)=>i%2===1).every(p=>p.y===192));
 waypointScreen(handle,state);assert.equal(samples.at(-1).y,24);
 r.perspectiveActive=true;r.perspective={project(p){samples.push(p);return {x:400,y:350};}};
 assert.deepEqual(checkpointLines(handle,state),[]);waypointScreen(handle,state);assert.equal(samples.at(-1).y,24);
});
