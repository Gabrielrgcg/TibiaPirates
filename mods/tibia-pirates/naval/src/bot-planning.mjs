import {deckGoalWork,planDeckWork} from './navigation.mjs';
import {navigationRevision} from './navigation-revision.mjs';
import {routeKey} from './planning-metrics.mjs';

const schedulers=new WeakMap(),jobs=new WeakMap();
export const DEFAULT_BOT_PLANNING_QUOTA=256;
function scheduler(world){
 let state=schedulers.get(world);
 if(!state){state={time:null,remaining:0,units:0,queue:[],maxUnitsPerTick:0,longestSliceMs:0,completed:0,cancelled:0};schedulers.set(world,state);}
 if(state.time!==world.time){state.time=world.time;state.remaining=Math.max(0,Math.floor(world.botPlanningQuota??DEFAULT_BOT_PLANNING_QUOTA));state.units=0;}
 return state;
}
function valid(job){return !job.cancelled&&!job.actor.dead&&!job.actor.water&&!job.actor.knockdown&&routeKey(job.actor.local,job.requested)===job.key&&navigationRevision(job.ship,job.objects)===job.revision;}
/** A unit is a graph candidate, goal candidate or search expansion, never elapsed wall time. */
export function advanceBotPlanning(world){
 const state=scheduler(world),at=performance.now();
 while(state.remaining>0&&state.queue.length){
  const job=state.queue.shift();
  if(!valid(job)){job.status='invalid';job.cancelled=true;state.cancelled++;continue;}
  const step=job.work.next();state.remaining--;state.units++;
  if(step.done){job.status='ready';job.result=step.value;state.completed++;}
  else state.queue.push(job);
 }
 state.maxUnitsPerTick=Math.max(state.maxUnitsPerTick,state.units);
 state.longestSliceMs=Math.max(state.longestSliceMs,performance.now()-at);
}
function* routeWork(actor,requested,objects,ship){
 const goal=yield* deckGoalWork(requested,objects,ship);
 return {goal,path:goal?yield* planDeckWork({...actor.local},goal,objects,ship):[]};
}
export function requestBotRoute(world,actor,requested,objects,ship){
 const key=routeKey(actor.local,requested),revision=navigationRevision(ship,objects);let job=jobs.get(actor);
 if(!job||job.cancelled||job.key!==key||job.revision!==revision){
  if(job)job.cancelled=true;
  job={actor,requested:{...requested},objects,ship,key,revision,status:'pending',work:routeWork(actor,requested,objects,ship)};
  jobs.set(actor,job);scheduler(world).queue.push(job);
 }
 advanceBotPlanning(world);
 if(job.status==='ready'){jobs.delete(actor);return {status:'ready',...job.result};}
 return {status:job.status};
}
export function cancelBotPlanning(actor){const job=jobs.get(actor);if(job)job.cancelled=true;jobs.delete(actor);}
export const botPlanningState=actor=>jobs.get(actor)?.status??'idle';
export function botPlanningStats(world){const s=scheduler(world);return {maxUnitsPerTick:s.maxUnitsPerTick,longestSliceMs:s.longestSliceMs,completed:s.completed,cancelled:s.cancelled,pending:s.queue.filter(j=>!j.cancelled).length};}
