import {shipObjects,localToWorld,worldToLocal} from '../naval/src/naval-core.mjs';
import {tileDistance} from './combat.mjs';
import {canHarm} from './rpg.mjs';

const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y),floor=(a,b)=>Math.abs(a.z-b.z)<1.1;
/** Session-only selection, approach and pursuit. No client supplies an authoritative position. */
export class WorldInteractions{
 constructor(world){this.world=world;this.planningQueue=new Set();}
 sameLandFloor(p,q,support){
  if(p.floor!=null&&q.floor!=null)return p.floor===q.floor;
  if(floor(p,q))return true;
  return p.floor!=null&&(support??this.world.land.support(q))?.floor===p.floor;
 }
 interactionRay(p,target){
  const land=this.world.land;
  return target.passage?land.passageRay(p,target.passage):land.ray({...p,z:p.z+1.2},{...target.point,z:target.point.z+1.2});
 }
 resolve(a,id){
  if(typeof id!=='string'||id.length>200)throw Error('Choose a valid target.');const w=this.world,p=w.actorPoint(a);
  let o=w.monsters.get(id)??w.crew.find(v=>v.id===id&&v!==a&&!v.dead),point=o?w.targetPoint(o):null;
  if(!o){const {npcs,objects}=w.content;if(this.npcs!==npcs||this.objects!==objects||this.targetCount!==npcs.length+objects.length){this.npcs=npcs;this.objects=objects;this.targetCount=npcs.length+objects.length;this.targets=new Map([...objects,...npcs].map(o=>[o.id,o]));}o=this.targets.get(id);point=o?.point;}
  if(!o){const object=w.store.object(id);if(object&&['corpse','ground','map-item'].includes(object.kind)&&object.expires>w.epoch()){o={...object,kind:'loot'};point=w.items.point(object);}}
  if(!o){const object=w.nativeItems?.get(id);if(object){o={...object,kind:'loot'};point=w.items.point(object);}}
  if(!o&&id.startsWith('door:')){const d=w.land.geometry.door(id);if(d){o={id,kind:'door'};point={x:d[1],y:d[2],z:d[3]};}}
  if(!o&&id.startsWith('passage:')){const parts=id.split(':'),key=Math.floor(Number(parts[1])/32)+':'+Math.floor(Number(parts[2])/32),r=(w.land.geometry.passages.get(key)??[]).find(r=>r[0]===id);if(r){o={id,kind:r[9],passage:r};point={x:r[1],y:r[2],z:r[3]};}}
  if(!o&&!a.terrainSupport){const ship=w.actorHome(a),station=shipObjects(ship).find(v=>v.id===id);if(station){o={...station,kind:station.kind,station:true};point={...localToWorld(ship,station),z:p.z+(station.z??.85)-(a.local.z??.85)};}}
  if(!o||!point||distance(p,point)>48||!this.sameLandFloor(p,point)||o.invisibleUntil>w.time)throw Error('Target is not visible on this floor.');return {...o,point};
 }
 stopRoute(a){this.world.land.cancelRoute(a.id);a.landDestination=null;a.landPath=[];a.landRouteJob=null;a.destination=null;a.path=[];}
 cancel(a,{attack=false,route=true}={}){const w=this.world;this.planningQueue.delete(a.id);a.pendingAction=null;a.followTarget=null;a.chasing=false;a.intentPlan=null;w.land.cancelRoute('intent:'+a.id);if(route)this.stopRoute(a);if(attack)a.attackTarget=null;}
 follow(a,id){if(id===null){this.cancel(a);return {ok:true};}const target=this.resolve(a,id),w=this.world;if(!w.monsters.has(id)&&!w.crew.some(v=>v.id===id&&v!==a)&&!w.content.npcs.some(v=>v.id===id))throw Error('Choose a creature or player to follow.');this.cancel(a,{attack:true});a.followTarget=target.id;return {ok:true};}
 select(a,id){if(id===null){a.selectedTarget=null;return {ok:true};}const t=this.resolve(a,id);a.selectedTarget=t.id;return {ok:true};}
 attack(a,id){
  const w=this.world;if(id===null){this.cancel(a,{attack:true,route:false});return {ok:true};}const target=this.resolve(a,id);
  if(!w.monsters.has(id)&&!w.crew.some(v=>v.id===id&&v!==a))throw Error('This target cannot be attacked.');
  if(w.protected(a))throw Error('Leave temple protection before attacking.');
  if(!w.monsters.has(id)&&!canHarm(w.character(a.id),w.character(id),{safe:w.safe(a)||w.safe(w.active(id))}))throw Error('Both players must consent outside safe areas.');
  this.cancel(a);a.selectedTarget=a.attackTarget=target.id;a.chasing=a.chase===true;return {ok:true};
 }
 chase(a,enabled){if(typeof enabled!=='boolean')throw Error('Choose Stand or Chase.');a.chase=enabled;a.chasing=enabled&&Boolean(a.attackTarget);a.intentPlan=null;if(!enabled)this.cancel(a,{route:false});return {ok:true};}
 approach(a,request){
  if(!['interact','open','use-with','use-item'].includes(request.intent)||typeof request.receipt!=='string'||request.receipt.length>128)throw Error('Invalid approach action.');
  const target=this.resolve(a,request.targetId);this.cancel(a);a.pendingAction={targetId:target.id,intent:request.intent,receipt:request.receipt,uid:request.uid,location:request.location,at:this.world.time};
  if(this.ready(a,target,request.intent)){const action=a.pendingAction;a.pendingAction=null;return this.perform(a,action,target);}return {ok:true,pending:true};
 }
 ready(a,target,intent,p=this.world.heroRuntime.landPoint(a)){const w=this.world,range=target.station||['door','rope','ladder','descend'].includes(target.kind)?1.3:2;const reachable=['shovel','rope'].includes(target.kind)?tileDistance(p,target.point)<=1:distance(p,target.point)<=range;if(!reachable)return false;const hit=this.interactionRay(p,target);return (!hit||hit.id===target.id||w.nativeItems?.entries.get(target.native)?.solidIds.includes(hit.id));}
 perform(a,action,target){
  const w=this.world;if(action.intent==='open'){const kind=['chest','native-chest'].includes(target.kind)?'quest':'world';return w.items.open(a,action.location??{kind,objectId:target.id},action.receipt);}
  if(action.intent==='use-with')return this.useWith(a,{uid:action.uid,target:{kind:'object',id:target.id},receipt:action.receipt});
  if(action.intent==='use-item')return w.items.use(a,{action:'use-item',uid:action.uid,location:action.location,receipt:action.receipt});
  return w.command(a.id,{action:'interact',targetId:target.id,receipt:action.receipt});
 }
 step(a,dt){
  const w=this.world;if(a.dead||a.water||a.flight||a.connected===false){this.cancel(a,{attack:a.dead});return null;}
  if(a.selectedTarget&&a.selectedTarget!==a.attackTarget){try{this.resolve(a,a.selectedTarget);}catch{a.selectedTarget=null;}}
  if(a.attackTarget){try{this.resolve(a,a.attackTarget);}catch{if(a.selectedTarget===a.attackTarget)a.selectedTarget=null;this.cancel(a,{attack:true});}}
  if(a.followTarget&&w.crew.some(v=>v.id===a.followTarget&&v.connected===false)){this.cancel(a);return null;}
  if(!a.pendingAction&&!a.chasing&&!a.followTarget)return null;
  if(w.time-a.inputTime>.65&&a.inputTime>=0){this.cancel(a);return null;}
  try{
   const action=a.pendingAction,target=this.resolve(a,action?.targetId??a.followTarget??a.attackTarget),p=w.heroRuntime.landPoint(a);
   if(action&&w.time-action.at>30)throw Error('No reachable route to the target.');
   const reach=action||a.followTarget?0:(w.rpg.weapon(w.character(a.id)).range??1.5);
   const range=action?1.1:a.followTarget?1.2:Math.max(.6,reach-.2);
   const inRange=a.followTarget?distance(p,target.point)<=range:tileDistance(p,target.point)<=Math.floor(reach);
   if(action?this.ready(a,target,action.intent):inRange&&!w.land.ray({...p,z:p.z+.6},{...target.point,z:target.point.z+.6})){
    this.planningQueue.delete(a.id);a.intentPlan=null;w.land.cancelRoute('intent:'+a.id);if(a.followTarget)this.stopRoute(a);if(action){a.pendingAction=null;const result=this.perform(a,action,target);a.actionResult={...result,serial:(a.actionResult?.serial??0)+1};}return null;
   }
   if(a.stationId)throw Error('Leave the station before approaching a target.');
   if(!a.terrainSupport){const local=worldToLocal(w.actorHome(a),target.point);w.setDestination(a,local);return null;}
   let plan=a.intentPlan;
   const remaining=distance(p,target.point);
   if(plan&&remaining<plan.bestDistance-.15){plan.bestDistance=remaining;plan.bestAt=w.time;}
   const crowded=action&&remaining<8&&plan?.path&&w.bodies&&(plan.blockedAt!=null&&w.time-plan.blockedAt>.45||w.time-plan.bestAt>1.1)&&w.bodies.settledBlockers(a,p);
   if(!plan||crowded||distance(plan.target,target.point)>.75||plan.revision!==w.land.navigationRevision){
    // Candidate probes share a budget; the route solver has its own bounded queue.
    if(this.planTick!==w.time){this.planTick=w.time;this.plans=0;}this.planningQueue.add(a.id);if(this.plans>=2||this.planningQueue.values().next().value!==a.id)return null;this.planningQueue.delete(a.id);this.plans++;
    const blockedSegment=crowded||undefined;
    const others=action?w.crew.filter(other=>other!==a&&other.pendingAction?.targetId===target.id&&other.intentPlan?.goal):[];
    const direction=Math.atan2(p.y-target.point.y,p.x-target.point.x),candidates=[];
    for(let i=0;i<8;i++){
     const angle=direction+i*Math.PI/4;
     const q={x:target.point.x+Math.cos(angle)*range,y:target.point.y+Math.sin(angle)*range,z:target.point.z};
     const reserved=others.reduce((sum,other)=>sum+Math.max(0,1-distance(other.intentPlan.goal,q)),0);
     candidates.push({q,cost:distance(q,p)+reserved+(blockedSegment?.(target.point,q)?8:0)});
    }
    candidates.sort((a,b)=>a.cost-b.cost);
    let goal;
    for(const {q} of candidates){
     const support=w.land.support(q,{rise:.3,drop:.3});
     if(!support)continue;
     q.z=support.z;
     if(!this.sameLandFloor(p,q,support)||!w.land.clearance(q))continue;
     const hit=this.interactionRay(q,target);
     if(!hit||hit.id===target.id||w.nativeItems?.entries.get(target.native)?.solidIds.includes(hit.id)){goal=q;break;}
    }
    if(!goal)throw Error('No reachable position beside the target.');
    plan=a.intentPlan={target:{...target.point},goal,blockedSegment,bestAt:w.time,bestDistance:remaining,revision:w.land.navigationRevision,path:null,last:p,progressAt:w.time};
    const approach=blockedSegment?{blocked:blockedSegment,ready:q=>this.ready(a,target,action.intent,q)}:undefined;
    plan.job=w.land.requestRoute('intent:'+a.id,p,goal,{limit:1024,direct:Boolean(action),approach});
   }
   this.planningQueue.delete(a.id);
   if(!plan.path){
    if(!plan.job.done)return null;
    const path=plan.job.path;
    if(!path?.length||path.waitingDoor||path.waitingPassage||path.some(q=>!this.sameLandFloor(p,q)))throw Error('The route is blocked. Open the door or use the passage yourself.');
    plan.path=[...path];
   }
   if(distance(p,plan.last)>.1){plan.last={...p};plan.progressAt=w.time;}else if(w.time-plan.progressAt>4)throw Error('The approach is blocked.');
   while(plan.path.length&&distance(p,plan.path[0])<.12)plan.path.shift();const goal=plan.path[0];if(!goal){a.intentPlan=null;return null;}if(action&&w.bodies&&!plan.blockedSegment)return w.bodies.approachDirection(a,p,goal,dt);const d=Math.max(distance(p,goal),dt*3,.001);return {moveX:(goal.x-p.x)/d,moveY:(goal.y-p.y)/d};
  }catch(error){this.cancel(a);a.actionResult={ok:false,message:error.message,serial:(a.actionResult?.serial??0)+1};return null;}
 }
 groundToolTarget(a,target,type){
  const w=this.world,shovel=type===2554,message=shovel?'Use the shovel on a diggable hole.':'Use the rope on a rope spot.';
  if(!a.terrainSupport||target.shipId||target.kind==='item'&&target.location?.kind!=='world')throw Error(message);
  const point=target.kind==='surface'?target.point:target.id===a.id?w.point(a):this.resolve(a,target.id).point;
  if(!point||![point.x,point.y,point.z].every(Number.isFinite)||!floor(point,w.point(a))||distance(point,w.point(a))>48)throw Error('Choose a tile on your floor.');
  const x=Math.floor(point.x),y=Math.floor(point.y),level=a.groundSurface.floor;
  const id=shovel?w.mechanisms.shovelTiles.get(x+':'+y+':'+level):'passage:'+x+':'+y+':'+level;
  if(!id)throw Error(message);
  if(!shovel){
   const rows=w.land.geometry.passages.get(Math.floor(x/32)+':'+Math.floor(y/32));
   if(!rows?.some(row=>row[0]===id&&row[9]==='rope'))throw Error(message);
  }
  return this.resolve(a,id);
 }
 useWith(a,request){
  const w=this.world,c=w.character(a.id),item=w.store.item(c,request.uid);if(w.store.inDepot(c,item))throw Error('Use a carried item.');const target=request.target;if(!target||typeof target!=='object')throw Error('Choose a compatible target.');
  if(item.type===2580){if(target.kind!=='surface')throw Error('Use the rod on fishable water.');w.flush(a.id);const result=w.store.transact(w.owner(a.id),a.id,request.receipt,request,d=>{w.fishing.cast(a,d,w.epoch(),target.point);return {ok:true};});w.characters.set(a.id,w.store.character(w.owner(a.id),a.id));return result;}
  const rune=[...w.rpg.spells.values()].find(s=>s.item===item.type);if(rune){const t=target.id===a.id?a:this.resolve(a,target.id);if(!w.monsters.has(t.id)&&!w.crew.some(v=>v.id===t.id))throw Error('Use the rune on a creature.');return w.cast(a,{action:'cast',spellId:rune.id,uid:item.uid,targetId:t.id,receipt:request.receipt});}
  const type=item.type,groundTool=type===2120||type===2554;
  const object=groundTool?this.groundToolTarget(a,target,type):this.resolve(a,target.id);
  if(!groundTool&&!(type===2553&&object.kind==='pick'||item.actionId&&object.kind==='door'))throw Error('This item cannot be used on that target.');
  if(item.actionId){const door=w.atlas.data.mechanisms?.find(m=>m.id===object.id&&m.kind==='key-door');if(!door||door.actionId!==item.actionId)throw Error('The key does not match this door.');}
  if(!this.ready(a,object,'use-with'))return this.approach(a,{...request,targetId:object.id,intent:'use-with'});
  return w.command(a.id,{action:'interact',targetId:object.id,receipt:request.receipt});
 }
 state(a){return {routing:Boolean(a.landDestination||a.destination),selectedTarget:a.selectedTarget??null,followTarget:a.followTarget??null,attackTarget:a.attackTarget??null,chase:a.chase===true,chasing:a.chasing===true,pendingAction:a.pendingAction?{targetId:a.pendingAction.targetId,intent:a.pendingAction.intent}:null,actionResult:a.actionResult??null};}
}
