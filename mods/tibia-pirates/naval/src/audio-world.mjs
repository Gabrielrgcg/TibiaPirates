import {clamp} from './audio-policy.mjs';
import {deckPoint} from './audio-journal.mjs';
import {harpoonTension,HARPOON_FORCE_LIMIT} from './harpoon-load.mjs';
import {MonsterAudioState} from './audio-monsters.mjs';
import {MaterialAudioState} from './audio-materials.mjs';
import {floodingHoles} from './deck-leaks.mjs';

const smooth=(a,b,value)=>{const t=clamp((value-a)/(b-a));return t*t*(3-2*t);};
export function sailingWash(speed){
 const moving=smooth(.15,.8,speed),fast=smooth(2,4,speed);
 return {slow:moving*Math.sqrt(1-fast),fast:moving*Math.sqrt(fast)};
}
export function submergedPirate(actor,seaLevel=0){
 const body=actor.krakenMotion??actor.water;
 return !actor.dead&&!actor.disconnected&&!body?.consumed&&Number.isFinite(body?.z)&&body.z<seaLevel-.45?body:null;
}
export function shipStrain(ship,forces){
 if(!forces.length)return 0;
 let x=0,y=0,total=0;for(const force of forces){x+=force.x;y+=force.y;total+=Math.hypot(force.x,force.y);}
 const speed=Math.hypot(ship.vx??0,ship.vy??0),motion=speed>.4?Math.max(0,-(x*ship.vx+y*ship.vy)/speed):0;
 const drive=Math.abs(ship.throttle??0)>.2?Math.max(0,-Math.sign(ship.throttle)*(x*Math.cos(ship.heading??0)+y*Math.sin(ship.heading??0))):0;
 const opposition=(total-Math.hypot(x,y))/2+Math.max(motion,drive),minimum=Math.max(20,Math.min(45,(ship.mass??110)*.3));
 return opposition>minimum?clamp((opposition-minimum)/(minimum*2))*.7+.3:0;
}
export function ropeAudioSources(state){
 const result=[],ids=new Set();
 for(const line of [...state.cables??[],...state.tethers??[]]){
  const ship=state.ships.find(s=>s.id===line.shipId||(line.team!=null&&s.team===line.team)),target=state.ships.find(s=>s.id===line.targetId)??state.creatures?.find(c=>c.id===line.targetId)??state.map?.islands?.find(i=>i.id===line.targetId);
  const id=line.id??line.weaponId;if(!ship||!target||ids.has(id))continue;ids.add(id);
  const mount=ship.harpoons?.find(w=>w.id===line.weaponId)??line.mount,point=mount?deckPoint(ship,mount):ship;
  const end=line.anchor&&line.targetKind!=='terrain'?deckPoint(target,line.anchor):target,dx=end.x-point.x,dy=end.y-point.y,distance=Math.hypot(dx,dy);
  // Old local hosts omit the measured tether load; disclosed geometry uses the same force law.
  const tension=Number.isFinite(line.tension)?line.tension:Math.min(HARPOON_FORCE_LIMIT,harpoonTension(distance,line.length??distance));
  const ratio=clamp(tension/(line.breakingForce??line.breakForce??HARPOON_FORCE_LIMIT)),force=distance>.01?{x:dx/distance*tension,y:dy/distance*tension}:{x:0,y:0};
  result.push({line,id,ship,target,point,tension,ratio,force});
 }
 return result;
}
export class WorldSoundState{
 constructor(){this.reset();}
 reset(){this.pulses=new Map();this.mechanisms=new Map();this.monsters=new MonsterAudioState();this.materials=new MaterialAudioState();this.time=-Infinity;this.epoch=null;}
 update(state,{ships=state.ships,crew=state.crew,seaHeight=()=>0}={}){
  const epoch=state.audio?.epoch??null;if(state.time<this.time||epoch!==this.epoch)this.reset();const baseline=this.time===-Infinity;this.time=state.time;this.epoch=epoch;
  const loops=new Map(),events=[...this.monsters.update(state,{baseline}),...this.materials.update(state,{baseline})],next=new Map(),loads=new Map(),mechanisms=new Map();
  const loop=(key,cue,volume,position,sourceId)=>{if(volume>.005)loops.set(key,{cue,volume,position,sourceId});};
  const mechanism=(key,cue,angle,pitch,position)=>{
   const old=this.mechanisms.get(key),delta=old?Math.abs(Math.atan2(Math.sin(angle-old.angle),Math.cos(angle-old.angle)))+Math.abs(pitch-old.pitch):0;
   const movedAt=delta>.002?state.time:old?.movedAt??-Infinity;mechanisms.set(key,{angle,pitch,movedAt});
   if(!baseline&&old&&state.time-movedAt<.18)loop(key,cue,.7,position,key);
  };
  const pulse=(key,cue,active,volume,position,sourceId,interval)=>{
   const old=this.pulses.get(key),play=active&&!baseline&&(!old||!old.active||state.time-old.last>=interval);
   next.set(key,{active,last:play?state.time:old?.last??state.time});if(play)events.push({cue,volume,position,sourceId});
  };
  for(const ship of ships??[]){
   if(ship.phase!=='sailing')continue;
   const holes=floodingHoles(ship);if(holes.length)loop(ship.id+':flood','hull.flood',Math.min(.7,.25+.1*Math.sqrt(holes.length)),ship,ship.id);
   const wash=sailingWash(Math.hypot(ship.vx??0,ship.vy??0));
   loop(ship.id+':slow-wake','ambient.slow-wake',wash.slow,ship,ship.id);
   loop(ship.id+':wake','ambient.wake',wash.fast,ship,ship.id);
   const measured=state.ships.find(s=>s.id===ship.id)??ship;
   for(const weapon of [...measured.cannons??[],...measured.mortars??[],...measured.harpoons??[]])mechanism('traverse:'+ship.id+':'+weapon.id,'weapon.rotate',weapon.yaw??0,weapon.pitch??0,deckPoint(ship,weapon));
   for(const sail of measured.sails??[])mechanism('trim:'+ship.id+':'+sail.id,'rigging.trim',sail.trim??0,0,deckPoint(ship,sail));
  }
  for(const actor of crew??[]){const body=actor.krakenMotion??actor.water;if(!body)continue;const point=submergedPirate(actor,seaHeight(body));if(point)loop(actor.id+':bubbles','crew.bubbles',.7,point,actor.id);}
  for(const rope of ropeAudioSources(state)){
   const {line,id,ship,target,point,ratio,force}=rope;
   if(line.material?.includes('chain'))loop('strain:'+id,'cable.chain',ratio,point,ship.id);
   else pulse('rope:'+id,'cable.rope',ratio>=.65,.4+.5*ratio,point,id,2.5);
   if(!loads.has(ship.id))loads.set(ship.id,[]);loads.get(ship.id).push(force);
   if(state.ships.some(s=>s.id===target.id)){if(!loads.has(target.id))loads.set(target.id,[]);loads.get(target.id).push({x:-force.x,y:-force.y});}
  }
  for(const ship of ships??[]){const level=shipStrain(ship,loads.get(ship.id)??[]);pulse('hull:'+ship.id,'hull.strain',ship.phase==='sailing'&&level>0,level,ship,ship.id,3);}
  this.pulses=new Map([...next].slice(-256));this.mechanisms=new Map([...mechanisms].slice(-256));return {loops,events};
 }
}
