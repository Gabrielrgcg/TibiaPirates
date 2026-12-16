import {angleDelta} from '../../naval/src/naval-core.mjs';
import {coastBlocked,coastalWaterPoint} from '../../fishing/src/coastal-map.mjs';
import {shipObjects,localToWorld,worldToLocal} from '../../naval/src/naval-core.mjs';
import {deckContains,deckElevation} from '../../naval/src/deck-geometry.mjs';
import {walkable} from '../../naval/src/navigation.mjs';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';import {resolve} from 'node:path';import {randomUUID} from 'node:crypto';
import {loadWorldAtlas} from '../atlas.mjs';import {WorldStore} from '../store.mjs';import {ItemCatalogue} from '../items.mjs';import {PersistentWorld} from '../simulation.mjs';import {createClassicRules} from '../classic.mjs';
const output=resolve(process.env.WORLD_REVIEW_DIRECTORY??'build/pirates-mmo-review/'+(process.env.WORLD_ROUTE_REPRO==='1'?'route-repro':'journey'));await mkdir(output,{recursive:true});const atlas=loadWorldAtlas(),store=new WorldStore(process.env.WORLD_JOURNEY_SAVE??resolve(output,'save-'+Date.now()+'.sqlite'),{catalogue:new ItemCatalogue(atlas.data.items)}),classic=await createClassicRules();let rng=0x860;const random=()=>{rng=(Math.imul(rng,1664525)+1013904223)>>>0;return rng/4294967296;};let world;world=new PersistentWorld({store,atlas,classic,now:()=>1795153655000+world.time*1000,random});const c=process.env.WORLD_JOURNEY_SAVE?store.listCharacters('journey')[0]:store.createCharacter('journey',{name:'Journey Mariner',sex:'male'}),a=world.join('journey',c.id),report={milestones:[],positionEdits:0};if(process.env.WORLD_JOURNEY_SAVE){world.time=c.journey?.onlineSeconds??0;report.resumedFrom=process.env.WORLD_JOURNEY_SAVE;}let seq=0;report.placements=[];report.waterEntries=[];const place=world.place.bind(world);world.place=(actor,p)=>{report.placements.push({time:world.time,p,from:world.point(actor),via:new Error().stack.split('\n').slice(2,5)});return place(actor,p);};const overboard=world.overboard.bind(world);world.overboard=(actor,ship,cause)=>{report.waterEntries.push({time:world.time,point:world.point(actor),last:actor.worldPosition,cause,via:new Error().stack.split('\n').slice(2,5)});return overboard(actor,ship,cause);};
const command=d=>world.command(a.id,{...d,receipt:randomUUID()}),dist=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y),self=()=>world.character(a.id),mark=name=>{world.flush(a.id);const m={name,time:world.time,position:world.point(a),level:self().level,hp:self().hp};report.milestones.push(m);console.log(JSON.stringify(m));};
function step(input={},seconds=.2){for(let t=0;t<seconds-1e-9;){const dt=Math.min(1/30,seconds-t);t+=dt;world.input(a.id,input,++seq);world.step(dt);assert(!a.dead,'Normal-input journey survived: '+JSON.stringify({position:world.point(a),time:world.time}));}}
function detourAroundBody(path,index){
 const start=world.heroRuntime.landPoint(a),blocked=world.bodies.settledBlockers(a,start);
 let end=index;
 while(end+1<path.length&&dist(start,path[end+1])<4&&Math.abs(start.z-path[end+1].z)<.3)end++;
 const goal=path[end];
 const ready=p=>{
  const d=dist(p,goal);if(d>.7||blocked(p,goal))return false;
  const move=world.land.move(p,{x:(goal.x-p.x)/Math.max(d,.001),y:(goal.y-p.y)/Math.max(d,.001)},1,d);
  return move.support&&dist(move.point,goal)<.02&&Math.abs(move.point.z-goal.z)<.04;
 };
 const job=world.land.requestRoute('journey-detour',start,goal,{limit:1024,approach:{blocked,ready}});
 for(let n=0;n<300&&!job.done;n++)step({},1/30);
 assert(job.done&&(job.path?.length||end>index&&ready(start)),'Walk around the stationary body to the next clear waypoint');
 path.splice(index,end-index,...job.path);
}
function walk(object,reach=2.3){const goal=object.point??object;let last='',stale=0,detours=0;const visits=new Map();let continuation=null,expectedStart=null,revision=world.land.doorRevision;
 const movingTarget=world.monsters.get(object.id)===goal;
 const reached=p=>dist(p,goal)<reach&&Math.abs(p.z-goal.z)<.3&&world.near(a,goal,2.4);
 rounds:for(let round=0;round<180;round++){const start=world.heroRuntime.landPoint(a),plannedGoal={...goal};if(reached(start)){step({},.1);return;}
 const candidates=[];for(let x=-1.5;x<=1.5;x+=.5)for(let y=-1.5;y<=1.5;y+=.5){const p={x:goal.x+x,y:goal.y+y,z:goal.z},s=world.land.support(p);if(s&&dist(p,goal)<Math.max(.01,Math.min(2.4,reach-.1))&&world.land.clearance({...p,z:s.z})&&!world.land.ray({...p,z:s.z+1.2},{...goal,z:goal.z+1.2}))candidates.push({...p,z:s.z});}candidates.sort((p,q)=>dist(p,start)-dist(q,start));let path=continuation&&revision===world.land.doorRevision&&dist(start,expectedStart)<.6&&Math.abs(start.z-expectedStart.z)<.3?continuation:null;continuation=null;for(const p of (path?[]:candidates).slice(0,dist(start,goal)<24?49:3)){const result=world.land.route(start,p,{limit:4096});if(result.length||result.waitingDoor||result.waitingPassage){path=result;break;}}assert(path,'Reachable route: '+JSON.stringify({id:object.id,start,goal,stats:world.land.routeStats}));
 for(let index=0;index<path.length;index++){const waypoint=path[index];let previous,previousDistance=Infinity;for(let n=0;n<500;n++){const p=world.point(a),d=dist(p,waypoint);
 if(movingTarget&&reached(p)){step({},.1);return;}
 if(movingTarget&&dist(plannedGoal,goal)>.75){continuation=null;continue rounds;}
 if(n%15===0){
  if(previous&&dist(p,previous)<.02&&d>=previousDistance-.02){
   const body=world.bodies.index.bodies.get(a.id),hit=body&&world.bodies.index.first(body,p,waypoint);
   if(hit?.body.fixed){assert(++detours<=8,'Repeated body obstruction on the route to '+object.id);detourAroundBody(path,index);index--;break;}
   if(hit?.body.kind==='monster'&&world.species.get(hit.body.entity.type)?.hostile){
    const enemy=hit.body.id;
    command({action:'target',targetId:enemy});
    for(let t=0;t<20&&world.monsters.has(enemy)&&dist(world.point(a),hit.body.entity)<1.5;t+=.2)step({},.2);
    if(!world.monsters.has(enemy)){continuation=null;continue rounds;}
   }
  }
  previous={...p};previousDistance=d;
 }
 if(d<.02&&Math.abs(p.z-waypoint.z)<.04)break;const dt=Math.min(1/30,d/4.2);step({moveX:(waypoint.x-p.x)/Math.max(.001,d),moveY:(waypoint.y-p.y)/Math.max(.001,d),run:true},dt);if(n===499)throw Error('Movement stalled '+JSON.stringify({target:object.id,waypoint,p,body:world.bodies.index.first(world.bodies.index.bodies.get(a.id),p,waypoint)?.body.id,notice:a.landNotice,terrain:a.terrainSupport,ground:a.groundSurface,water:a.water,flight:a.flight,input:a.input}));}}
 (report.routes??=[]).push({goal:object.id,start,end:world.point(a),waitingDoor:path.waitingDoor,waitingPassage:path.waitingPassage,length:path.length});report.routes=report.routes.slice(-8);continuation=path.continuation;expectedStart=path.nextStart;revision=world.land.doorRevision;if(path.waitingDoor||path.waitingPassage)command({action:'interact',targetId:path.waitingDoor??path.waitingPassage});const p=world.point(a),key=[p.x,p.y,p.z].map(n=>n.toFixed(2)).join(':');visits.set(key,(visits.get(key)??0)+1);assert(visits.get(key)<4,'Route cycle: '+JSON.stringify({goal:object.id,routes:report.routes}));stale=key===last?stale+1:0;last=key;assert(stale<3,'Route made progress: '+object.id);
 }throw Error('Journey route exceeded its bound: '+object.id);}
