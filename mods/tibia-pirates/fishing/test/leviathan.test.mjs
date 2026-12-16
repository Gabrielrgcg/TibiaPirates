import test from 'node:test';import assert from 'node:assert/strict';
import {LeviathanController,LEVIATHAN,followHeadPath,bodyStations,landingDamage} from '../src/leviathan.mjs';
import {FishingExpedition} from '../src/simulation.mjs';import {FishingCompetition} from '../src/competition.mjs';import {speciesById} from '../src/catalog.mjs';
const creature=()=>({...speciesById('sea-leviathan'),speciesId:'sea-leviathan',id:'leviathan',x:300,y:256,z:-4,vx:0,vy:0,vz:0,heading:0,hp:5000,stamina:1200,state:'roaming',swimSeed:.2});
const fixture=()=>{const c=creature(),controller=new LeviathanController(),hits=[],ship={id:'boat',team:'azure',classId:'caravel',x:314,y:256,heading:0,phase:'sailing'},crew=[];controller.add(c,0);const step=(time,dt=1/30)=>controller.step(c,{time,dt,ships:[ship],crew,seaLevel:()=>0,damageShip:(s,n)=>hits.push(n),damageActor(){},emit(){}});return{c,controller,hits,ship,step};};
test('body stations follow the travelled head path around corners instead of chasing its current position',()=>{
 const c=creature(),trail=[];for(let i=0;i<=40;i++){c.x=300+i*.5;followHeadPath(c,trail);}for(let i=1;i<=20;i++){c.y=256+i*.5;followHeadPath(c,trail);}
 assert.equal(c.bodyPath.length,bodyStations(c.length).length);assert.deepEqual(c.bodyPath[0],{x:c.x,y:c.y,z:c.z});
 assert.ok(c.bodyPath.some(p=>Math.abs(p.y-256)<.01&&p.x<319),'tail must still be on the old straight');assert.ok(trail.length<=LEVIATHAN.historyLimit);
 const first=JSON.stringify(c.bodyPath);followHeadPath(c,trail);assert.equal(JSON.stringify(c.bodyPath),first);
 c.x+=100;followHeadPath(c,trail);assert.ok(c.bodyPath.every(p=>Number.isFinite(p.x+p.y+p.z)));assert.ok(Math.max(...c.bodyPath.map(p=>Math.hypot(p.x-c.x,p.y-c.y)))<40);
});
test('swimming deterministically changes depth and snapshots never include the private history',()=>{
 const a=fixture(),b=fixture(),depths=[];for(let i=1;i<=1500;i++){a.step(i/30);b.step(i/30);depths.push(a.c.z);assert.deepEqual(a.c.bodyPath,b.c.bodyPath);}
 assert.ok(Math.min(...depths)<-6);assert.ok(Math.max(...depths)>0);assert.equal('trail' in a.c,false);
});
test('breach warns, rises above water, descends head-first and hits its locked landing only once',()=>{
 const x=fixture();x.controller.begin(x.c,x.ship,0,()=>0);assert.equal(x.c.breach.phase,'warning');assert.equal(x.hits.length,0);
 const landing={...x.c.breach.landing};x.step(LEVIATHAN.warning);assert.equal(x.c.breach.phase,'leaping');
 for(let t=LEVIATHAN.warning;t<LEVIATHAN.warning+LEVIATHAN.flight*.55;t+=1/30)x.step(t);assert.ok(x.c.z>8);
 for(let t=LEVIATHAN.warning+LEVIATHAN.flight*.55;t<LEVIATHAN.warning+LEVIATHAN.flight+.02;t+=1/30)x.step(t);
 assert.ok(x.c.vz<0);assert.ok(x.c.bodyPath.slice(1).some(p=>p.z>x.c.z+1));assert.ok(Math.hypot(x.c.x-landing.x,x.c.y-landing.y)<1);
 assert.equal(x.hits.length,1);assert.equal(x.hits[0],LEVIATHAN.hullDamage);x.step(LEVIATHAN.warning+LEVIATHAN.flight+.1);assert.equal(x.hits.length,1);
});
test('sailing out of a marked zone avoids the breach and terminal/captured creatures cancel it',()=>{
 const x=fixture();x.controller.begin(x.c,x.ship,0,()=>0);x.ship.x+=100;x.step(LEVIATHAN.warning+LEVIATHAN.flight+.01);assert.equal(x.hits.length,0);
 for(const state of ['dead','secured','cargo','exhausted','lost']){const x=fixture();x.controller.begin(x.c,x.ship,0,()=>0);x.c.state=state;x.step(1);assert.equal(x.c.breach,null);assert.equal(x.c.attackAt,null);}
 assert.equal(landingDamage(LEVIATHAN.radius+1,450),0);assert.ok(landingDamage(LEVIATHAN.radius*.8,450)>0);
});
test('real co-op and competition enable the server-owned path controller without changing ordinary spawns',()=>{
 const old=new FishingExpedition({seed:42}),f=new FishingExpedition({seed:42,pathLeviathan:true}),s=speciesById('sea-leviathan');
 const c=f.creatures.find(c=>c.speciesId===s.id)??f.spawnCreature(s);assert.ok(c.serpentine);assert.equal(c.bodyPath.length,bodyStations(c.length).length);assert.equal(old.creatures.filter(c=>c.speciesId===s.id).every(c=>c.serpentine),true);assert.deepEqual(old.creatures.map(c=>c.speciesId),new FishingExpedition({seed:42}).creatures.map(c=>c.speciesId));
 f.join('p');f.start();for(let i=0;i<60;i++)f.step(1/30);assert.ok(f.snapshot().creatures.find(p=>p.id===c.id).bodyPath);assert.ok(f.leviathans.get(c.id).trail.length<=LEVIATHAN.historyLimit);
 const comp=new FishingCompetition({seed:42,pathLeviathan:true,crewSize:1}),boss=comp.creatures.find(c=>c.serpentine)??comp.spawnCreature(s);comp.join('a',{team:'azure'});comp.join('b',{team:'coral'});comp.start();
 const [a,b]=comp.allShips;a.x=400;a.y=256;b.x=402;b.y=256;boss.x=390;boss.y=256;comp.leviathans.begin(boss,a,0,()=>0);const hp=comp.allShips.map(s=>s.hp);comp.time=LEVIATHAN.warning+LEVIATHAN.flight+.01;comp.stepLeviathans(1/30);assert.ok(comp.allShips.every((s,i)=>s.hp<hp[i]));
});

