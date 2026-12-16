import {calmFishingOcean} from './fishing-world.mjs';
import {FishingCoast,coastalSpawns} from './coastal-map.mjs';
import {FishingForcePrototype} from './force-prototype.mjs';
import {aimWeapon} from '../../naval/src/weapon-ballistics.mjs';
import {stepArtillery} from '../../naval/src/mounted-artillery.mjs';
import {initializeComponents} from '../../naval/src/component-damage.mjs';
import { FishingExpedition } from './simulation.mjs';
import {krakenBodyExposed} from './kraken-encounter.mjs';
import { NavalWorld, localToWorld, clamp, angleDelta, shipObjects, createCaravelBlueprint, applyShipLayout } from '../../naval/src/naval-core.mjs';
import { publicShipLayout } from '../../naval/src/public-ships.mjs';
import { setSailDeployment, summarizeSails } from '../../naval/src/sail-rigging.mjs';
import { stepCable } from './cables.mjs';
import { SPECIES, catchValue } from './catalog.mjs';
import { OCEAN_EFFECTS } from '../../naval/src/ocean-effects.mjs';

/** One simulation clock and force solver for all crews, creatures and cable endpoints. */
export class FishingCompetition extends FishingExpedition {
  constructor({ id='competition', seed=860, crewSize=5, teams=['azure','coral'], appearances={}, oceanEffects=OCEAN_EFFECTS,linkedKraken=true,forcePrototype=false,coastalMap=null }={}) {
    super({ id, seed, bots:false, oceanEffects,linkedKraken,forcePrototype:false,coastalMap });
    if (teams.length<2 || teams.length>5) throw Error('Fishing competitions need two to five teams.');
    const shipLoadouts=Object.fromEntries(teams.map(team=>[team,{layout:publicShipLayout('fishing',crewSize,appearances[team])}]));
    const creatureSerial=this.serial;
    Object.assign(this,new NavalWorld({seed,crewSize,teams,bots:false,duration:600,shipLoadouts,oceanEffects:calmFishingOcean(oceanEffects)}));
    this.serial=Math.max(this.serial,creatureSerial);
    this.heroRuntime.world=this;
    this.allShips=this.ships;this.phase='harbor';this.cargoByTeam=Object.fromEntries(teams.map(t=>[t,[]]));this.withdrawn=new Set();
    this.id=id;this.participants=[];this.result=null;this.cables=[];
    for (const [n,s] of this.ships.entries()) {
      initializeComponents(s,createCaravelBlueprint(s));
      const angle=n*Math.PI*2/teams.length;
      s.x=420+Math.cos(angle)*115;s.y=256+Math.sin(angle)*115;s.heading=angle+Math.PI;s.name=`Fishing crew ${n+1}`;
    }
    if(coastalMap){this.coast=new FishingCoast(this,coastalMap,{spawnShips:false});const spawns=coastalSpawns(this.coast.profile,this.allShips.length);this.allShips.forEach((s,i)=>Object.assign(s,spawns[i]));}
    const ordinary=SPECIES.filter(s=>!s.mythic),extra=Math.floor(ordinary.length*(teams.length-1)/2);
    for(let n=0;n<extra;n++)this.spawnCreature(ordinary[(n*2+(seed>>>0)%ordinary.length)%ordinary.length]);
    this.forcePrototype=forcePrototype===true;this.competition=true;this.seed=seed;this.allCreatures=this.creatures;for(const ship of this.allShips)this.sternNets.initialize(ship);if(this.forcePrototype)this.prototype=new FishingForcePrototype(this);
  }
  withShip(ship,action,{cables=false}={}) {
    const ships=this.ships,crew=this.crew,cargo=this.cargo,lines=this.cables;
    this.ships=[ship];this.crew=crew.filter(a=>a.team===ship.team);this.cargo=this.cargoByTeam[ship.team];
    if(cables)this.cables=lines.filter(t=>t.shipId===ship.id);
    try{return action();}finally{
      this.cargoByTeam[ship.team]=this.cargo;
      if(cables)this.cables=[...lines.filter(t=>t.shipId!==ship.id),...this.cables];
      this.ships=ships;this.crew=crew;this.cargo=cargo;
    }
  }
  join(id,options={}) { return NavalWorld.prototype.join.call(this,id,options); }
  start(){if(this.phase!=='harbor')return;this.prototype?.freeze();this.sternNets.freeze();this.phase='live';this.time=0;this.participants=this.crew.filter(a=>a.playerId).map(a=>a.playerId);}
  leave(id){const a=this.crew.find(a=>a.playerId===id);if(a){this.releaseActor(a);a.disconnected=true;a.input={};}}
  reconnect(id){const a=this.crew.find(a=>a.playerId===id);if(a){a.disconnected=false;a.bot=false;}return a;}
  hookCreature(c,weaponId,point={x:c.x,y:c.y},team=this.ships[0].team){
    if(c.claimedBy&&c.claimedBy!==team)return false;
    const ship=this.allShips.find(s=>s.team===team);
    if(!ship||ship.phase!=='sailing'||this.cables.some(t=>t.shipId===ship.id&&t.weaponId===weaponId&&!t.tow))return false;
    const result=this.withShip(ship,()=>super.hookCreature(c,weaponId,point),{cables:true});
    if(result)c.claimedBy=team;return result;
  }
  fireHarpoon(ship,weapon,actor){
    if(this.cables.some(t=>t.shipId===ship.id&&t.weaponId===weapon.id&&!t.tow))return false;
    return this.withShip(ship,()=>super.fireHarpoon(ship,weapon,actor),{cables:true});
  }
  releaseReservations(){for(const c of this.creatures)if(c.claimedBy&&!this.cables.some(t=>t.targetId===c.id)&&!this.allShips.some(s=>s.sternNet?.targetId===c.id)&&!['cargo','secured','lost'].includes(c.state)){c.claimedBy=null;c.state='escaping';}}
  stepTethers(dt,loads){
    this.sternNets.forces(dt,loads);
    this.krakens.applyHolds(this.allShips,loads,this.time);
    this.cables=this.cables.filter(t=>{
      const ship=this.allShips.find(s=>s.id===t.shipId),target=this.creatures.find(c=>c.id===t.targetId);
      if(!ship||ship.phase!=='sailing'||!target||target.hp<=0||!loads.has(target.id))return false;
      const actor=this.prototype?this.prototype.operator(ship,t.weaponId):this.crew.find(a=>a.team===ship.team&&a.stationId===t.weaponId&&!a.dead),input=actor&&this.time-actor.inputTime<.65?actor.input:{};
      const alive=stepCable(t,ship,target,input,dt,loads,(ship.forceLoadout??this.loadout)?.winch==='strong-winch'?2000:1000);
      return alive;
    });for(const c of this.creatures)if(c.state==='secured'&&!this.cables.some(t=>t.targetId===c.id))this.escapeCapture(c);this.releaseReservations();
  }
  addAdditionalForces(dt,loads){
    const creatures=this.creatures;
    try{for(const c of creatures.filter(c=>!['cargo','lost','dead'].includes(c.state))){
      const ship=this.krakenTarget(c)??this.allShips.find(s=>s.id===c.attackShipId&&s.phase==='sailing')??this.allShips.find(s=>s.team===c.claimedBy&&s.phase==='sailing')??this.allShips.filter(s=>s.phase==='sailing').sort((a,b)=>Math.hypot(a.x-c.x,a.y-c.y)-Math.hypot(b.x-c.x,b.y-c.y))[0];
      if(!ship)continue;this.creatures=[c];
      this.withShip(ship,()=>super.addAdditionalForces(dt,loads));
      c.attackShipId=c.attackAt!==null?ship.id:null;
    }}finally{this.creatures=creatures;}
  }
  secureStep(dt){for(const ship of this.allShips)if(ship.phase==='sailing')this.withShip(ship,()=>super.secureStep(dt),{cables:true});}
  damageShip(amount,ship=this.ships[0]){
    if(this.phase!=='live'||ship.phase!=='sailing')return;
    ship.hp=Math.max(0,ship.hp-amount);ship.lastDamage=this.time;
    if(!ship.hp){
      this.sternNets.close(ship);ship.phase='sinking';ship.sinking=0;this.cargoByTeam[ship.team]=[];if(this.ships.length===1)this.cargo=[];
      for(const a of this.crew.filter(a=>a.team===ship.team&&!a.krakenMotion))this.overboard(a,ship,'ship-sunk');
      for(const c of this.allCreatures)if(c.claimedBy===ship.team){c.claimedBy=null;c.state=['cargo','secured'].includes(c.state)?'lost':'escaping';}
      this.cables=this.cables.filter(t=>t.shipId!==ship.id);
      if(this.allShips.every(s=>s.phase==='sinking'||this.forcePrototype&&s.phase==='returned'))this.finish('all-sunk');
    }
  }
  withdraw(team){this.withdrawn.add(team);const ship=this.allShips.find(s=>s.team===team);if(ship)this.damageShip(ship.maxHp,ship);}
  catches(team){if(this.forcePrototype&&this.prototype.banked(team).length)return this.prototype.banked(team);const ship=this.allShips.find(s=>s.team===team);if(this.forcePrototype||ship.phase!=='sailing'||this.withdrawn.has(team))return [];
    return [...this.cargoByTeam[team],...this.creatures.filter(c=>c.state==='secured'&&c.claimedBy===team&&this.cables.some(t=>t.tow&&t.targetId===c.id)).map(c=>({creatureId:c.id,speciesId:c.speciesId,name:c.name,value:catchValue(c)}))];
  }
  standings(){
    const rows=this.allShips.map(ship=>({team:ship.team,name:ship.name,value:this.catches(ship.team).reduce((n,c)=>n+c.value,0),catches:this.catches(ship.team).length,status:ship.phase==='returned'?'returned':this.withdrawn.has(ship.team)?'withdrawn':ship.phase==='sailing'?'fishing':'sunk'})).sort((a,b)=>b.value-a.value||this.teams.indexOf(a.team)-this.teams.indexOf(b.team));
    let previous,place=0;return rows.map((r,n)=>{if(r.value!==previous)place=n+1;previous=r.value;return {...r,placement:place};});
  }
  finish(reason='timeout'){
    if(this.result)return this.result;
    if(reason==='all-sunk'&&this.phase==='live'){this.beginSinkingAftermath();return null;}
    if(reason!=='cancelled'&&this.phase==='aftermath'&&this.sinkingAftermath.elapsed<10-1e-7)return null;
    this.krakens.close(this.time);this.leviathans.close(this.creatures);this.krakenPlayers.close();for(const ship of this.allShips)this.sternNets.close(ship);
    this.result={id:this.id,reason,duration:this.time,standings:this.standings(),participants:[...this.participants],teams:this.allShips.map(s=>({team:s.team,participants:this.crew.filter(a=>a.playerId&&a.team===s.team).map(a=>a.playerId),catches:this.catches(s.team)}))};this.phase='finished';
    for(const a of this.crew)this.releaseActor(a);this.projectiles=[];return this.result;
  }
  releaseCatch(id,team){const ship=this.allShips.find(s=>s.team===team);const c=this.creatures.find(c=>c.id===id);if(!ship||c?.claimedBy!==team)throw Error('That catch belongs to another crew.');this.withShip(ship,()=>super.releaseCatch(id),{cables:true});c.claimedBy=null;}
  step(dt){
    if(!Number.isFinite(dt)||dt<=0)return;dt=Math.min(dt,.1);
    if(this.phase==='aftermath'){if(this.stepSinkingAftermath(dt))this.finish('all-sunk');return;}
    for(const s of this.allShips)if(s.phase==='sinking')s.sinking=Math.min(9,s.sinking+dt);
    if(this.phase!=='live'){this.stepEncounters(dt);this.stepBodies(dt,false);return;}
    dt=Math.min(dt,600-this.time);this.time+=dt;this.environment.advance(dt);this.stepBodies(dt);
    for(const f of this.effects)f.age+=dt;this.effects=this.effects.filter(f=>f.age<f.life);
    const physics=new Map();
    for(const ship of this.allShips){if(ship.phase!=='sailing')continue;
      const crew=this.crew.filter(a=>a.team===ship.team),controls=new Map(crew.map(a=>[a.id,this.crewStep(a,ship,dt)]));let turn=0,brake=false;
      const helm=crew.find(a=>a.stationId==='helm'&&!a.dead);if(helm){const input=controls.get(helm.id);ship.throttle=clamp(ship.throttle+input.forward*dt*.6,-.25,1);turn=input.turn;}
      for(const sail of ship.sails){const a=crew.find(a=>a.stationId===sail.id&&!a.dead);if(a){const input=controls.get(a.id);if(input.autoTrim){const wind=this.environment.sample(ship).wind;sail.trim=clamp(angleDelta(Math.atan2(wind.y,wind.x)-ship.heading-Math.PI/2),-1.4,1.4);}else{setSailDeployment(sail,sail.deployment+input.sails*dt*.45);sail.trim=clamp(sail.trim+input.trim*dt*.8,-1.4,1.4);}}}summarizeSails(ship);
      for(const w of ship.harpoons){w.reloading=false;const a=crew.find(a=>a.stationId===w.id&&!a.dead);if(!a)continue;const input=controls.get(a.id),base=w.rotation??0;
        aimWeapon(this,ship,w,'harpoon',input,1.4,42);a.facing=ship.heading+base+w.yaw;this.reloadWeapon(ship,w,a,dt,input.reload);if(input.fire&&!input.reload)this.fireHarpoon(ship,w,a);
      }
      stepArtillery(this,ship,crew,controls,dt);
      ship.supplies=Math.min(100,ship.supplies+dt*1.2);
      ship.rudderAngle=turn*.55;physics.set(ship.id,{turn,brake});
    }
    this.prototype?.control(dt);this.sternNets.control(dt);this.integrateFleet(dt,physics);this.stepLeviathans(dt);if(this.phase!=='live')return;
    this.stepFishingProjectiles(dt);
    this.sternNets.land();this.secureStep(dt);this.stepEncounters(dt);if(this.time>=600-1e-8)this.finish();
  }
  snapshot(options){const base=NavalWorld.prototype.snapshot.call(this,options);return {...base,ships:this.sternNets.snapshot(base.ships,options),crew:this.krakenCrew(base.crew),mode:'fishing',competition:true,forcePrototype:this.forcePrototype,id:this.id,remaining:Math.max(0,600-this.time),creatures:structuredClone(this.creatures.filter(krakenBodyExposed)),encounters:this.krakens.snapshot(),cables:structuredClone(this.cables),cargo:[],cargoByTeam:structuredClone(this.cargoByTeam),orders:{},standings:this.standings(),result:this.result?structuredClone(this.result):null,tethers:[]};}
}
