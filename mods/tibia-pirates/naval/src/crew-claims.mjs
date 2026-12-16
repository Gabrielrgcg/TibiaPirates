const indexes=new WeakMap();
const fields={station:a=>a.stationId,task:a=>a.botTask?.targetId,repair:a=>a.repair?.targetId};
class Claims{
 constructor(world){this.world=world;this.actors=new Map();this.targets=new Map();for(const a of world.crew)this.sync(a);}
 sync(actor){
  for(const [key]of this.actors.get(actor)??[]){const bucket=this.targets.get(key);bucket?.delete(actor);if(!bucket?.size)this.targets.delete(key);}
  const entries=[];
  if(!actor.dead)for(const [field,read]of Object.entries(fields)){
   const id=read(actor);if(!id)continue;const key=`${actor.team}:${id}`;
   let bucket=this.targets.get(key);if(!bucket){bucket=new Map();this.targets.set(key,bucket);}
   const flags=bucket.get(actor)??new Set();flags.add(field);bucket.set(actor,flags);entries.push([key]);
  }
  this.actors.set(actor,entries);
 }
 has(team,id,except,kinds){
  for(const [actor,flags]of this.targets.get(`${team}:${id}`)??[])
   if(actor!==except&&!actor.dead&&kinds.some(kind=>flags.has(kind)))return true;
  return false;
 }
}
/** Outside a crew step, rebuild to support immediate commands and independently driven tests. */
export function crewClaims(world){
 const prior=indexes.get(world);
 if(prior?.active)return prior.index;
 const index=new Claims(world);return index;
}
export function withCrewClaims(world,actor,work){
 let state=indexes.get(world);
 if(!state||state.time!==world.time||state.crew!==world.crew||state.count!==world.crew.length){state={time:world.time,crew:world.crew,count:world.crew.length,index:new Claims(world),active:false};indexes.set(world,state);}
 state.index.sync(actor);state.active=true;
 try{return work();}finally{state.index.sync(actor);state.active=false;}
}
export function refreshCrewClaim(world,actor){indexes.get(world)?.index.sync(actor);}