import {segmentCreatureHit,captureEligibility} from '../src/simulation.mjs';import {creatureAnchorPoint,pathCableAnchor} from '../src/leviathan.mjs';import {makeCable} from '../src/cables.mjs';import {interpolateCreature,depthProfile} from '../src/creature-depth.mjs';
test('curved body is harpoonable and cable anchors follow the struck body station',()=>{
 const f=new FishingExpedition({seed:42,pathLeviathan:true}),ship=f.ships[0],c=f.creatures.find(c=>c.serpentine)??f.spawnCreature(speciesById('sea-leviathan'));c.x=ship.x+20;c.y=ship.y;c.z=-2;c.heading=Math.PI;const state=f.leviathans.get(c.id);state.trail.length=0;followHeadPath(c,state.trail);
 const p=c.bodyPath[6];assert.notEqual(segmentCreatureHit({x:p.x,y:p.y-.5,z:p.z},{x:p.x,y:p.y+.5,z:p.z},c),null);
 const cable=makeCable('body-line',ship,c,ship.harpoons[0],p,'chain',ship.harpoons[0].id),before=creatureAnchorPoint(c,cable.anchor);assert.ok(Math.hypot(before.x-p.x,before.y-p.y)<1e-7);
 c.bodyPath=c.bodyPath.map((p,i)=>({...p,y:p.y+i*.2,z:p.z+i*.1}));const after=creatureAnchorPoint(c,cable.anchor);assert.ok(after.y>before.y+.5);assert.ok(after.z>before.z+.3);
 c.stamina=0;const rail={...ship,x:after.x,y:after.y},capture={mount:{x:0,y:0},anchor:{...cable.anchor}};assert.equal(captureEligibility(rail,c,capture,0,6),null);
});
test('body snapshots interpolate their path, normal dives respect speed limits, and removed bodies release history',()=>{
 const x=fixture();x.controller.get(x.c.id).nextLeapAt=Infinity;for(let i=1;i<900;i++){x.step(i/30);assert.ok(Math.abs(x.c.vz)<=depthProfile(speciesById(x.c.speciesId)).speed+1e-8);}
 const old=structuredClone(x.c),next=structuredClone(x.c);next.bodyPath=next.bodyPath.map(p=>({...p,z:p.z+4}));const view=interpolateCreature(old,next,.25);assert.equal(view.bodyPath[3].z,old.bodyPath[3].z+1);x.controller.cleanup([]);assert.equal(x.controller.size,0);
});
test('a closed head path cannot create a zero-length skin orientation',()=>{
 const c=creature(),d=bodyStations(c.length)[1]/4;c.x=c.y=0;c.z=-3;const trail=[{x:0,y:0,z:-3},{x:-d,y:0,z:-3},{x:-d,y:-d,z:-3},{x:0,y:-d,z:-3},{x:0,y:0,z:-3}];followHeadPath(c,trail);
 assert.ok(c.bodyPath.slice(1).every((p,i)=>Math.hypot(p.x-c.bodyPath[i].x,p.y-c.bodyPath[i].y,p.z-c.bodyPath[i].z)>1e-8));
});