const object=id=>world.content.objects.find(o=>o.id===id),npc=id=>world.content.npcs.find(o=>o.id===id),visit=id=>{
 const o=object(id)??npc(id);
 walk(o,['chest','native-chest'].includes(o.kind)?2:2.3);
 if(o.kind==='chest'||o.kind==='native-chest'){
  const location={kind:'quest',objectId:id};
  const open=()=>command({action:'open-container',location}).container;
  let panel=open();
  for(const item of panel.items){
   command({action:'transfer-item',uid:item.uid,count:item.count,from:panel.location,
    to:{kind:'inventory',parent:'inventory'},sourceRevision:panel.revision,destinationRevision:self().inventoryRevision});
   panel=open();
  }
  assert.equal(panel.items.length,0,'The character takes every quest reward');
 }else command({action:'interact',targetId:id});
 mark(id);
};
function crossSewerBridge(){
 const west=atlas.source({x:32099,y:32205,z:8}),east=atlas.source({x:32102,y:32205,z:8});
 visit('bridge-west');assert(world.mechanisms.state.bridge);
 walk({id:'West bridge landing',point:west},.15);
 const panels=new Set();
 for(let n=0;n<60&&world.point(a).x<east.x-.1;n++){
  step({moveX:1},1/30);assert(a.terrainSupport&&!a.flight&&!a.water,'Walked on the lowered bridge');
  if(a.terrainSupport.startsWith('mechanism:bridge/'))panels.add(a.terrainSupport);
 }
 assert.equal(panels.size,2);assert(dist(world.point(a),east)<.2);
 visit('bridge-east');assert.equal(world.mechanisms.state.bridge,false);
 visit('bridge-east');assert.equal(world.mechanisms.state.bridge,true);
 mark('Crossed both drawbridge tiles and operated both levers');
}
function huntGold(){const wanted=95;command({action:'move-item',uid:self().items.find(i=>i.type===2384).uid,parent:'inventory',slot:'left'});for(let n=0;store.gold(self())<wanted&&n<60;n++){if(self().hp<60){visit('healer-rook');command({action:'heal',npcId:'healer-rook'});visit('riona');const entrance=object('fittings-cache');walk(entrance);}
 const p=world.point(a),target=[...world.monsters.values()].filter(m=>m.type==='rat'&&Math.abs(m.z-p.z)<1&&dist(m,p)<30).sort((a,b)=>dist(a,p)-dist(b,p))[0];assert(target,'A native rat is available for ordinary hunting');walk({id:target.id,point:target},1.1);command({action:'target',targetId:target.id});for(let t=0;t<60&&world.monsters.has(target.id);t+=.2){if(dist(world.point(a),target)>1.3)walk({id:target.id,point:target},1.1);step({},.2);}assert(!world.monsters.has(target.id),'Equipment auto-attack kills the rat: '+JSON.stringify({target,player:world.point(a),attackTarget:a.attackTarget,weapon:world.rpg.weapon(self()),skill:self().skills.sword}));for(const corpse of store.objects('corpse').filter(o=>o.owner===a.id&&dist(o.position,world.point(a))<2))for(const item of corpse.items.filter(i=>i.type===2148))command({action:'loot',objectId:corpse.id,uid:item.uid});}assert(store.gold(self())>=wanted);mark('Hunted native rats and looted supplies gold');}
