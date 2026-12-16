import {localToWorld,shipObjects,clamp} from '../../naval/src/naval-core.mjs';
import {shipClass} from '../../naval/src/ship-classes.mjs';
import {deckElevation} from '../../naval/src/deck-geometry.mjs';
import {canReachObject} from '../../naval/src/interaction.mjs';
import {cableAttachment} from './cables.mjs';
import {isExhausted} from './capture-rules.mjs';
import {depthProfile} from './creature-depth.mjs';
import {applySwimmingForces,swimmingCourse} from './swimming.mjs';
import {speciesById,catchValue} from './catalog.mjs';

export const FORCE_RULES=Object.freeze({spools:6,shipLines:6,animalLines:4,transfer:2,homeRadius:20,dockSpeed:1.5,dockDwell:2,exhaustionRest:8,showcaseSeed:860,fatigueDrain:.65,recoveryForce:.35,recoverySpeed:.65,securedDrain:.15});
export const FIGHT_PROFILES=Object.freeze({
 'sea-whale-shark':Object.freeze({run:6,windup:1.5,surge:1.5,recovery:3,turn:0}),
 'sea-orca':Object.freeze({run:4,windup:1.5,surge:1.5,recovery:2.5,turn:Math.PI/3}),
 'sea-sperm-whale':Object.freeze({run:6,windup:2,surge:2,recovery:4,turn:0,dive:true}),
 default:Object.freeze({run:5,windup:1.5,surge:1.5,recovery:3,turn:0}),
});
const phases=['run','windup','surge','recovery'],EMPTY_LINES=Object.freeze([]),recoveryProfiles=new Map();
const recoveryProfile=s=>{let profile=recoveryProfiles.get(s.id);if(!profile){profile={...s,maxForce:s.maxForce*FORCE_RULES.recoveryForce,maxSpeed:s.maxSpeed*FORCE_RULES.recoverySpeed};recoveryProfiles.set(s.id,profile);}return profile;};
const spoolKind=material=>material.includes('chain')?'chain':'rope';
const ships=w=>w.allShips??w.ships;
const active=c=>c.hp>0&&!c.summon&&c.escapeAt===undefined&&!['cargo','lost','dead'].includes(c.state);

