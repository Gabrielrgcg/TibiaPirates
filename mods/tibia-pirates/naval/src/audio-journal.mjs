import {CUES,EVENT_CUES,CREATURE_AUDIO} from './audio-catalog.mjs';
import {speciesById,krakenBodyExposed} from './marine-species.mjs';
import {depthProfile} from './marine-depth.mjs';
import {CollisionAudio} from './audio-feedback.mjs';
import {isMetalBreak} from './audio-materials.mjs';

export function deckPoint(ship,local={x:0,y:0,z:1}){
 const h=ship.heading??0;
 return {x:ship.x+local.x*Math.cos(h)-local.y*Math.sin(h),y:ship.y+local.x*Math.sin(h)+local.y*Math.cos(h),z:local.z??1};
}
export function actorPoint(actor,ship){
 const body=actor.krakenMotion??actor.flight??actor.water??actor.worldPosition;
 return body&&Number.isFinite(body.x)?{x:body.x,y:body.y,z:body.z??0}:ship?deckPoint(ship,{...actor.local,z:(actor.z??1)+(ship.heave??0)}):null;
}
export class AudioJournal{
 constructor(){this.epoch=globalThis.crypto.randomUUID();this.sequence=0;this.events=[];this.prior=new Map();this.lastTime=-1;this.collisions=new CollisionAudio();}
 add(world,cue,position=null,details={}){
  if(!CUES[cue])return;
  this.events.push({id:++this.sequence,time:world.time,cue,...(position?{position:{x:position.x,y:position.y,z:position.z??0}}:{}),...details});
  this.trim(world.time);
 }
 trim(time){
  this.events=this.events.filter(e=>time-e.time<=2&&time>=e.time);
  if(this.events.length>96){const keep=new Set([...this.events].sort((a,b)=>CUES[b.cue].priority-CUES[a.cue].priority||b.id-a.id).slice(0,96));this.events=this.events.filter(e=>keep.has(e));}
 }
 event(world,type,payload={}){
  let cue=EVENT_CUES[type];if(!cue)return;
  if(type==='creature-surge-warning'&&payload.dive)cue='warning.tension-critical';
  if(type==='handheld-attack'&&payload.weapon==='melee')cue='impact.flesh';
  const collision=['collision','terrain-collision'].includes(type);
  const impact=collision?this.collisions.accept(payload,world.time):null;
  if(collision&&!impact)return;
  const actor=world.crew.find(a=>a.id===(payload.actorId??payload.actor??payload.target?.actorId));
  const creature=world.creatures?.find(c=>c.id===(payload.creatureId??payload.targetId));
  const ship=world.ships.find(s=>s.id===(payload.shipId??payload.shipA??payload.ship??payload.target?.shipId)||s.team===(payload.team??actor?.team))??world.ships.find(s=>[...(s.cannons??[]),...(s.harpoons??[]),...(s.mortars??[])].some(w=>w.id===payload.weaponId));
  const weapon=[...(ship?.cannons??[]),...(ship?.mortars??[]),...(ship?.harpoons??[])].find(w=>w.id===(payload.weaponId??payload.cannonId));
  const arm=payload.armId?world.krakens?.arm(payload.armId):null;
  const position=Number.isFinite(payload.x)?payload:arm?.tip??arm??creature??(weapon?deckPoint(ship,weapon):actor?actorPoint(actor,ship):ship??null);
  if(type==='anchor')cue=({raise:'anchor.raise',cut:'anchor.cut',replace:'anchor.replace',lower:'anchor.lower'})[payload.action]??cue;
  if((type==='cable-broken'||type==='harpoon-line-broken')&&payload.cut)cue='harpoon.cut';
  if(type==='component-break'&&isMetalBreak(payload))this.add(world,'impact.metal-break',position);
  this.add(world,cue,CUES[cue].radius?position:null,{...(actor?{actorId:actor.id}:{}),...(ship?{team:ship.team}:{}),...(["component-break","deck-breach"].includes(type)&&ship?{sourceId:ship.id}:{}),...(creature?{sourceId:creature.id}:{}),...(weapon?{sourceId:ship.id+':'+weapon.id}:{}),...(payload.encounterId?{encounterId:payload.encounterId}:{}),...(payload.armId?{armId:payload.armId}:{}),...(type==='victory'?{winner:payload.winner}:{}),...(payload.reason?{reason:payload.reason}:{}),...impact});
 }
 observe(world){
  if(this.lastTime===world.time)return;
  if(world.time<this.lastTime){this.epoch=globalThis.crypto.randomUUID();this.events=[];this.prior.clear();}
  const previousTime=this.lastTime;this.lastTime=world.time;
  const next=new Map(),remember=(key,value)=>{const previous=this.prior.get(key);next.set(key,value);return previous;};
  for(const actor of world.crew){
   const ship=world.ships.find(s=>s.team===actor.team),point=actorPoint(actor,ship),key='actor:'+actor.id;
   const stepPoint=actor.terrainSupport?point:actor.supportLocal??actor.local,support=actor.flight||actor.water?'air':actor.terrainSupport?'land':actor.supportShipId??ship?.id;
   const old=remember(key,{support,stepPoint:stepPoint&&{x:stepPoint.x,y:stepPoint.y,z:stepPoint.z??0},stride:0,station:actor.stationId,point,dead:actor.dead,water:!!actor.water,down:!!actor.knockdown,grab:!!actor.krakenGrab,
    hammer:actor.hammer?.startedAt??null});
   if(!old||!point)continue;
   const emit=cue=>this.add(world,cue,point,{actorId:actor.id,team:actor.team,sourceId:actor.id});
   if(actor.stationId!==old.station){if(old.station)emit('station.leave');if(actor.stationId)emit('station.enter');}
   const travelled=stepPoint&&old.stepPoint?Math.hypot(stepPoint.x-old.stepPoint.x,stepPoint.y-old.stepPoint.y):0,stride=actor.input?.run?1.344:1.272,grounded=!actor.flight&&!actor.water&&!actor.dead;
   if(grounded&&actor.moving&&old.support===support&&travelled<=Math.max(2.5,(world.time-previousTime)*8)&&Math.abs((stepPoint?.z??0)-(old.stepPoint?.z??0))<.5){const total=(old.stride??0)+travelled;next.get(key).stride=total%stride;if(total>=stride)emit(actor.input?.run?'crew.run':'crew.step');}
   if(actor.hammer&&old.hammer!==next.get(key).hammer)emit('repair.hammer');
   if(!old.water&&actor.water&&!actor.water.swimming)emit('crew.overboard');
   if(old.down&&!actor.knockdown&&!actor.dead)emit('crew.recover');
   if(old.grab&&!actor.krakenGrab)emit('kraken.release');
  }
  for(const ship of world.ships){
   const p=remember('ship:'+ship.id,{supplies:ship.supplies,hp:ship.hp,rudder:ship.rudderAngle,throttle:ship.throttle});
   if(p&&Math.abs((ship.rudderAngle??0)-(p.rudder??0))>.03)this.add(world,'helm.turn',ship,{sourceId:ship.id});
   if(p&&ship.supplies<p.supplies)this.add(world,'repair.supply',ship,{sourceId:ship.id});
   for(const weapon of [...ship.cannons??[],...ship.harpoons??[],...ship.mortars??[]]){
    const old=remember(ship.id+':'+weapon.id,{reloading:weapon.reloading,progress:weapon.reloadProgress});
    if(old){const position=deckPoint(ship,weapon),details={sourceId:ship.id+':'+weapon.id};
     if(weapon.reloading&&!old.reloading)this.add(world,'weapon.load',position,details);
     if(weapon.reloading&&old.progress<.5&&weapon.reloadProgress>=.5)this.add(world,'weapon.ram',position,details);
    }
   }
   for(const sail of ship.sails??[]){
    const old=remember(ship.id+':sail:'+sail.id,{deployment:sail.deployment,trim:sail.trim});
    if(old&&Math.abs(sail.deployment-old.deployment)>.01)this.add(world,sail.deployment<old.deployment?'rigging.fold':'rigging.deploy',ship,{sourceId:ship.id});
    if(old&&Math.abs(sail.trim-old.trim)>.015)this.add(world,'rigging.trim',ship,{sourceId:ship.id});
   }
   for(const oar of ship.oars??[]){const phase=Math.floor((oar.phase??0)/(2*Math.PI)),old=remember(ship.id+':oar:'+oar.id,phase);if(old!==undefined&&phase!==old&&oar.active)this.add(world,'oar.stroke',ship,{sourceId:ship.id+':'+oar.id});}
  }
  for(const creature of world.creatures??[]){
   const profile=CREATURE_AUDIO[creature.speciesId];if(!profile||!krakenBodyExposed(creature)||['cargo','lost','dead','secured'].includes(creature.state))continue;
   const interval=profile.call?(CUES[profile.call].interval??14):9,phase=Math.floor((world.time+(creature.swimSeed??0)*interval)/interval);
   const species=speciesById(creature.speciesId),top=species?depthProfile(species).top:0;
   const old=remember('creature:'+creature.id,{surface:(creature.z??-2)+top>0,state:creature.state,phase,breach:creature.breach?.phase,speed:Math.hypot(creature.vx??0,creature.vy??0)});
   if(!old)continue;
   const emit=cue=>this.add(world,cue,creature,{sourceId:creature.id});
   if(old.phase!==phase)emit(profile.call??profile.swim);
   if(old.surface!==next.get('creature:'+creature.id).surface){emit(next.get('creature:'+creature.id).surface?profile.surface:profile.dive);if(profile.call&&creature.vz>2)emit(profile.breach);}
   if(creature.state==='hooked'&&Math.hypot(creature.vx??0,creature.vy??0)>old.speed+1)emit('creature.struggle');
   if(creature.state!==old.state&&creature.state==='exhausted')emit('creature.exhaust');
   if(creature.breach?.phase!==old.breach&&creature.breach?.phase)emit(({warning:'leviathan.coil',leaping:'leviathan.breach',recovering:'leviathan.dive'})[creature.breach.phase]??profile.attack);
  }
  for(const anchor of world.anchors?.states??[]){const old=remember('anchor:'+anchor.shipId+':'+anchor.partId,anchor.phase);if(old&&old!==anchor.phase){const ship=world.ships.find(s=>s.id===anchor.shipId);if(anchor.phase==='holding')this.add(world,'anchor.contact',anchor.position??ship);if(anchor.phase==='broken')this.add(world,'cable.break',ship);}}
  if(previousTime>=0&&world.phase==='live'&&world.time>0&&Math.floor(world.time/17)>Math.floor(previousTime/17)&&world.environment?.effectsAt().seaState==='storm')this.add(world,'weather.thunder',{x:world.ships[0].x+160,y:world.ships[0].y+120,z:60});
  this.prior=next;
 }
 snapshot(world){this.observe(world);this.trim(world.time);return {epoch:this.epoch,sequence:this.sequence,events:this.events.map(e=>({...e,...(e.position?{position:{...e.position}}:{})}))};}
}
