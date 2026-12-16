import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {loadMainland} from '../mainland.mjs';
import {FishingExpedition} from '../../fishing/src/simulation.mjs';
import {shipObjects,angleDelta} from '../src/naval-core.mjs';
import {surfaceHeight} from '../src/land-world.mjs';

// An ordinary-input journey against the installed private map. No actor/ship state edits.
const output=resolve(process.argv[2]??'build/land-review/journey');mkdirSync(output,{recursive:true});
const world=new FishingExpedition({coastalMap:loadMainland({enabled:true,directory:process.argv[3]}).profile,bots:false,forcePrototype:true});
const directory=resolve(process.argv[3]??'assets/map/mainland'),inventory=JSON.parse(readFileSync(resolve(directory,'inventory.json'))),manifest=JSON.parse(readFileSync(resolve(directory,'manifest.json')));
const sourcePoint=(x,y,z=1.205)=>({x:manifest.origin.x+x-inventory.sourceBounds.x1,y:manifest.origin.y-(y-inventory.sourceBounds.y1),z});
const actor=world.join('captain'),ship=world.ships[0],report={revision:world.land.revision,milestones:[]};let sequence=0;
world.start();for(const bot of world.crew.filter(a=>a.bot))world.assignBot(bot.id,{job:'idle'});
function step(input,seconds){for(let n=0;n<Math.ceil(seconds*60);n++){if(n%6===0)world.input('captain',input,++sequence);world.step(1/60);assert.equal(actor.dead,false,'The captain survived');}}
function mark(name){report.milestones.push({name,time:world.time,position:world.heroRuntime.point(actor)});console.log(name);}
function walk(goal,max=20){
 const support=world.land.support(goal);assert.ok(support&&world.land.clearance(goal),'Reachable requested surface');
 step({},.3);step({landTarget:{x:goal.x,y:goal.y,surfaceId:support.id},run:true},.05);
 for(let t=0;t<max;t+=.1){const p=world.heroRuntime.point(actor);if(Math.hypot(p.x-goal.x,p.y-goal.y)<.15&&Math.abs(p.z-goal.z)<.2){step({},.05);return;}assert.ok(actor.landDestination,'Route retained');step({run:true},.1);}throw Error('Walking deadline');
}
function jump(target){step({jump:true},.033);step({jump:false},.05);for(let t=0;t<14&&actor.flight;t+=.05){const p=world.heroRuntime.point(actor),g=typeof target==='function'?target():target,dx=g.x-p.x,dy=g.y-p.y,n=Math.max(2,Math.hypot(dx,dy));step({moveX:dx/n,moveY:dy/n,run:true},.05);}step({},.1);assert.equal(Boolean(actor.flight||actor.water),false,'Solid landing');}
const helm=shipObjects(ship).find(o=>o.kind==='helm');
function takeHelm(){step({walkToX:helm.stand.x,walkToY:helm.stand.y},6);step({interact:true,targetId:helm.id},.15);step({},.15);assert.equal(actor.stationId,helm.id);}
function anchor(){const object=shipObjects(ship).find(o=>o.kind==='anchor'&&o.material==='chain')??shipObjects(ship).find(o=>o.kind==='anchor');assert.ok(object);step({leaveStation:true,walkToX:object.stand.x,walkToY:object.stand.y,run:true},6);step({interact:true,targetId:object.id},.1);step({},.1);assert.equal(actor.stationId,object.id);assert.equal(world.anchorCommand('captain','activate').ok,true);step({},world.anchors.get({shipId:ship.id,partId:object.id})?.phase==='raising'?15.2:3);step({leaveStation:true},.1);}
function sail(target,stop,limit=50){
 for(let t=0;t<12;t+=.1){const d=angleDelta(Math.atan2(target.y-ship.y,target.x-ship.x)-ship.heading);if(Math.abs(d)<.05)break;step({turn:Math.max(-1,Math.min(1,d*2))},.1);}
 for(let t=0;t<limit;t+=.1){if(Math.hypot(target.x-ship.x,target.y-ship.y)<stop)break;const d=angleDelta(Math.atan2(target.y-ship.y,target.x-ship.x)-ship.heading);step({forward:ship.throttle<.35?1:0,turn:Math.max(-1,Math.min(1,d*2))},.1);}
 for(let n=0;n<12&&ship.throttle>.01;n++)step({forward:-1},.05);step({},.1);assert.ok(Math.hypot(target.x-ship.x,target.y-ship.y)<stop+2,'Sailing destination reached');
}
try{
 takeHelm();mark('Departed harbor');
 const shore=world.land.geometry.query(ship.x-70,ship.y-70,ship.x+70,ship.y+70).surfaces.filter(v=>v.r[9]===7).map(v=>{const r=v.r,x=Math.max(r[0]+.4,Math.min(ship.x,r[0]+r[2]-.4)),y=Math.max(r[1]+.4,Math.min(ship.y,r[1]+r[3]-.4));return {x,y,z:surfaceHeight(r,x,y)};}).filter(p=>world.land.clearance(p)).sort((a,b)=>Math.hypot(a.x-ship.x,a.y-ship.y)-Math.hypot(b.x-ship.x,b.y-ship.y))[0];
 assert.ok(shore);sail(shore,14,25);anchor();mark('Anchored beside shore');
 for(let n=0;n<100&&Math.hypot(actor.local.x-4,actor.local.y-.6)>.1;n++)step({leaveStation:true,walkToX:4,walkToY:.6,run:true},.05);
 jump(shore);assert.ok(actor.terrainSupport);mark('Disembarked on solid shore');
 // Standard jumps cannot clear the city wall; use the walkable city entrance.
 walk(sourcePoint(32299.5,32190.5));walk(sourcePoint(32312.5,32190.5),90);mark('Reached city street');
 walk(sourcePoint(32313.5,32181.35));const doorId=world.land.target(world.heroRuntime.point(actor))?.[0];assert.ok(doorId);step({interact:true,targetId:doorId},.1);step({},.3);
 assert.equal(world.land.doors.get(doorId),true);walk(sourcePoint(32313.5,32179.65));assert.ok(world.land.ceiling(world.heroRuntime.point(actor)));mark('Opened ordinary door and entered interior');
 walk(sourcePoint(32311.5,32178.3));
 for(let t=0;t<2&&world.heroRuntime.point(actor).y<sourcePoint(32311.5,32175.85).y;t+=.05)step({moveY:1},.05);step({},.1);assert.equal(actor.groundSurface.floor,6);mark('Climbed stairs');
 for(let t=0;t<2&&world.heroRuntime.point(actor).y>sourcePoint(32311.5,32178.3).y;t+=.05)step({moveY:-1},.05);step({},.1);assert.equal(actor.groundSurface.floor,7);mark('Descended stairs');
 walk(sourcePoint(32313.5,32181.35));walk(sourcePoint(32312.5,32190.5));walk(sourcePoint(32299.5,32190.5),90);
 walk(shore);jump(()=>({x:ship.x-2.5*Math.cos(ship.heading)-.8*Math.sin(ship.heading),y:ship.y-2.5*Math.sin(ship.heading)+.8*Math.cos(ship.heading)}));assert.equal(actor.terrainSupport,null);mark('Returned aboard');
 anchor();takeHelm();sail(ship.extraction,14);
 for(let t=0;t<20&&ship.extraction.ready<2;t+=.1)step({},.1);
 world.prototype.dock('captain');assert.equal(world.phase,'finished');assert.equal(world.result.reason,'returned');mark('Docked and completed mode return');report.passed=true;
}finally{report.simulationSeconds=world.time;report.final={actor:world.heroRuntime.point(actor),dead:actor.dead,water:actor.water,ship:{x:ship.x,y:ship.y,heading:ship.heading},anchors:world.anchors.states};writeFileSync(resolve(output,'report.json'),JSON.stringify(report,null,2));}