/** Bounded per-voyage mechanics; one cable per line, never simulated strand links. */
export class FishingForcePrototype{
 constructor(world){this.world=world;this.indexedCables=null;this.linesByTarget=new Map();this.shipsById=new Map(ships(world).map(s=>[s.id,s]));this.initialize();}
 initialize(){
  const w=this.world;
  for(const s of ships(w)){
   s.forcePrototype=true;s.rigStock={...(w.loadout?.rigStock??{rope:4,chain:2})};s.rigCapacity={...s.rigStock};
   const {length,beam}=shipClass(s),cleats=[];
   for(const side of ['port','starboard'])for(let i=0;i<3;i++){
    const x=(i-1)*length*.19,y=(side==='port'?-1:1)*Math.max(.8,beam/2-.65),z=deckElevation({x,y},s);
    cleats.push({id:`cleat-${side}-${i}`,kind:'fishing-cleat',label:`${side==='port'?'Port':'Starboard'} cleat ${i+1}`,side,x,y,z,radius:.18,solid:0,interactionRadius:.8,stand:{x,y:y+(side==='port'?.55:-.55)}});
   }
   s.netStations=[...s.netStations.filter(o=>o.kind==='stern-net'),...cleats];
  }
  if(w.seed===FORCE_RULES.showcaseSeed&&!w.competition){
   const ids=Object.keys(FIGHT_PROFILES).filter(id=>id!=='default');
   for(const id of ids)if(!w.creatures.some(c=>c.speciesId===id)){
    const replace=w.creatures.findIndex(c=>!c.mythic&&!ids.includes(c.speciesId));
    const c=w.spawnCreature(speciesById(id));if(replace>=0)w.creatures.splice(replace,1);c.forcePrototype=true;
   }
  }
  for(const c of w.creatures)c.forcePrototype=true;
 }
 freeze(){
  const w=this.world;
  for(const s of ships(w)){
   s.forceLoadout=structuredClone(w.loadout);s.rigStock={...(w.loadout?.rigStock??{rope:4,chain:2})};s.rigCapacity={...s.rigStock};
   s.extraction={x:w.coast?.port.x??s.x,y:w.coast?.port.y??s.y,...(w.coast?{name:w.coast.port.name,portId:w.coast.port.id}:{}),radius:20,left:false,ready:0,status:'sailing',leader:w.captainId??w.crew.find(a=>a.team===s.team&&a.playerId)?.playerId??null,banked:[],warning:0};
   s.extraction.leaderSeat=w.crew.find(a=>a.team===s.team&&a.playerId===s.extraction.leader)?.id??null;
  }
 }
 operator(ship,id){if(!id)return null;const w=this.world;return w.crew.find(a=>a.team===ship.team&&a.stationId===id&&!a.disconnected&&!a.flight&&!a.restrained&&!a.terrainSupport&&w.time-a.inputTime<.65&&canReachObject(a,shipObjects(ship).find(o=>o.id===id),ship));}
 warn(actor,message){if(actor&&actor.rigWarning!==message){actor.rigWarning=message;this.world.emit('rig-warning',{actorId:actor.id,message});}}
 lineCount(s){return this.world.cables.filter(t=>t.shipId===s.id&&!t.tow).length+s.harpoons.filter(h=>h.pendingSpool).length;}
 material(s,weapon){return weapon.side==='bow'?'rope':(s.forceLoadout??this.world.loadout)[weapon.side];}
 reserve(s,weapon,actor){
  if(weapon.pendingSpool){this.warn(actor,'Wait for the previous harpoon to land.');return false;}
  const kind=spoolKind(this.material(s,weapon));
  if(!s.rigStock[kind]){this.warn(actor,`No ${kind} spools remain. Return to harbor.`);return false;}
  if(this.lineCount(s)>=6){this.warn(actor,'All six control lines are deployed.');return false;}
  s.rigStock[kind]--;weapon.pendingSpool=kind;if(actor)actor.rigWarning=null;return true;
 }
 attach(s,weapon,c,cable){
  const w=this.world;
  if(w.cables.filter(t=>t.shipId===s.id&&t.targetId===c.id&&!t.tow).length>=4){this.warn(this.operator(s,weapon.id),'Four control lines already hold this animal.');return false;}
  if(!weapon.pendingSpool&&!this.reserve(s,weapon))return false;
  cable.stockType=weapon.pendingSpool;delete weapon.pendingSpool;return true;
 }
 missed(p){const s=ships(this.world).find(s=>s.team===p.team),weapon=s?.harpoons.find(h=>h.id===p.weaponId);if(weapon)delete weapon.pendingSpool;}
 refund(s,line){if(line.stockType){s.rigStock[line.stockType]=Math.min(s.rigCapacity[line.stockType],s.rigStock[line.stockType]+1);delete line.stockType;}}
 recover(c,s){for(const t of this.world.cables)if(t.shipId===s.id&&t.targetId===c.id&&!t.tow)this.refund(s,t);}
 control(dt){
  const w=this.world;
  for(const s of ships(w)){
   if(s.phase!=='sailing')continue;
   const home=s.extraction;
   if(home&&w.phase==='live'){
    const distance=Math.hypot(s.x-home.x,s.y-home.y);if(distance>home.radius)home.left=true;
    home.ready=home.left&&distance<=home.radius&&Math.hypot(s.vx,s.vy)<1.5?Math.min(2,home.ready+dt):0;
    const warning=w.time>=540?2:w.time>=480?1:0;if(warning>home.warning){home.warning=warning;w.emit('return-warning',{team:s.team,seconds:600-w.time});}
   }
   for(const a of w.crew.filter(a=>a.team===s.team)){
    const t=w.cables.find(t=>t.shipId===s.id&&t.weaponId===a.stationId&&!t.tow),operator=t&&this.operator(s,a.stationId);
    if(!t||operator!==a||!a.input.reload){a.rigTransfer=0;continue;}
    a.rigTransfer=Math.min(2,(a.rigTransfer??0)+dt);if(a.rigTransfer<2)continue;
    const c=w.creatures.find(c=>c.id===t.targetId);if(!c)continue;
    const object=shipObjects(s).find(o=>o.id===a.stationId);
    if(object.kind==='fishing-cleat'){
     if(cableAttachment(s,c,t).distance>3){this.warn(a,'Bring the attachment within 3 m to recover this line.');continue;}
     this.refund(s,t);w.cables=w.cables.filter(l=>l!==t);a.rigTransfer=0;a.rigWarning=null;continue;
    }
    const side=object.side==='bow'?'port':object.side;
    const cleat=shipObjects(s).find(o=>o.kind==='fishing-cleat'&&o.side===side&&!w.cables.some(t=>t.shipId===s.id&&t.weaponId===o.id));
    if(!cleat){this.warn(a,'All cleats on this side are occupied.');continue;}
    const before=cableAttachment(s,c,t).distance;t.mount={x:cleat.x,y:cleat.y,z:cleat.z+.2};t.length=Math.max(.5,t.length+cableAttachment(s,c,t).distance-before);t.weaponId=cleat.id;t.reeling=t.payingOut=false;a.rigTransfer=0;a.rigWarning=null;
    w.emit('line-cleated',{shipId:s.id,creatureId:c.id,stationId:cleat.id});
   }
  }
 }
 targetLines(id){
  const cables=this.world.cables;
  if(this.indexedCables!==cables||this.indexedCount!==cables.length){
   this.indexedCables=cables;this.indexedCount=cables.length;for(const list of this.linesByTarget.values())list.length=0;
   for(const line of cables){let list=this.linesByTarget.get(line.targetId);if(!list){list=[];this.linesByTarget.set(line.targetId,list);}list.push(line);}
   for(const [key,list]of this.linesByTarget)if(!list.length)this.linesByTarget.delete(key);
  }
  return this.linesByTarget.get(id)??EMPTY_LINES;
 }
 restraint(c){
  const w=this.world;let fx=0,fy=0;
  for(const t of this.targetLines(c.id)){const owner=this.shipsById.get(t.shipId);if(!owner)continue;const {a,b,distance}=cableAttachment(owner,c,t);if(distance){fx+=(a.x-b.x)/distance*t.tension;fy+=(a.y-b.y)/distance*t.tension;}}
  const net=ships(w).find(s=>s.sternNet?.targetId===c.id)?.sternNet;
  if(net){const p=localToWorld(net,net.targetAnchor);fx+=(p.x-c.x)*180+(net.vx-c.vx)*90;fy+=(p.y-c.y)*180+(net.vy-c.vy)*90;}
  return Math.max(0,-fx*Math.cos(c.heading)-fy*Math.sin(c.heading));
 }
 fight(c,s,dt,load){
  const w=this.world;if(!active(c))return false;c.forcePrototype=true;
  const lines=this.targetLines(c.id),net=ships(w).find(s=>s.sternNet?.targetId===c.id)?.sternNet,hooked=lines.length>0||Boolean(net);
  const ship=ships(w).find(s=>s.team===c.claimedBy)||w.ships[0];
  if(c.state==='secured'){
   const flow=w.environment.sample(c).current;load.x-=(c.vx-flow.x)*c.mass*.2;load.y-=(c.vy-flow.y)*c.mass*.2;
   c.stamina=Math.max(0,c.stamina-dt*s.staminaDrain*FORCE_RULES.securedDrain);const strength=c.maxForce*(c.stamina/c.maxStamina)*.15;load.x+=Math.cos(c.heading)*strength;load.y+=Math.sin(c.heading)*strength;return true;
  }
  if(c.mythic)return false;
  let desired=swimmingCourse(c,s,w.time,w.map,ship,hooked),burst=false;
  if(hooked){
   const profile=FIGHT_PROFILES[c.speciesId]??FIGHT_PROFILES.default;
   const f=c.fight??(c.fight={phase:'run',elapsed:0,cycle:0,exhaustedAt:null});f.elapsed+=dt;
   const restraint=this.restraint(c);
   if(restraint>1){c.lastStrain=w.time;c.stamina=Math.max(0,c.stamina-dt*s.staminaDrain*FORCE_RULES.fatigueDrain*(.25+Math.min(1,restraint/c.maxForce)));}
   else if(w.time-(c.lastStrain??0)>3&&(f.exhaustedAt===null||w.time-f.exhaustedAt>=8))c.stamina=Math.min(c.maxStamina,c.stamina+dt*s.staminaRecovery);
   if(isExhausted(c)){if(f.exhaustedAt===null)f.exhaustedAt=w.time;f.phase='exhausted';f.elapsed=0;}
   else{
    if(f.phase==='exhausted'){f.phase='recovery';f.elapsed=0;}
    if(f.elapsed>=profile[f.phase]){f.elapsed=0;f.phase=phases[(phases.indexOf(f.phase)+1)%4];if(f.phase==='run')f.cycle++;
     if(f.phase==='windup'){w.emit('creature-surge-warning',{creatureId:c.id,seconds:profile.windup,dive:Boolean(profile.dive)});}
    }
   }
   desired=Math.atan2(c.y-ship.y,c.x-ship.x)+(profile.turn&&(f.phase==='windup'||f.phase==='surge')?(f.cycle%2?1:-1)*profile.turn:0);
   burst=f.phase==='surge';c.state=net?'trapped':isExhausted(c)?'exhausted':'hooked';
   if(f.phase==='recovery')desired=c.heading;
  }else{c.fight=null;c.stamina=Math.min(c.maxStamina,c.stamina+dt*s.staminaRecovery);}
  applySwimmingForces(c,c.fight?.phase==='recovery'?recoveryProfile(s):s,desired,w.environment.sample(c).current,c.stamina/c.maxStamina,hooked,burst,load,dt);
  if(s.attack&&hooked&&!isExhausted(c)&&c.fight?.phase==='surge'&&w.time>c.nextAttack){
   c.nextAttack=w.time+s.attack.cooldown;if(Math.hypot(c.x-ship.x,c.y-ship.y)<s.attack.range)w.damageShip(s.attack.damage,ship);
  }
  return true;
 }
 depth(c,s,dt,load){
  const encounter=this.world.krakens.get(c.id);if(c.serpentine||c.breach||encounter&&encounter.phase!=='revealed')return false;
  const p=depthProfile(s),resting=isExhausted(c)||['trapped','secured'].includes(c.state),profile=FIGHT_PROFILES[c.speciesId],dive=profile?.dive&&c.fight?.phase==='surge';
  const target=resting?p.surface:dive?p.cruise:p.surfaces?p.cruise+(p.surface-p.cruise)*(Math.sin(this.world.time*.3+(c.swimSeed??0)*7)+1)/2:p.cruise;
  const acceleration=clamp((target-c.z)*2-c.vz*2,-p.speed*3,p.speed*3)+(load.z??0)/c.mass;
  c.vz+=acceleration*dt;c.z+=c.vz*dt;
  if(c.z>0){c.z=0;c.vz=Math.min(0,c.vz);}if(c.z< -35){c.z=-35;c.vz=Math.max(0,c.vz);}return true;
 }
 banked(team){return ships(this.world).find(s=>s.team===team)?.extraction?.banked??[];}
 dock(playerId){
  const w=this.world,a=w.crew.find(a=>a.playerId===playerId),s=ships(w).find(s=>s.team===a?.team),home=s?.extraction;
  if(w.phase!=='live'||!s||s.phase!=='sailing'||!a||a.dead||a.water||a.disconnected||a.flight||a.krakenMotion||a.krakenGrab||a.terrainSupport||a.supportShipId&&a.supportShipId!==s.id||home?.leader!==playerId)throw Error('Only your living onboard captain can dock.');
  if(!home.left)throw Error('Leave the harbor before returning.');
  if(home.ready<2||Math.hypot(s.x-home.x,s.y-home.y)>20||Math.hypot(s.vx,s.vy)>=1.5)throw Error('Harbor not ready: remain inside at low speed for two seconds.');
  const cargo=w.cargoByTeam?.[s.team]??w.cargo;
  home.banked=structuredClone([...cargo,...w.creatures.filter(c=>c.state==='secured'&&w.cables.some(t=>t.tow&&t.shipId===s.id&&t.targetId===c.id)).map(c=>({creatureId:c.id,speciesId:c.speciesId,name:c.name,hp:c.hp,length:c.length,value:catchValue(c)}))]);
  w.sternNets.close(s);w.cables=w.cables.filter(t=>t.shipId!==s.id);w.projectiles=w.projectiles.filter(p=>p.team!==s.team);
  for(const c of w.creatures)if(c.claimedBy===s.team||home.banked.some(b=>b.creatureId===c.id)){if(home.banked.some(b=>b.creatureId===c.id))c.state='cargo';else if(active(c))w.escapeCapture(c);}
  s.phase='returned';s.vx=s.vy=s.turnRate=s.throttle=0;home.status='returned';
  for(const actor of w.crew.filter(a=>a.team===s.team)){w.releaseActor(actor);actor.returned=true;actor.input={};}
  if(w.cargoByTeam)w.cargoByTeam[s.team]=[];else w.cargo=[];
  if(!w.allShips||ships(w).every(s=>s.phase!=='sailing'))w.finish('returned');return true;
 }
}
