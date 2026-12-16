import {botPlanningState} from './bot-planning.mjs';
import {crewClaims} from './crew-claims.mjs';
import {stationOperational} from './component-damage.mjs';
import {canReachObject} from './interaction.mjs';
import {repairSites} from './repair-targets.mjs';
import {extractionSites} from './deck-damage.mjs';
import {deckGoal} from './navigation.mjs';
import {pointVelocity} from './rigid-body.mjs';

const angle=n=>Math.atan2(Math.sin(n),Math.cos(n));
function random(actor){let n=actor.jobRandom??[...actor.id].reduce((h,c)=>(h*31+c.charCodeAt(0))>>>0,860);n^=n<<13;n^=n>>>17;n^=n<<5;actor.jobRandom=n>>>0;return actor.jobRandom/4294967296;}
export function sailTrimTarget(world,ship,sail){
 const c=Math.cos(ship.heading),s=Math.sin(ship.heading),point={x:ship.x+sail.x*c-sail.y*s,y:ship.y+sail.x*s+sail.y*c};
 const field=world.environment.sample(point),velocity=pointVelocity(ship,point);
 const desired=angle(Math.atan2(field.wind.y-velocity.y,field.wind.x-velocity.x)-ship.heading-(sail.rotation??0)-Math.PI/2);
 return Math.max(-1.4,Math.min(1.4,desired>Math.PI/2?desired-Math.PI:desired<-Math.PI/2?desired+Math.PI:desired));
}
export function stepCrewJob(world,actor,ship,dt,objects){
 const claims=crewClaims(world);
 const claimed=id=>claims.has(actor.team,id,actor,['station','task']);
 const available=o=>!o.disabled&&stationOperational(ship,o.id,o.kind)&&!claimed(o.id)&&world.time>=(actor.jobBlocked?.[o.id]??0);
 const job=actor.crewJob??({helm:'helm',rigger:'sails',engineer:'repair',port:'gunner',starboard:'gunner'}[actor.role]??'deckhand');
 const eligible=(job==='repair'||job==='deckhand'||!actor.stationId)&&job!=='helm'&&job!=='sails';
 const repair=eligible&&(ship.supplies>0&&repairSites(ship).some(t=>!claims.has(actor.team,t.id,actor,['repair']))||extractionSites(world,ship).some(t=>!t.operatorId));
 if(repair){
  world.repairBotStep(actor,ship,dt);actor.botTask={kind:actor.extraction?'Removing harpoon':'Repairing',targetId:actor.repair?.targetId??actor.repairApproachId};return;
 }
 const old=actor.botTask;let object=objects.find(o=>o.id===old?.targetId&&available(o));
 if(job==='sails'){
  if(object){const sail=ship.sails.find(s=>s.id===object.id);if(!sail||sail.deployment===0||Math.abs(sail.trim-sailTrimTarget(world,ship,sail))<.04)object=null;}
  if(!object){const candidates=ship.sails.filter(s=>s.deployment>0).map(s=>({s,o:objects.find(o=>o.id===s.id),error:Math.abs(s.trim-sailTrimTarget(world,ship,s))})).filter(v=>v.o&&available(v.o)&&v.error>.06).sort((a,b)=>b.error-a.error||a.s.id.localeCompare(b.s.id));object=candidates[0]?.o;}
 }else if(job==='helm')object=objects.find(o=>o.id==='helm'&&available(o));
 else{
  const enemy=world.ships.find(s=>s.team!==actor.team&&s.phase==='sailing');
  const guns=objects.filter(o=>['cannon','mortar'].includes(o.kind)&&available(o)&&enemy&&Math.hypot(enemy.x-ship.x,enemy.y-ship.y)<=(o.kind==='mortar'?70:46)&&(o.kind==='mortar'||Math.abs(angle(Math.atan2(enemy.y-ship.y,enemy.x-ship.x)-ship.heading-(o.rotation??0)*Math.PI/180))<.63));
  if(!guns.some(o=>o.id===object?.id))object=guns.sort((a,b)=>Math.hypot(a.stand.x-actor.local.x,a.stand.y-actor.local.y)-Math.hypot(b.stand.x-actor.local.x,b.stand.y-actor.local.y)||a.id.localeCompare(b.id))[0];
 }
 if(object){
  if(actor.stationId&&actor.stationId!==object.id)world.releaseActor(actor);
  actor.botTask={kind:job==='sails'?'Adjusting sail':job==='helm'?'Steering':'Manning gun',targetId:object.id};
  if(actor.stationId===object.id)return;
  if(!actor.destination||old?.targetId!==object.id){world.setDestination(actor,object.stand);if(!actor.path?.length&&botPlanningState(actor)!=='pending'&&!canReachObject(actor,object)){actor.jobBlocked??={};actor.jobBlocked[object.id]=world.time+5;actor.botTask=null;return;}}
  world.followPath(actor,ship,dt,true);
  if(canReachObject(actor,object)&&Math.hypot(actor.local.x-object.stand.x,actor.local.y-object.stand.y)<.25)world.interact(actor.id,object.id);
  return;
 }
 if(actor.stationId)world.releaseActor(actor);
 if(actor.destination&&old?.kind==='Patrolling'){world.followPath(actor,ship,dt);return;}
 if(world.time<(actor.jobPatrolAt??0)){actor.botTask={kind:'Standing watch'};return;}
 actor.jobPatrolAt=world.time+3+random(actor)*5;
 const length=ship.layout?.structures.filter(p=>p.kind==='deck')??[];
 const candidate=length.length?length[Math.floor(random(actor)*length.length)]:{x:(random(actor)-.5)*5,y:(random(actor)-.5)*2};
 const goal=deckGoal(candidate,objects,ship);
 if(goal){world.setDestination(actor,goal);actor.botTask={kind:'Patrolling'};world.followPath(actor,ship,dt);}
}
