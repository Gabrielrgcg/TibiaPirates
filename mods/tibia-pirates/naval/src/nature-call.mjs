import {speciesById} from './marine-species.mjs';
import {equippedCard} from './hero-loadout.mjs';
import {depthProfile} from './marine-depth.mjs';
import {seabedLevel} from './ship-hardware.mjs';
import {applySwimmingForces} from './marine-swimming.mjs';
import {LeviathanController,LEVIATHAN,followHeadPath} from '../../fishing/src/leviathan.mjs';
import {KrakenEncounters} from '../../fishing/src/kraken-encounter.mjs';
import {KrakenPlayerThrows,planKrakenThrow,refreshKrakenThrow} from '../../fishing/src/kraken-player.mjs';

export const NATURE_CALL = Object.freeze({cooldown:360, duration:15, rise:2, dive:2});
export const NATURE_CALL_FORMS=Object.freeze(['sea-megalodon','sea-moby-dick','sea-kraken','sea-leviathan'].map(id=>Object.freeze({id,species:Object.freeze([id])})));

const ownerKey = actor => actor.bot ? 'bot:'+actor.id : 'player:'+actor.playerId;
const canFight = world => world.phase==='live' && (!world.campaignPhase || world.campaignPhase==='combat');
const smooth = t => {t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);};
const deepZ = (world,c) => {
  const top=depthProfile(speciesById(c.speciesId)).top;
  return Math.min(-top-.25,seabedLevel(c,world.map.seed)+top*.65+.15);
};

/** Card-selected summons; species, damage and lifetime stay on the server. */
export function castNatureCall(world,actor) { return world.natureCall.cast(actor); }

