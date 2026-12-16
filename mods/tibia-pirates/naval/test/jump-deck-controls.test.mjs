import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ShipWarsMatch,shipObjects} from '../src/simulation.mjs';
import {starterBoat,expandBoat,editBoat,checkBoat} from '../src/campaign-shipyard.mjs';
import {constructionHull,DECK_LEVELS,stairHeight} from '../src/ship-construction.mjs';
import {constructionCutaway,constructionPieceVisible,constructionCrewVisible} from '../src/construction-view.mjs';
import {seaHeight} from '../src/weapon-ballistics.mjs';
import {crewBody} from '../src/ghost-crew.mjs';

function fixture(){
 const w=new ShipWarsMatch({bots:false,oceanEffects:{seaState:'wavy',vortex:null}});
 const a=w.join('player',{team:'azure',heroId:'adventurer'});
 a.local={x:0,y:1,z:DECK_LEVELS[0]};
 return {w,a,home:w.ships[0],enemy:w.ships[1]};
}
function tick(w,a,dt=1/30){w.time+=dt;w.environment.advance(dt);w.crewStep(a,w.ships[0],dt);}

test('innate selection stows the hammer even when the skill is cooling down',()=>{
 for(const key of ['gestureStart','innate']){
  const {w,a}=fixture();if(key==='innate')a.heroId='buccaneer';
  w.input('player',{utility:true});tick(w,a);assert.ok(a.hammerEnabled);assert.equal(a.hammer,null);w.input('player',{hammer:true});tick(w,a);assert.ok(a.hammer);
  a.abilities.innateAt=w.time+20;
  w.input('player',{[key]:true});tick(w,a);
  assert.equal(a.hammerEnabled,false);assert.equal(a.hammer,null);assert.equal(a.itemSlot,1);
  w.input('player',{});tick(w,a);assert.equal(a.hammer,null);
 }
});

test('landed crew keep the supporting ship height through waves and a second jump',()=>{
 for(const boarded of [false,true]){
  const {w,a,home,enemy}=fixture(),ship=boarded?enemy:home;
  a.flight={x:ship.x,y:ship.y+1,z:8,vx:0,vy:0,vz:-6,baseVx:0,baseVy:0};
  for(let i=0;i<90&&a.flight;i++){w.input('player',{});tick(w,a);}
  assert.equal(a.flight,null);assert.equal(a.supportShipId,boarded?ship.id:null);
  for(let i=0;i<30;i++){
   ship.x+=.02;ship.heading+=.002;w.input('player',{});tick(w,a);
   assert.ok(!a.water&&!a.dead);
   const expected=seaHeight(w,ship)+(boarded?a.supportLocal:a.local).z,actual=w.heroRuntime.point(a).z;
   assert.ok(Math.abs(actual-expected)<1e-9,`${boarded?'enemy':'home'} deck height: ${actual} vs ${expected}`);
   if(!boarded){assert.equal(a.supportLocal,null);assert.equal(a.worldPosition,null);}
  }
  const before=w.heroRuntime.point(a);w.input('player',{jump:true});tick(w,a);w.input('player',{jump:false});tick(w,a);
  assert.ok(a.flight);assert.ok(a.flight.z>before.z);
 }
});

test('cutaway follows airborne feet and the boarded ship instead of home team and launch floor',()=>{
 const {structures,construction}=constructionHull(19,7,'two-deck');
 const ship={id:'enemy',team:'coral',heading:0,heave:1.5,layout:{version:2,structures,construction}};
 const roof=structures.find(p=>p.kind==='deck'&&p.deck===1);
 const viewer={team:'coral',local:{x:0,y:1,z:.85},flight:{x:0,y:1,z:8},worldPosition:{x:0,y:1,z:8}};
 assert.equal(constructionCutaway(ship,viewer),false);
 assert.equal(constructionPieceVisible(roof,ship,viewer),true);
 assert.equal(constructionCrewVisible(viewer,ship,viewer),true);
 viewer.team='azure';viewer.flight=null;viewer.supportShipId=ship.id;viewer.supportLocal={x:0,y:1,z:.85};viewer.worldPosition.z=2.35;
 assert.equal(constructionCutaway(ship,viewer),true);
 assert.equal(constructionPieceVisible(roof,ship,viewer),false);
 assert.equal(constructionCutaway({...ship,id:'home',team:'azure'},viewer),false);
 viewer.supportLocal.z=4;viewer.worldPosition.z=5.5;
 assert.equal(constructionCutaway(ship,viewer),false);
 assert.equal(constructionCrewVisible(viewer,ship,viewer),true);
 viewer.flight={z:3};viewer.worldPosition.z=3;viewer.supportShipId=null;
 assert.equal(constructionCutaway(ship,viewer),false,'an enemy roof stays opaque to an unattached airborne viewer');
});

test('landing on the home upper deck replaces the launch floor and preserves stair attachment',()=>{
 const {w,a,home}=fixture(),{structures,construction}=constructionHull(19,7,'two-deck');
 home.classId='custom';home.layout={version:2,structures,construction,fittings:[]};home.hardwareRevision++;
 a.flight={x:home.x,y:home.y,z:8,vx:0,vy:0,vz:-6,baseVx:0,baseVy:0};
 for(let i=0;i<90&&a.flight;i++){w.input('player',{});tick(w,a);}
 assert.equal(a.supportLocal,null);assert.equal(a.local.z,4);
 w.input('player',{});tick(w,a);assert.equal(a.supportLocal,null);assert.equal(a.local.z,4);
 const stair=construction.stairs[0];a.local={x:stair.x,y:stair.y,z:2.425,rampId:stair.id};
 w.input('player',{});tick(w,a);assert.equal(a.local.rampId,stair.id);
});