const ownShip=()=>world.ships.find(s=>s.owner===a.id);
function deckPoint(s,goal){const points=[];for(let x=-10;x<=10;x+=.25)for(let y=-4;y<=4;y+=.25){const local={x,y,z:deckElevation({x,y},s)};if(deckContains(local,s)&&walkable(local,shipObjects(s),s))points.push({...localToWorld(s,local),z:local.z,local});}return points.sort((p,q)=>dist(p,goal)-dist(q,goal))[0];}
function jumpTo(goal,{allowSwimming=false}={}){step({jump:true},.033);step({jump:false},.03);for(let t=0;t<8&&!(allowSwimming&&a.water)&&(a.flight||!a.terrainSupport&&!a.activeShipId);t+=.033){const p=world.point(a),d=dist(p,goal);step({moveX:(goal.x-p.x)/Math.max(.8,d),moveY:(goal.y-p.y)/Math.max(.8,d),run:true},.033);}step({},.1);if(!allowSwimming)assert(!a.water,'The standard jump reaches its supporting surface');}
function station(id){const s=ownShip(),o=shipObjects(s).find(o=>o.id===id);assert(o);world.input(a.id,{leaveStation:true,walkToX:o.stand.x,walkToY:o.stand.y},++seq);for(let t=0;t<12;t+=.1){step({},.1);if(dist(a.local,o.stand)<.15)break;}command({action:'interact',targetId:id});assert.equal(a.stationId,id);}
function boardPhysical(){const s=ownShip(),deck=[];for(let x=-10;x<=10;x+=.5)for(let y=-4;y<=4;y+=.5){const p={x,y,z:deckElevation({x,y},s)};if(deckContains(p,s)&&walkable(p,shipObjects(s),s))deck.push({...localToWorld(s,p),z:p.z});}const shore=[];for(let x=Math.floor(s.x-20)+.5;x<s.x+20;x++)for(let y=Math.floor(s.y-20)+.5;y<s.y+20;y++){const p={x,y,z:1.205},support=world.land.support(p);if(support?.floor!==7||!world.land.clearance(p))continue;const goal=deck.reduce((a,b)=>dist(p,a)<dist(p,b)?a:b);shore.push({p,goal,gap:dist(p,goal)});}shore.sort((a,b)=>a.gap-b.gap);const target=shore[0];assert(target?.gap<14,'A reachable boarding gap exists: '+JSON.stringify(target));walk({id:'Boarding shore',point:target.p},.3);jumpTo(target.goal,{allowSwimming:true});
 for(let tries=0;!a.activeShipId&&tries<100;tries++){
  const shipId=a.water?.swimming&&world.snapshot(a.id).self.boardingShipId;
  if(shipId===s.id){command({action:'board',shipId});mark('Climbed aboard from the water');break;}
  const p=world.point(a),d=Math.max(.1,dist(p,s));step({moveX:(s.x-p.x)/d,moveY:(s.y-p.y)/d},.1);
 }
 report.boarding={target,point:world.point(a),activeShipId:a.activeShipId,support:a.supportShipId,terrain:a.terrainSupport,flight:a.flight,water:a.water,ship:{x:s.x,y:s.y,heading:s.heading}};assert.equal(a.activeShipId,s.id,'Physical boarding transfers support: '+JSON.stringify(report.boarding));mark('Boarded personal vessel');}