import {creatureAnchorVelocity} from '../src/leviathan.mjs';
test('cable damping follows the body path tangent and map-edge leaps retain finite coordinates',()=>{
 const c=creature();c.bodyPath=[{x:10,y:10,z:0},{x:10,y:8,z:0}];c.vx=2;c.vy=c.vz=0;assert.deepEqual(creatureAnchorVelocity(c,{path:{index:0,t:.5,x:0,y:0}}),{x:0,y:2});
 const x=fixture();x.c.x=10;x.ship.x=10;x.ship.y=10;x.ship.vx=-10;x.ship.vy=-10;x.controller.begin(x.c,x.ship,0,()=>0);assert.ok(x.c.breach.landing.x>=10&&x.c.breach.landing.y>=10);
});

test('water entry preserves the full landing velocity and then slows the head smoothly underwater',()=>{
 const x=fixture(),impact=LEVIATHAN.warning+LEVIATHAN.flight;x.controller.begin(x.c,x.ship,0,()=>0);x.step(impact-.00001);const incoming={vx:x.c.vx,vy:x.c.vy,vz:x.c.vz};x.step(impact);
 for(const axis of ['vx','vy','vz'])assert.ok(Math.abs(x.c[axis]-incoming[axis])<.001,'impact must preserve '+axis);
 assert.equal(x.hits.length,1);let last={x:x.c.x,y:x.c.y,z:x.c.z,speed:-x.c.vz};
 for(let i=1;i<=75;i++){x.step(impact+i/30);const speed=-x.c.vz;assert.ok(speed>0&&speed<last.speed,'falling speed must decay without stopping or reversing');assert.ok(x.c.z<last.z,'head must keep descending');assert.ok(last.z-x.c.z<=last.speed/30*1.01,'no underwater position jump');if(i===1)assert.ok(speed> -incoming.vz*.9,'first submerged frame must retain most momentum');last={x:x.c.x,y:x.c.y,z:x.c.z,speed};}
 assert.equal(x.hits.length,1);assert.equal(x.c.breach,null);const before=x.c.vz;x.step(impact+LEVIATHAN.recovery+1/30);assert.ok(Math.abs(x.c.vz-before)<.6,'return to swimming must preserve the residual vertical velocity');
});
test('underwater slowdown is independent of update cadence, including a clamped launch at a map corner',()=>{
 const impact=LEVIATHAN.warning+LEVIATHAN.flight,a=fixture(),b=fixture();for(const x of [a,b])x.controller.begin(x.c,x.ship,0,()=>0);
 for(let i=0;i<=30;i++)a.step(impact+i/30);for(let i=0;i<=60;i++)b.step(impact+i/60,1/60);for(const key of ['x','y','z','vx','vy','vz'])assert.ok(Math.abs(a.c[key]-b.c[key])<1e-8,key);
 const corner=fixture();Object.assign(corner.c,{x:10,y:10,heading:0});Object.assign(corner.ship,{x:10,y:10});corner.controller.begin(corner.c,corner.ship,0,()=>0);corner.step(impact-.00001);const vx=corner.c.vx;corner.step(impact);assert.ok(Math.abs(corner.c.vx-vx)<.001,'water contact must not add a sideways kick');
});