test('lower-deck instant jumps respect the upper floor regardless of how long Space is held',()=>{
 for(const hold of [.1,1.2]){
  const {w,a,home}=fixture(),{structures,construction}=constructionHull(19,7,'two-deck');
  home.classId='custom';home.layout={version:2,structures,construction,fittings:[]};home.hardwareRevision++;
  w.input('player',{jump:true});tick(w,a);
  assert.ok(a.flight);let peak=a.flight.z-seaHeight(w,home);
  for(let i=0;i<Math.ceil(hold*30);i++){w.input('player',{jump:true});tick(w,a);peak=Math.max(peak,w.heroRuntime.point(a).z-seaHeight(w,home));}
  w.input('player',{jump:false});tick(w,a);
  for(let i=0;i<180&&a.flight;i++){
   peak=Math.max(peak,a.flight.z-seaHeight(w,home));w.input('player',{});tick(w,a);
  }
  assert.equal(a.flight,null);assert.ok(!a.dead&&!a.water);assert.equal(a.hp,a.maxHp);
  assert.equal(a.supportLocal,null);assert.equal(a.local.z,.85);
  assert.ok(peak>1.8&&peak+crewBody(a).height<4-.15,`held ${hold}s: feet peak ${peak} under the intact upper floor`);
 }
});

test('home landing restores ordinary E station use and walking away from that station',()=>{
 let boat=starterBoat();while(boat.length<19)boat=expandBoat(boat,'length').boat;while(boat.width<7)boat=expandBoat(boat,'width').boat;
 boat=editBoat(boat,{action:'deck',mode:'two-deck'}).boat;boat.items.find(i=>i.id==='helm').placement.deck=1;
 const w=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null},shipLoadouts:{azure:{layout:checkBoat(boat).layout}}}),a=w.join('player',{team:'azure'}),home=w.ships[0];
 const helm=shipObjects(home).find(o=>o.id==='helm');a.local={...helm.stand};
 w.input('player',{jumpTap:true});tick(w,a);assert.ok(a.flight);
 for(let i=0;i<180&&a.flight;i++){w.input('player',{});tick(w,a);}
 assert.equal(a.flight,null);assert.equal(a.local.z,4);assert.equal(a.supportShipId,null);
 w.input('player',{interact:true,targetId:'helm'});tick(w,a);assert.equal(a.stationId,'helm');
 w.input('player',{moveX:1});tick(w,a);assert.equal(a.stationId,null);assert.ok(a.moving);
});

test('after landing, ordinary movement walks the full staircase up and back down',()=>{
 const {w,a,home}=fixture(),{structures,construction}=constructionHull(19,7,'two-deck');
 home.classId='custom';home.layout={version:2,structures,construction,fittings:[]};home.hardwareRevision++;
 home.heading=0;const stair=construction.stairs[0];a.local={x:stair.x-stair.run/2-.3,y:stair.y,z:.85};
 w.input('player',{jumpTap:true});tick(w,a);assert.ok(a.flight);
 for(let i=0;i<180&&a.flight;i++){w.input('player',{});tick(w,a);}
 assert.equal(a.flight,null);
 for(let i=0;i<55;i++){w.input('player',{moveX:1});tick(w,a);}
 assert.equal(a.local.z,4,JSON.stringify(a.local));
 for(let i=0;i<55;i++){w.input('player',{moveX:-1});tick(w,a);}
 assert.equal(a.local.z,.85,JSON.stringify(a.local));
 assert.ok(!a.dead&&!a.water);
 assert.equal(a.supportShipId,null,'home landing must return to the normal home-deck walking state');
 assert.equal(a.supportLocal,null);assert.equal(a.worldPosition,null);
});

test('jumping from the middle of the stairs lands on the ramp and resumes climbing',()=>{
 const {w,a,home}=fixture(),{structures,construction}=constructionHull(19,7,'two-deck');
 home.classId='custom';home.layout={version:2,structures,construction,fittings:[]};home.hardwareRevision++;home.heading=0;
 const stair=construction.stairs[0];a.local={x:stair.x,y:stair.y,rampId:stair.id};a.local.z=stairHeight(a.local,stair);
 w.input('player',{jumpTap:true});tick(w,a);assert.ok(a.flight);
 for(let i=0;i<180&&a.flight;i++){w.input('player',{});tick(w,a);}
 assert.equal(a.flight,null);assert.equal(a.local.rampId,stair.id,JSON.stringify(a.local));
 assert.ok(Math.abs(a.local.z-stairHeight(a.local,stair))<1e-9);
 for(let i=0;i<35;i++){w.input('player',{moveX:1});tick(w,a);}
 assert.equal(a.local.z,4,JSON.stringify(a.local));assert.ok(!a.dead&&!a.water);
});

test('a normal jump through the stair opening stays below the upper deck',()=>{
 const {w,a,home}=fixture(),{structures,construction}=constructionHull(19,7,'two-deck');
 home.classId='custom';home.layout={version:2,structures,construction,fittings:[]};home.hardwareRevision++;home.heading=0;
 const stair=construction.stairs[0];a.local={x:stair.x+.9,y:stair.y,z:.85};
 w.input('player',{jump:true});tick(w,a);assert.ok(a.flight);let peak=a.flight.z;
 for(let i=0;i<180;i++){w.input('player',{jump:true});tick(w,a);peak=Math.max(peak,w.heroRuntime.point(a).z-seaHeight(w,home));}
 assert.ok(peak<4);assert.equal(a.jump.height,1.2);
 assert.equal(a.flight,null);assert.equal(a.local.z,.85);assert.equal(a.supportShipId,null);assert.ok(!a.dead&&!a.water);
 const x=a.local.x;w.input('player',{moveX:1});tick(w,a);assert.ok(a.local.x>x);assert.equal(a.local.z,.85);
});