function directSail(goal,radius=4,limit=180){const s=ownShip();for(let t=0;t<limit;t+=.1){const d=dist(s,goal);if(d<radius)break;const bearing=angleDelta(Math.atan2(goal.y-s.y,goal.x-s.x)-s.heading);step({forward:Math.abs(bearing)>1.1?0:d<10?.25:1,turn:Math.max(-1,Math.min(1,bearing*2))},.1);}step({forward:-1},3);assert(dist(s,goal)<radius+2,'Sailed to waypoint: '+JSON.stringify({goal,ship:{x:s.x,y:s.y,heading:s.heading,vx:s.vx,vy:s.vy},anchor:world.anchors.states}));}
function seaRoute(start,goal){
 const profile=atlas.profile,clear=(a,b)=>{const n=Math.ceil(Math.hypot(a.x-b.x,a.y-b.y)/2);for(let i=0;i<=n;i++)if(coastBlocked(profile,{x:a.x+(b.x-a.x)*i/Math.max(1,n),y:a.y+(b.y-a.y)*i/Math.max(1,n)},5))return false;return true;};
 if(clear(start,goal))return [goal];const size=8,point=(x,y)=>({x:x*size+4,y:y*size+4}),key=(x,y)=>x+':'+y,goalX=Math.floor(goal.x/size),goalY=Math.floor(goal.y/size),first={x:Math.floor(start.x/size),y:Math.floor(start.y/size),cost:0},open=[first],best=new Map([[key(first.x,first.y),first]]);let found;
 for(let n=0;open.length&&n<30000;n++){open.sort((a,b)=>a.cost+Math.hypot(a.x-goalX,a.y-goalY)-b.cost-Math.hypot(b.x-goalX,b.y-goalY));const current=open.shift();if(Math.hypot(point(current.x,current.y).x-goal.x,point(current.x,current.y).y-goal.y)<12&&clear(point(current.x,current.y),goal)){found=current;break;}
  for(const [dx,dy]of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]){const x=current.x+dx,y=current.y+dy,p=point(x,y),cost=current.cost+Math.hypot(dx,dy);if(p.x<10||p.y<10||p.x>profile.width-10||p.y>profile.height-10||best.get(key(x,y))?.cost<=cost||!clear(point(current.x,current.y),p))continue;const next={x,y,cost,parent:current};best.set(key(x,y),next);open.push(next);}
 }assert.ok(found,'A real sea route exists');const path=[goal];while(found){path.unshift(point(found.x,found.y));found=found.parent;}path[0]=start;const smoothed=[];let at=0;while(at<path.length-1){let end=path.length-1;while(end>at+1&&!clear(path[at],path[end]))end--;smoothed.push(path[end]);at=end;}return smoothed;
}
function sail(goal){const target=coastalWaterPoint(atlas.profile,goal,6),path=seaRoute(ownShip(),target);for(const point of path)directSail(point,3,240);mark('Sailed to '+(goal.name??'waypoint'));}
function deliver(){for(const [type,required]of Object.entries({'world:timber':10,'world:fitting':4,'world:sailcloth':6,2120:4,2689:2,'world:chart':1})){const count=Math.min(required-(self().construction?.materials?.[type]??0),store.amount(self(),type));if(count>0)command({action:'deliver-boat',npcId:'mara',type,count});}}
function approachNpc(targetId){
 const result=command({action:'approach',targetId,intent:'interact'});
 for(let t=0;a.pendingAction&&t<30;t+=.1)step({},.1);
 assert.equal((result.npc??a.actionResult?.npc)?.id,targetId,'Approach opens the dialogue for '+targetId);
 mark(targetId);
}
function mainland(){const city=atlas.cities[1];station('helm');sail({...city.point,name:'Thais landing'});const s=ownShip(),rig=shipObjects(s).find(o=>o.kind==='rigging');station(rig.id);step({sails:-1},2.3);const anchor=shipObjects(s).find(o=>o.kind==='anchor');station(anchor.id);step({anchorAction:'activate'},3);const goal=deckPoint(s,city.point);world.input(a.id,{leaveStation:true,walkToX:goal.local.x,walkToY:goal.local.y},++seq);step({},5);jumpTo(city.point);assert(a.terrainSupport,'Physical disembarking reaches the mainland');mark('Disembarked in Thais');command({action:'disembark'});assert.equal(self().home,'thais');approachNpc('thais-healer');command({action:'heal',npcId:'thais-healer'});approachNpc('thais-bank');command({action:'bank',npcId:'thais-bank',operation:'deposit',count:1});command({action:'bank',npcId:'thais-bank',operation:'withdraw',count:1});approachNpc('thais-depot');const coat=self().items.find(i=>i.type===2651);if(coat){command({action:'depot',npcId:'thais-depot',uid:coat.uid,parent:'depot'});command({action:'depot',npcId:'thais-depot',uid:coat.uid,parent:'inventory'});}approachNpc('thais-trader');command({action:'buy',npcId:'thais-trader',type:2050,count:1});const torch=self().items.find(i=>i.type===2050);command({action:'use-light',uid:torch.uid});command({action:'move-item',uid:torch.uid,parent:'inventory',slot:'ammo'});approachNpc('thais-instructor');approachNpc('thais-games');command({action:'game-check'});mark('Mainland services and safe Games entry');boardPhysical();mark('Returned aboard after mainland exploration');}