export class NatureCall {
  constructor(world,{random=Math.random}={}) {
    this.world=world;this.cooldowns=new Map();this.pending=new Set();
    this.random=random;
    this.leviathans=new LeviathanController();
    this.krakens=world.krakens=new KrakenEncounters({linked:true});
    this.krakenPlayers=world.krakenPlayers=new KrakenPlayerThrows(world,{canDamageShip:(actor,ship)=>actor.team===ship.team});
  }
  readyAt(actor) { return this.cooldowns.get(ownerKey(actor))??0; }
  receive(actor) { if(actor?.input.natureCall && equippedCard(actor)?.effect==='summon'&&canFight(this.world))this.pending.add(actor); }
  target(actor) {
    const own=this.world.ships.find(s => s.team===actor.team);
    return this.world.ships.filter(s => s.team!==actor.team && s.phase==='sailing')
      .sort((a,b) => Math.hypot(a.x-own.x,a.y-own.y)-Math.hypot(b.x-own.x,b.y-own.y)||a.id.localeCompare(b.id))[0];
  }
  cast(actor,speciesId=equippedCard(actor)?.speciesId) {
    const w=this.world,own=w.ships.find(s => s.team===actor?.team);
    if (!actor || equippedCard(actor)?.effect!=='summon'||equippedCard(actor)?.speciesId!==speciesId||!w.crew.includes(actor) || !canFight(w) || actor.dead || actor.knockdown || actor.water || actor.krakenMotion || actor.krakenGrab
        || own?.phase!=='sailing' || own.refit?.owner===actor.id || w.time<this.readyAt(actor)
        || w.creatures.some(c => c.summon?.ownerId===actor.id)) return false;
    const target=this.target(actor);if(!target)return false;
    const form={id:speciesId,species:[speciesId]},key=ownerKey(actor);
    this.cooldowns.set(key,w.time+NATURE_CALL.cooldown);
    for (const [index,id] of form.species.entries()) {
      const s=speciesById(id),radius=s.attack.range*.85;
      // Find the deepest of 16 nearby seabed samples; surface travel still uses swimming physics.
      const points=Array.from({length:16},(_,i) => {
        const a=(i/16+index/3)*Math.PI*2;
        return {x:Math.max(10,Math.min(w.map.width-10,target.x+Math.cos(a)*radius)),
          y:Math.max(10,Math.min(w.map.height-10,target.y+Math.sin(a)*radius))};
      });
      points.sort((a,b) => seabedLevel(a,w.map.seed)-seabedLevel(b,w.map.seed));
      const p=points[0],c={...s,speciesId:id,id:'nature-'+ ++w.serial,...p,
        vx:0,vy:0,vz:0,heading:Math.atan2(target.y-p.y,target.x-p.x),turnRate:0,
        inertia:s.mass*s.length*s.length/12,centerOfMass:{x:0,y:0},swimSeed:this.random(),swimPhase:0,
        hp:s.maxHp,stamina:s.maxStamina,state:'summoned',predator:false,attackAt:null,nextAttack:w.time+NATURE_CALL.rise,targetId:target.id,
        summon:{ownerId:actor.id,ownerKey:key,team:actor.team,targetId:target.id,form:form.id,phase:'rising',phaseAt:w.time,
          activeAt:w.time+NATURE_CALL.rise,expiresAt:w.time+NATURE_CALL.rise+NATURE_CALL.duration}};
      c.z=deepZ(w,c);c.summon.fromZ=c.z;w.creatures.push(c);
      this.krakens.add(c);this.leviathans.add(c,w.time);
      if(c.serpentine)this.leviathans.get(c.id).nextLeapAt=c.summon.activeAt+1;
    }
    w.emit('nature-call',{actorId:actor.id,team:actor.team,form:form.id,targetId:target.id,readyAt:this.readyAt(actor)});
    return true;
  }
  retreat(c,at=this.world.time) {
    if(c.summon.phase==='diving')return;
    Object.assign(c.summon,{phase:'diving',phaseAt:at,fromZ:c.z});
    c.attackAt=null;c.attackPoint=null;c.targetId=null;
    const encounter=this.krakens.get(c.id);if(encounter)this.krakens.end(encounter,at);
    if(c.serpentine)this.leviathans.cancel(c);
  }
  clear() {
    this.pending.clear();
    this.krakenPlayers.close();this.krakens.clear();this.leviathans.clear();
    this.world.creatures=this.world.marine.creatures=this.world.creatures.filter(c => !c.summon);
  }
  step(dt=1/30) {
    const w=this.world;
    if(!canFight(w)){this.clear();return;}
    for(const [key,time] of this.cooldowns)if(time<=w.time)this.cooldowns.delete(key);
    for(const actor of this.pending)if(!actor.bot)this.cast(actor);
    this.pending.clear();
    if(w.bots)for(const [index,actor] of w.crew.entries()) {
      if(!actor.bot || equippedCard(actor)?.effect!=='summon'||w.time<8+index*3 || w.time<this.readyAt(actor))continue;
      if(w.botMayCallNature&&!w.botMayCallNature(actor))continue;
      const own=w.ships.find(s => s.team===actor.team),target=this.target(actor);
      if(target && Math.hypot(target.x-own.x,target.y-own.y)<=60)this.cast(actor);
    }
    for(const c of w.creatures) {
      const call=c.summon;if(!call)continue;
      if(w.time>=call.expiresAt)this.retreat(c,call.expiresAt);
      const actor=w.crew.find(a => a.id===call.ownerId),target=w.ships.find(s => s.id===call.targetId);
      if(!actor || ownerKey(actor)!==call.ownerKey || actor.team!==call.team || actor.dead || actor.knockdown || actor.water || actor.krakenMotion || actor.krakenGrab
          || w.ships.find(s => s.team===call.team)?.phase!=='sailing' || target?.phase!=='sailing')this.retreat(c);
      const emerged=call.phase==='rising' && w.time>=call.activeAt;
      if(emerged){call.phase='active';call.phaseAt=call.activeAt;}
      const previous=c.z;
      const surface=(w.environment.sample(c).height??0)+depthProfile(speciesById(c.speciesId)).surface;
      if(!c.serpentine || call.phase!=='active' || emerged){
        c.z=call.phase==='diving' ? call.fromZ+(deepZ(w,c)-call.fromZ)*smooth((w.time-call.phaseAt)/NATURE_CALL.dive)
          : call.phase==='rising' ? call.fromZ+(surface-call.fromZ)*smooth((w.time-call.phaseAt)/NATURE_CALL.rise) : surface;
        c.vz=(c.z-previous)/dt;
      }
    }
    w.creatures=w.marine.creatures=w.creatures.filter(c => !c.summon || c.hp>0 && !(c.summon.phase==='diving' && w.time>=c.summon.phaseAt+NATURE_CALL.dive));
    const living=new Set(w.creatures.map(c=>c.id));
    for(const [id,e]of this.krakens)if(!living.has(id)){this.krakens.end(e,w.time);this.krakens.delete(id);}
    this.leviathans.cleanup(w.creatures);
  }
  advanceMythics(dt){
    const w=this.world;
    if(!canFight(w)){this.clear();return;}
    for(const c of w.creatures)if(c.serpentine){
      if(c.summon.phase!=='active'){followHeadPath(c,this.leviathans.get(c.id).trail);continue;}
      const ships=w.ships.filter(s=>s.team!==c.summon.team),teams=new Set(ships.map(s=>s.team));
      this.leviathans.step(c,{time:w.time,dt,ships,crew:w.crew.filter(a=>teams.has(a.team)),map:w.map,
        seaLevel:p=>w.environment.sample(p).height??0,
        damageShip:(ship,amount)=>w.damage(ship,amount/LEVIATHAN.hullDamage*speciesById(c.speciesId).attack.damage,c.summon.team,c),
        damageActor:()=>{},knockbackActor:(a,impulse,lift)=>w.knockbackActor(a,impulse,lift),emit:(type,data)=>w.emit(type,data)});
    }
    this.krakens.advance({time:w.time,dt,phase:w.phase,ships:w.ships,creatures:w.creatures,map:w.map,crew:w.crew,
      canTarget:(c,ship)=>c.summon?.phase==='active'&&ship.team!==c.summon.team,
      damage:(ship,amount)=>w.damage(ship,amount),emit:(type,data)=>w.emit(type,data),
      carryPlayer:(a,arm)=>this.krakenPlayers.carry(a,arm),prepareThrow:(e,arm,mode)=>planKrakenThrow(w,e,arm,mode),
      refreshThrow:(e,arm,plan)=>refreshKrakenThrow(w,e,arm,plan),throwPlayer:(a,arm,plan)=>this.krakenPlayers.launch(a,arm,plan)});
    this.krakenPlayers.step(dt);
  }
  forces(c,dt,load) {
    const w=this.world,call=c.summon,s=speciesById(c.speciesId),target=w.ships.find(ship => ship.id===call.targetId);
    if(target?.phase!=='sailing')this.retreat(c);
    if(call.phase==='rising'){c.swimPhase+=dt*s.tailBeatHz*.25;return;}
    if(c.serpentine&&c.breach)return;
    const active=call.phase==='active' && canFight(w);
    if(!c.serpentine && active && w.time>=c.nextAttack && c.attackAt===null && Math.hypot(target.x-c.x,target.y-c.y)<s.attack.range) {
      c.attackAt=w.time+s.attack.telegraph;c.targetId=target.id;c.attackPoint={x:target.x,y:target.y};
      w.emit('predator-warning',{creatureId:c.id,shipId:target.id,team:call.team});
    }
    if(!c.serpentine && active && c.attackAt!==null && w.time>=c.attackAt) {
      if(target.team!==call.team && Math.hypot(target.x-c.x,target.y-c.y)<s.attack.range) {
        w.damage(target,s.attack.damage,call.team,{x:c.x,y:c.y});w.effect('splash',c.x,c.y,call.team,1.6);
      }
      c.attackAt=null;c.attackPoint=null;c.nextAttack=w.time+s.attack.cooldown;
    }
    const heading=call.phase==='diving' || !target ? c.heading : Math.atan2(target.y-c.y,target.x-c.x);
    applySwimmingForces(c,s,heading,w.environment.sample(c).current,1,true,true,load,dt);
  }
}
