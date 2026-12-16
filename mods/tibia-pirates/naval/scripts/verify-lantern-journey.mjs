import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createLanternMap,loadLanternMainland} from '../src/lantern/map.mjs';
import {coastBlocked,coastalWaterPoint} from '../src/coastal-map.mjs';
import {LanternWorld} from '../src/lantern/world.mjs';
import {LanternStore} from '../src/lantern/store.mjs';
import {shipObjects,angleDelta,localToWorld} from '../src/naval-core.mjs';
import {componentCentre} from '../src/component-damage.mjs';
import {OBJECTIVES} from '../src/lantern/catalog.mjs';

const output=resolve('build/lantern-review/journey');mkdirSync(output,{recursive:true});
const store=new LanternStore(),world=new LanternWorld({store,atlas:createLanternMap({mainland:loadLanternMainland({directory:process.env.LANTERN_MAP_DIRECTORY})})});
const actor=world.join('captain',{profileId:'captain',heroId:'adventurer'}),report={milestones:[]};let sequence=0;
const ship=()=>world.ships.find(s=>s.team===actor.team),site=id=>world.sites.find(s=>s.id===id);
let returnTrail=[];
function step(input={},seconds=.2){for(let elapsed=0;elapsed<seconds-1e-9;){const dt=Math.min(1/30,seconds-elapsed);elapsed+=dt;const before=world.point(actor);world.input('captain',input,++sequence);world.step(dt);const after=world.point(actor);if(Math.hypot(after.x-before.x,after.y-before.y)>5)(report.relocations??=[]).push({time:world.time,before,after,shipPhase:ship().phase,input});assert.equal(actor.dead,false);}}
function mark(name){report.milestones.push({name,time:world.time,position:world.point(actor)});console.log(name);}
function walk(goal,limit=240){
 const support=world.land.support(goal);assert.ok(support,'Destination has native support: '+JSON.stringify(goal));let elapsed=0;
 const returning=goal.id==='mara'&&returnTrail.length>0,backtrack=returning?[...returnTrail].reverse():null;let retraced=false;
 while(elapsed<limit){
  const start=world.point(actor);if(Math.hypot(start.x-goal.x,start.y-goal.y)<.8&&Math.abs(start.z-goal.z)<.3){step({},.2);return;}
  // Plan through the original roads, then walk each segment with ordinary movement inputs.
  const path=backtrack&&!retraced?backtrack:world.land.localRoute(start,goal,24000);retraced=true;assert.ok(path.length||path.waitingDoor,'Native walking route exists to '+goal.id);
  for(const waypoint of path){for(let n=0,maxSteps=100+Math.ceil(Math.hypot(waypoint.x-world.point(actor).x,waypoint.y-world.point(actor).y)*30/4.2);n<maxSteps;n++){const p=world.point(actor),dx=waypoint.x-p.x,dy=waypoint.y-p.y,d=Math.hypot(dx,dy);if(d<.001&&Math.abs(p.z-waypoint.z)<.025)break;const dt=Math.min(1/30,d/4.2);step({moveX:dx/Math.max(.001,d),moveY:dy/Math.max(.001,d),run:true},dt);elapsed+=dt;assert.ok(elapsed<limit,'Walking remains bounded: '+JSON.stringify({goal:goal.id,point:world.point(actor),waypoint,input:actor.input,notice:actor.landNotice}));}assert.ok(Math.hypot(world.point(actor).x-waypoint.x,world.point(actor).y-waypoint.y)<.015&&Math.abs(world.point(actor).z-waypoint.z)<.025,'Reached each waypoint before continuing: '+JSON.stringify({point:world.point(actor),waypoint}));
   if(!returning){const p=world.point(actor),mara=site('mara');if(Math.hypot(p.x-mara.x,p.y-mara.y)<2&&Math.abs(p.z-mara.z)<.025)returnTrail=[];returnTrail.push({...p});}
  }
  if(returning)returnTrail=[];
  if(path.waitingDoor){step({interact:true,targetId:path.waitingDoor},.1);step({},.2);elapsed+=.3;}
 }
 throw Error('Could not walk to '+goal.id);
}
function visit(o){
 walk(site(o.site));const r=world.command('captain',{action:'interact',site:o.site});assert.ok(r.ok,r.error);
 if(o.kind==='repair')step({hammer:true,itemSlot:3},.1);
 step({},o.seconds+.3);if(!store.load('captain').completed.includes(o.id))report.interaction={objective:o.id,pending:world.pending.get('captain'),hammerAt:actor.lanternHammerAt,itemSlot:actor.itemSlot,loadout:actor.heroLoadout,canAct:world.heroRuntime.canAct(actor),position:world.point(actor)};assert.ok(store.load('captain').completed.includes(o.id),'Completed '+o.id);mark(o.title);
}
function helm(){const h=shipObjects(ship()).find(o=>o.kind==='helm');step({walkToX:h.stand.x,walkToY:h.stand.y},5);step({interact:true,targetId:h.id},.1);step({},.1);assert.equal(actor.stationId,h.id);}
function directSail(goal,radius=12,limit=100){
 for(let t=0;t<12;t+=.1){const s=ship(),d=angleDelta(Math.atan2(goal.y-s.y,goal.x-s.x)-s.heading);if(Math.abs(d)<.1)break;step({turn:Math.max(-1,Math.min(1,d*2))},.1);}
 for(let t=0;t<limit;t+=.1){const s=ship(),d=Math.hypot(s.x-goal.x,s.y-goal.y);if(d<radius)break;const bearing=angleDelta(Math.atan2(goal.y-s.y,goal.x-s.x)-s.heading);step({forward:s.throttle<.4?1:0,turn:Math.max(-1,Math.min(1,bearing*2))},.1);}
 for(let t=0;t<3&&ship().throttle>0;t+=.1)step({forward:-1},.1);step({},1);assert.ok(Math.hypot(ship().x-goal.x,ship().y-goal.y)<radius+3,'Sailed to '+(goal.id??'waypoint'));mark('Sailed to '+(goal.name??goal.id??'Thais berth'));
}
function seaRoute(start,goal){
 const profile=world.atlas.profile,clear=(a,b)=>{const n=Math.ceil(Math.hypot(a.x-b.x,a.y-b.y)/2);for(let i=0;i<=n;i++)if(coastBlocked(profile,{x:a.x+(b.x-a.x)*i/Math.max(1,n),y:a.y+(b.y-a.y)*i/Math.max(1,n)},5))return false;return true;};
 if(clear(start,goal))return [goal];const size=8,point=(x,y)=>({x:x*size+4,y:y*size+4}),key=(x,y)=>x+':'+y,goalX=Math.floor(goal.x/size),goalY=Math.floor(goal.y/size),first={x:Math.floor(start.x/size),y:Math.floor(start.y/size),cost:0},open=[first],best=new Map([[key(first.x,first.y),first]]);let found;
 for(let n=0;open.length&&n<30000;n++){open.sort((a,b)=>a.cost+Math.hypot(a.x-goalX,a.y-goalY)-b.cost-Math.hypot(b.x-goalX,b.y-goalY));const current=open.shift();if(Math.hypot(point(current.x,current.y).x-goal.x,point(current.x,current.y).y-goal.y)<12&&clear(point(current.x,current.y),goal)){found=current;break;}
  for(const [dx,dy]of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]){const x=current.x+dx,y=current.y+dy,p=point(x,y),cost=current.cost+Math.hypot(dx,dy);if(p.x<10||p.y<10||p.x>profile.width-10||p.y>profile.height-10||best.get(key(x,y))?.cost<=cost||!clear(point(current.x,current.y),p))continue;const next={x,y,cost,parent:current};best.set(key(x,y),next);open.push(next);}
 }assert.ok(found,'A real sea route exists');const path=[goal];while(found){path.unshift(point(found.x,found.y));found=found.parent;}path[0]=start;const smoothed=[];let at=0;while(at<path.length-1){let end=path.length-1;while(end>at+1&&!clear(path[at],path[end]))end--;smoothed.push(path[end]);at=end;}return smoothed;
}
function sail(goal,radius=12){const target=coastalWaterPoint(world.atlas.profile,goal,6),path=seaRoute(ship(),target);for(let i=0;i<path.length;i++)directSail({...path[i],name:goal.name??goal.id??'Thais berth'},i===path.length-1?Math.min(radius,5):4,180);assert.ok(Math.hypot(ship().x-goal.x,ship().y-goal.y)<radius+6,'Reached the requested native sea landmark');}
function jump(goal){step({jump:true},1.21);step({jump:false},.05);for(let t=0;t<14&&actor.flight;t+=.1){const p=world.point(actor),dx=goal.x-p.x,dy=goal.y-p.y,n=Math.max(2,Math.hypot(dx,dy));step({moveX:dx/n,moveY:dy/n,run:true},.1);}step({},.2);assert.ok(actor.terrainSupport,'Landed on ground');}
try{
 const sailingOnly=process.argv.includes('--sailing-only');
 if(sailingOnly){for(const o of OBJECTIVES.filter(o=>o.chapter==='rookgaard'&&!['trial-buoy','launch-trial'].includes(o.id)))store.complete('captain',o.id);world.restoreShip(actor.team,store.load('captain'));world.place(actor,site('mara'));}
 for(const o of OBJECTIVES.filter(o=>o.chapter==='rookgaard'&&(!sailingOnly||['trial-buoy','launch-trial'].includes(o.id)))){
  if(o.kind==='sail'){
   assert.ok(world.command('captain',{action:'depart'}).ok);helm();sail(site(o.site));assert.ok(store.load('captain').completed.includes(o.id));
  }else if(o.kind==='dock'){sail(site(o.site),10);step({},3);assert.ok(store.load('captain').completed.includes(o.id));}
  else visit(o);
 }
 mark('Completed all five ship projects and docked after the bay trial');
 if(!sailingOnly){
  sail(site('crossing-light'),12);assert.ok(store.load('captain').completed.includes('crossing-light'));
  const rig=shipObjects(ship()).find(o=>o.kind==='rigging');step({leaveStation:true,walkToX:rig.stand.x,walkToY:rig.stand.y},4);
  for(let n=0;n<8&&!store.load('captain').completed.includes('crossing-repair');n++){
   const component=ship().components.find(c=>c.id===actor.crossingDamage?.part),centre=componentCentre(ship(),component),point=localToWorld(ship(),centre);
   step({itemSlot:3,hammer:true,aimX:point.x,aimY:point.y,aimZ:.85},.1);step({itemSlot:3},.8);
  }
  assert.ok(store.load('captain').completed.includes('crossing-repair'),'Repaired the actual damaged fitting');mark('Repaired storm damage');
  helm();sail(world.atlas.cities.find(c=>c.id==='thais').berth,12);
  const shore=site('elian');
  assert.ok(shore);sail(shore,15);step({leaveStation:true,walkToX:2,walkToY:.6},4);jump(shore);mark('Disembarked on the mainland');
  walk(site('elian'));
  const arrival=OBJECTIVES.find(o=>o.id==='thais-arrival');visit(arrival);assert.equal(store.load('captain').home,'thais');
  const entry=world.command('captain',{action:'activity',activity:'arcade'});assert.ok(entry.ok,entry.error);store.returnFromActivity('captain');mark('Entered Arcade through Elian and retained the Thais return harbor');
 }
 assert.ok(store.load('captain').boat);assert.deepEqual(report.relocations??[],[],'The journey requires no automatic repositioning');report.passed=true;
}catch(error){report.failure=error.stack;throw error;}
finally{report.simulationSeconds=world.time;report.completed=store.load('captain').completed;report.position=world.point(actor);report.ship={x:ship().x,y:ship().y,heading:ship().heading,throttle:ship().throttle,helm:actor.stationId};writeFileSync(resolve(output,'report.json'),JSON.stringify(report,null,2));store.close();}