function harborTrial(){boardPhysical();const s=ownShip(),anchor=shipObjects(s).find(o=>o.kind==='anchor');station(anchor.id);step({anchorAction:'activate'},.1);const rig=shipObjects(s).find(o=>o.kind==='rigging');station(rig.id);step({sails:1},2.3);command({action:'repair'});station('helm');const city=atlas.cities[0],bay={x:city.berth.x-Math.cos(city.berth.heading)*24,y:city.berth.y-Math.sin(city.berth.heading)*24};directSail(bay,3);assert(dist(s,city.berth)>14);mark('Sailed the trial bay');directSail(city.berth,5);step({forward:-1},4);world.flush(a.id);report.trial={...self().boat.trial};assert(self().boat.departureReady,'Completed all harbor lessons: '+JSON.stringify(report.trial));mark('Harbor trial complete');sail({...atlas.cities[1].berth,name:'Thais harbor'});}

try{if(process.env.WORLD_JOURNEY_PHASE==='return'){boardPhysical();mark('Returned aboard after mainland exploration');report.passed=true;}else if(process.env.WORLD_JOURNEY_PHASE==='vessel'){harborTrial();mainland();report.passed=true;}else if(process.env.WORLD_JOURNEY_PHASE==='mainland'){mainland();report.passed=true;}else if(process.env.WORLD_ROUTE_REPRO==='1'){world.update(a,d=>store.addItem(d,2120));world.place(a,{x:200.50502525316918,y:389.50502525316915,z:1.205});report.positionEdits++;visit('timber-beach');report.passed=true;}else{mark('Fresh character in temple');const food=self().items.find(i=>i.type===2666);command({action:'consume',uid:food.uid});visit('willie-spellbook');assert(self().spells.includes('light'));visit('amber');visit('riona');crossSewerBridge();visit('rapier-chest');visit('amber');command({action:'quest',npcId:'amber',questId:'rapier'});mark('Rapier complete');visit('riona');for(const [type,slot]of [[2512,'right'],[2467,'armor'],[2643,'feet']]){command({action:'buy',npcId:'riona',type,count:1});command({action:'move-item',uid:self().items.find(i=>i.type===type).uid,parent:'inventory',slot});}visit('fittings-cache');huntGold();visit('riona');command({action:'sell',npcId:'riona',type:2382,count:1});command({action:'buy',npcId:'riona',type:2120,count:1});command({action:'buy',npcId:'riona',type:'world:timber',count:1});visit('healer-rook');command({action:'heal',npcId:'healer-rook'});walk({id:'Wasp tower ground',point:atlas.source({x:32000,y:32139,z:7})});mark('Reached wasp tower ground');visit('honey-flower');visit('lee-delle');command({action:'quest',npcId:'lee-delle',questId:'honey'});mark('Honey Flower complete');visit('healer-rook');command({action:'heal',npcId:'healer-rook'});const nextFood=self().items.find(i=>i.type===2666);if(nextFood)command({action:'consume',uid:nextFood.uid});for(const id of ['north-mark','lookout','timber-east','timber-west'])visit(id);visit('mara');deliver();visit('timber-beach');visit('shore-mark');visit('mara');command({action:'quest',npcId:'mara',questId:'chart'});mark('Chart reconstructed');deliver();visit('riona');command({action:'buy',npcId:'riona',type:2120,count:3});command({action:'buy',npcId:'riona',type:2689,count:2});visit('mara');command({action:'build-boat',npcId:'mara'});mark('Built starter vessel with real materials');harborTrial();mainland();report.passed=true;}}catch(error){report.error=error.stack;process.exitCode=1;console.error(error.message);}finally{report.character={inventory:self().items,weight:store.weight(self()),capacity:self().capacity,construction:self().construction,level:self().level,journey:self().journey,quests:self().quests};await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));world.close();store.close();classic.close();}
