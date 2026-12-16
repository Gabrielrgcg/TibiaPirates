import {calmFishingOcean} from './fishing-world.mjs';
import {coastalSegmentHit} from '../../naval/src/coastal-geometry.mjs';
import {FishingCoast} from './coastal-map.mjs';
import {snapshotMetadata} from '../../naval/src/snapshot-metadata.mjs';
import {FishingForcePrototype} from './force-prototype.mjs';
import {CREATURE_AUDIO} from '../../naval/src/audio-catalog.mjs';
import {SternNets} from './stern-net.mjs';
import {catchRailDistance} from './capture-geometry.mjs';
export {creatureBodyRadii} from './capture-geometry.mjs';
import {KrakenPlayerThrows,planKrakenThrow,refreshKrakenThrow} from './kraken-player.mjs';
import {marineBodyHit} from '../../naval/src/marine-life.mjs';
import {stepArtillery,fireArtillery} from '../../naval/src/mounted-artillery.mjs';
import {MORTAR} from '../../naval/src/weapon-profile.mjs';
import {repairShip,initializeComponents} from '../../naval/src/component-damage.mjs';
import {aimWeapon,projectileLaunch,seaHeight} from '../../naval/src/weapon-ballistics.mjs';
import {advanceBallistic,sweepCapsule3D} from '../../naval/src/ballistics.mjs';
import {projectileEnvironment,projectileWaterEntry} from '../../naval/src/projectile-contact.mjs';
import {heroById} from '../../naval/src/heroes.mjs';
import {deckContains} from '../../naval/src/deck-geometry.mjs';
import {NavalWorld,localToWorld,worldToLocal,shipObjects,createCaravelBlueprint,objectById,clamp,angleDelta,sanitizeInput,OCEAN,applyShipLayout} from '../../naval/src/naval-core.mjs';
import {defaultLayout,shipClass} from '../../naval/src/ship-classes.mjs';
import {pointVelocity,integrateLoad} from '../../naval/src/rigid-body.mjs';
import {canReachObject} from '../../naval/src/interaction.mjs';
import {summarizeSails,setSailDeployment} from '../../naval/src/sail-rigging.mjs';
import {OCEAN_EFFECTS,sampleOceanEffects} from '../../naval/src/ocean-effects.mjs';
import {LeviathanController,leviathanRadius,creatureAnchorPoint,creatureAnchorVelocity} from './leviathan.mjs';
import {SPECIES,speciesById,catchValue,DEFAULT_LOADOUT} from './catalog.mjs';
import {makeCable,stepCable} from './cables.mjs';
import {NETS,captureChance,captureGate,isExhausted} from './capture-rules.mjs';
import {MAX_NET_CHARGES,equippedUtility} from '../../naval/src/hero-loadout.mjs';
import {swimmingCourse,applySwimmingForces} from './swimming.mjs';
import {initialDepth,stepVertical} from './creature-depth.mjs';
import {KrakenEncounters,krakenBodyExposed,KRAKEN_ENCOUNTER} from './kraken-encounter.mjs';
export const FISHING_MODE=Object.freeze({id:'fishing',name:'Deepwater',maxPlayers:5,tickRate:30,duration:600});
export const ZONES=Object.freeze([{id:'shallows',name:'Sunlit Shoals',x:300,y:256,radius:100},{id:'open',name:'Bluewater Reach',x:440,y:270,radius:125},{id:'deep',name:'The Black Trench',x:580,y:310,radius:135}]);
export function fishingLayout(classId='caravel'){
  const layout=defaultLayout(classId);layout.fittings=layout.fittings.filter(f=>!f.id.startsWith('port-')&&!f.id.startsWith('starboard-'));
  return layout;
}
export function segmentCreatureHit(a,b,c){
  if(!krakenBodyExposed(c))return null;
  if(c.serpentine){let first=Infinity;for(let i=0;i<c.bodyPath.length-1;i++){const t=sweepCapsule3D(a,b,c.bodyPath[i],c.bodyPath[i+1],leviathanRadius(c,i));if(t!==null)first=Math.min(first,t);}return Number.isFinite(first)?first:null;}
  return marineBodyHit(a,b,c);
}
export function captureEligibility(ship,c,cable,occupied,capacity){
  if(c.kind==='tentacle')return 'Tentacles cannot be secured.';
  if(!krakenBodyExposed(c))return 'The creature has not surfaced.';
  if(c.hp<=0||c.state==='dead'||c.state==='secured'||c.state==='cargo'||c.state==='lost')return 'Creature is not available.';
  const gate=captureGate(c);if(gate)return gate;
  const s=speciesById(c.speciesId),distance=catchRailDistance(ship,c,cable.mount);
  if(distance>3)return 'Bring its body within 3 m of this rail.';
  const a=pointVelocity(ship,localToWorld(ship,cable.mount)),b=creatureAnchorVelocity(c,cable.anchor);
  if(Math.hypot(a.x-b.x,a.y-b.y)>=1.5)return 'Match its speed below 1.5 m/s.';
  if(occupied>=capacity)return s.length<=5?'The hold is full.':'All towing cleats are occupied.';
  return null;
}
export class FishingExpedition extends NavalWorld{
  constructor({seed=860,loadout=DEFAULT_LOADOUT,id='voyage',bots=true,oceanEffects=OCEAN_EFFECTS,linkedKraken=true,forcePrototype=false,coastalMap=null}={}){
    super({seed,bots,oceanEffects:calmFishingOcean(oceanEffects),teams:['azure'],duration:600,map:{...OCEAN,id:'deepwater',name:'Deepwater Hunting Grounds'},shipLoadouts:{azure:{layout:defaultLayout(loadout.classId)}}});
    applyShipLayout(this.ships[0],fishingLayout(loadout.classId));
    initializeComponents(this.ships[0],createCaravelBlueprint(this.ships[0]));
    this.forcePrototype=forcePrototype===true;this.id=id;this.seed=seed;this.phase='harbor';this.loadout=structuredClone(loadout);this.cables=[];this.cargo=[];this.participants=[];this.result=null;this.orders={};this.creatures=[];this.krakens=new KrakenEncounters({linked:linkedKraken});this.leviathans=new LeviathanController();this.krakenPlayers=new KrakenPlayerThrows(this);
    this.ships[0].name='The Wayfarer';this.ships[0].x=280;this.ships[0].y=256;this.ships[0].heading=0;this.ships[0].throttle=0;
    if(coastalMap)this.coast=new FishingCoast(this,coastalMap);
    this.sternNets=new SternNets(this);this.sternNets.initialize(this.ships[0]);
    for(const actor of this.crew){actor.role=actor.role;actor.bot=true;actor.stationId=null;actor.local={x:-1+this.crew.indexOf(actor)*.4,y:.7};}
    let n=seed>>>0;this.random=()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;};
    const ordinary=[...SPECIES.filter(s=>!s.mythic),...Array.from({length:8},(_,i)=>SPECIES[i%5])];
    // Rotate the half-density roster by map seed so every ordinary species can still appear.
    const chosen=new Set(Array.from({length:Math.floor(ordinary.length/2)},(_,i)=>(i*2+(seed>>>0)%ordinary.length)%ordinary.length));
    for(const [i,s]of ordinary.entries())if(chosen.has(i))this.spawnCreature(s);
    this.spawnCreature(SPECIES[17+Math.floor(this.random()*3)]);
    if(this.forcePrototype)this.prototype=new FishingForcePrototype(this);
  }
  spawnCreature(s){
    const zone=ZONES.find(z=>z.id===s.habitat),a=this.random()*Math.PI*2,r=15+this.random()*(zone.radius*.6);
    const c={...s,...(this.forcePrototype?{forcePrototype:true}:{}),speciesId:s.id,id:`creature-${++this.serial}`,x:clamp(zone.x+Math.cos(a)*r,35,730),y:clamp(zone.y+Math.sin(a)*r,35,477),heading:this.random()*Math.PI*2,vx:0,vy:0,z:initialDepth(s),vz:0,turnRate:0,inertia:s.mass*s.length*s.length/12,centerOfMass:{x:0,y:0},hp:s.maxHp,stamina:s.maxStamina,state:'roaming',attackAt:null,nextAttack:8+this.random()*10,escapeHeading:0,securedAt:null};
    c.courseHeading=c.heading;c.swimSeed=this.random();c.nextCourseAt=3+this.random()*s.courseInterval;c.swimPhase=this.random();
    if(this.coast)Object.assign(c,this.coast.waterPoint(c,Math.max(4,c.length/2)));
    this.creatures.push(c);this.krakens.add(c);this.leviathans.add(c,this.time);return c;
  }
  objectForDamage(id,ship){return objectById(id,ship);}
  deckForDamage(point,ship){return deckContains(point,ship);}
  fishingTarget(id){const arm=this.krakens.arm(id);return arm?(arm.rigged?{...arm,x:arm.tip.x,y:arm.tip.y,z:arm.tip.z}:arm):this.creatures.find(c=>c.id===id&&c.hp>0&&!c.summon&&c.escapeAt===undefined&&!['cargo','secured','lost','dead'].includes(c.state)&&krakenBodyExposed(c));}
  hitTentacle(id){return this.phase==='live'&&this.krakens.hit(id,this.time);}
  krakenTarget(c){
    const e=this.krakens.get(c.id);if(!e||e.phase!=='revealed')return null;
    return (this.allShips??this.ships).filter(s=>s.phase==='sailing'&&Math.hypot(s.x-e.anchor.x,s.y-e.anchor.y)<=KRAKEN_ENCOUNTER.waterRadius)
      .sort((a,b)=>(Number(b.team===c.claimedBy)-Number(a.team===c.claimedBy))||Math.hypot(a.x-c.x,a.y-c.y)-Math.hypot(b.x-c.x,b.y-c.y))[0]??null;
  }
  stepEncounters(dt){this.leviathans.cleanup(this.creatures);this.krakens.advance({time:this.time,dt,phase:this.phase,ships:this.allShips??this.ships,creatures:this.creatures,map:this.map,crew:this.crew,canTarget:c=>!c.summon&&c.escapeAt===undefined,
    damage:(ship,amount)=>this.damageShip(amount,ship),emit:(type,details)=>this.emit(type,details),carryPlayer:(actor,arm)=>this.krakenPlayers.carry(actor,arm),prepareThrow:(e,arm,mode)=>planKrakenThrow(this,e,arm,mode??arm.forceThrowMode),refreshThrow:(e,arm,plan)=>refreshKrakenThrow(this,e,arm,plan),throwPlayer:(actor,arm,plan)=>this.krakenPlayers.launch(actor,arm,plan)});this.krakenPlayers.step(dt);}
  stepLeviathans(dt){
    const ships=this.allShips??this.ships;this.leviathans.cleanup(this.creatures);
    if(this.phase!=='live'){this.leviathans.close(this.creatures);return;}
    for(const c of this.creatures)if(c.serpentine&&!c.summon&&c.escapeAt===undefined)this.leviathans.step(c,{time:this.time,dt,ships,crew:this.crew,
      seaLevel:(p,time)=>sampleOceanEffects(p,time,this.environment.effectsAt()).height,
      damageShip:(ship,amount)=>this.damageShip(amount,ship),damageActor:(a,amount)=>this.damageActor(a,amount,'creature'),knockbackActor:(a,impulse,lift)=>this.knockbackActor(a,impulse,lift),emit:(kind,data)=>this.emit(kind,data)});
  }
  stepFishingProjectiles(dt){
    this.projectiles=this.projectiles.filter(p=>{
      let remaining=Math.min(dt,Math.max(0,p.ttl-p.age));
      while(remaining>1e-9){
      const h=Math.min(1/120,remaining);remaining-=h;const env=projectileEnvironment(this,p,h),end=env.end,arm=this.krakens.projectileHit(p,end,q=>seaHeight(this,q),arm=>!this.creatures.find(c=>c.id===arm.creatureId)?.summon);let target=arm?.arm,first=arm?.t??Infinity;
      for(const c of this.creatures.filter(c=>c.hp>0&&!c.summon&&c.escapeAt===undefined&&!['cargo','secured','lost','dead'].includes(c.state)&&(!c.claimedBy||c.claimedBy===p.team))){
        const t=segmentCreatureHit(p,end,c);if(t!==null&&t<first){target=c;first=t;}
      }
      const travel=env.stop??env.travel,shore=this.land?(this.land.ray(p,end)?.t??null):coastalSegmentHit(this.map.coast,p,end);
      if(shore!==null&&shore<first){if(env.water!==null&&env.water<=travel*shore)projectileWaterEntry(this,p,env.water);this.prototype?.missed(p);if(p.kind!=='harpoon')this.artilleryImpact(advanceBallistic(p,travel*shore),p);return false;}
      const hitTime=target?travel*first:Infinity;
      if(env.water!==null&&env.water<=Math.min(travel,hitTime))projectileWaterEntry(this,p,env.water);
      if(target){if(p.kind!=='harpoon')this.artilleryImpact(advanceBallistic(p,hitTime),p,target);else if(target.kind==='tentacle')this.hitTentacle(target.id);else this.hookCreature(target,p.weaponId,advanceBallistic(p,hitTime),p.team);this.prototype?.missed(p);return false;}
      Object.assign(p,{x:end.x,y:end.y,z:end.z,vz:end.vz});p.age+=h;if(env.stop!==null){this.prototype?.missed(p);if(p.kind!=='harpoon')this.artilleryImpact(end,p);return false;}
      }if(p.age>=p.ttl)this.prototype?.missed(p);return p.age<p.ttl;
    });
  }
  join(playerId,options={}){
    const old=this.crew.find(c=>c.playerId===playerId);if(old)return old;
    if(this.phase!=='harbor'&&!this.participants.includes(playerId))return null;
    return super.join(playerId,{...options,team:'azure'});
  }
  leave(playerId){const a=this.crew.find(c=>c.playerId===playerId);if(!a)return;if(this.phase==='harbor')super.leave(playerId);else{a.bot=true;a.disconnected=true;this.releaseActor(a);}}
  reconnect(playerId){const a=this.crew.find(c=>c.playerId===playerId);if(a){a.bot=false;a.disconnected=false;this.releaseActor(a);a.walking=true;}return a;}
  start(){
    if(this.phase!=='harbor')throw Error('The voyage has already departed.');
    this.participants=this.crew.filter(c=>!c.bot).map(c=>c.playerId);if(!this.participants.length)throw Error('A human crew member is required.');
    this.prototype?.freeze();this.sternNets.freeze();this.phase='live';this.time=0;this.emit('departure',{participants:this.participants.length});
  }
  input(id,value,sequence){
    if(this.crew.find(a=>a.playerId===id)?.returned)return false;
    if(this.crew.find(a=>a.playerId===id)?.krakenMotion)value={};
    const ok=super.input(id,value,sequence),a=this.crew.find(c=>c.playerId===id);
    if(a&&ok){a.input.payOut=value?.payOut===true;a.input.secure=value?.secure===true;}
    return ok;
  }
  interact(id,target){const a=this.crew.find(a=>a.id===id||a.playerId===id);return a?.krakenMotion?false:super.interact(id,target);}
  setDestination(actor,target){if(!actor.krakenMotion)super.setDestination(actor,target);}
  stepBodies(dt,respawn=true){const crew=this.crew;this.crew=crew.filter(a=>!a.krakenMotion&&!a.returned);try{super.stepBodies(dt,respawn);}finally{this.crew=crew;}}
  respawnActor(actor){actor.krakenMotion=null;this.krakenPlayers?.records.delete(actor.id);super.respawnActor(actor);}
  assignBot(actorId,order){
    const a=this.crew.find(c=>c.id===actorId&&c.bot);if(!a)throw Error('Choose an AI crew member.');
    if(!['idle','sail','harpoon','rigging','repair','net',...(this.forcePrototype?['cleat']:[])].includes(order?.job))throw Error('Unknown crew order.');
    if(order.job==='sail'&&(!Number.isFinite(order.x)||!Number.isFinite(order.y)||order.x<10||order.x>this.map.width-10||order.y<10||order.y>this.map.height-10))throw Error('Choose a destination on the sea chart.');
    if(['harpoon','cleat'].includes(order.job)&&!this.fishingTarget(order.targetId))throw Error('Choose an exposed living target.');
    this.orders[a.id]={job:order.job,...(order.job==='sail'?{x:order.x,y:order.y}:{}),...(['harpoon','net','cleat'].includes(order.job)?{targetId:order.targetId,side:order.side==='starboard'?'starboard':'port'}:{})};this.releaseActor(a);a.walking=true;
    a.heroLoadout={cardId:null,itemId:order.job==='harpoon'?'net':order.job==='repair'?'hammer':'glasses'};
  }
  repairShip(ship,dt,actor,target){return repairShip(this,ship,dt,actor,target);}
  crewStep(actor,ship,dt){
    if(actor.returned||actor.krakenMotion){actor.destination=null;actor.path=[];actor.moving=actor.walking=false;return sanitizeInput({});}
    if(!actor.bot)return super.crewStep(actor,ship,dt);
    const order=this.orders[actor.id];this.stepKnockback(actor,ship,dt);if(actor.dead)return {};
    if(order?.job==='repair'){this.repairBotStep(actor,ship,dt);actor.inputTime=this.time;return sanitizeInput({});}
    const cleat=order?.job==='cleat'?shipObjects(ship).find(o=>o.kind==='fishing-cleat'&&(!this.crew.some(a=>a!==actor&&a.stationId===o.id))&&this.cables.some(t=>t.shipId===ship.id&&t.weaponId===o.id&&t.targetId===order.targetId)):null;
    const desired=cleat?.id??(order?.job==='net'?`net-${order.side}`:order?.job==='sail'?'helm':order?.job==='rigging'?'rigging':order?.job==='repair'?'repair':order?.job==='harpoon'?`harpoon-${order.side}`:null);
    const object=objectById(desired,ship);
    if(actor.stationId&&actor.stationId!==desired)this.releaseActor(actor);
    if(object&&!actor.stationId&&!this.crew.some(a=>a!==actor&&a.stationId===desired)){
      if(!actor.destination)this.setDestination(actor,object.stand);this.followPath(actor,ship,dt);
      if(canReachObject(actor,object))this.interact(actor.id,desired);
    }
    actor.walking=!actor.stationId;actor.nearbyId=null;actor.inputTime=this.time;
    const target=this.fishingTarget(order?.targetId),cable=this.cables.find(c=>c.weaponId===actor.stationId&&!c.tow);
    const weapon=ship.harpoons.find(w=>w.id===actor.stationId);
    const input={...sanitizeInput({}),reload:weapon?!weapon.loaded&&!cable:false,repair:true,autoTrim:true};
    if(order?.job==='net'){const net=ship.sternNet;const ready=!this.forcePrototype||this.cables.some(t=>t.shipId===ship.id&&!t.tow&&this.creatures.some(c=>c.id===t.targetId&&c.length>5&&c.stamina<=c.maxStamina*.35));const delivered=this.forcePrototype&&this.cables.some(t=>t.shipId===ship.id&&t.tow)&&!this.cables.some(t=>t.shipId===ship.id&&!t.tow);input.reload=net.phase==='broken'||(net.phase==='stowed'&&ready||net.phase==='deployed'&&!net.targetId&&delivered)&&!actor.netReloadHeld;input.reel=net.phase==='deployed'&&Boolean(net.targetId)&&net.ropes.every(r=>r.tension<r.breakingForce*.65);input.payOut=net.phase==='deployed'&&net.ropes.some(r=>r.tension>r.breakingForce*.78);actor.input=input;return input;}
    if(target){input.aimX=target.x;input.aimY=target.y;input.aimZ=target.z;input.fire=!cable&&target.state!=='secured'&&target.state!=='cargo'&&(!this.forcePrototype||Math.hypot(target.x-localToWorld(ship,weapon??actor.local).x,target.y-localToWorld(ship,weapon??actor.local).y,target.z-(weapon?.z??actor.z??0))<=32);}
    if(cable){input.reload=this.forcePrototype&&order?.job==='harpoon'&&!cable.weaponId.startsWith('cleat-')&&this.cables.filter(t=>t.targetId===cable.targetId&&!t.tow).length<3&&ship.rigStock.rope+ship.rigStock.chain>0;input.reel=cable.tension<cable.breakingForce*.65;input.payOut=cable.tension>cable.breakingForce*.78;input.secure=true;if(this.forcePrototype){const c=this.creatures.find(c=>c.id===cable.targetId);if(c?.length>5&&isExhausted(c)){input.reload=false;input.reel=false;input.payOut=cable.length<30&&ship.sternNet.targetId!==c.id;}else if(c?.fight?.phase==='windup'){input.reel=false;input.payOut=true;}}}
    actor.input=input;return input;
  }
  fireHarpoon(ship,weapon,actor){
    if(!actor||actor.krakenMotion||actor.dead||this.phase!=='live'||!weapon.loaded||this.projectiles.length>=120||actor.stationId!==weapon.id||!canReachObject(actor,objectById(weapon.id,ship))||this.cables.some(c=>!c.tow&&c.weaponId===weapon.id))return false;
    if(this.forcePrototype&&actor.bot){const angle=Math.atan2(actor.input.aimY-ship.y,actor.input.aimX-ship.x),base=weapon.rotation??(weapon.side==='port'?-Math.PI/4:weapon.side==='starboard'?Math.PI/4:0);if(Math.abs(angleDelta(angle-ship.heading-base-weapon.yaw))>.14)return false;}
    if(this.prototype&&!this.prototype.reserve(ship,weapon,actor))return false;
    weapon.loaded=false;weapon.reloadProgress=0;weapon.cooldown=3*heroById(actor.heroId).reloadTime;
    this.projectiles.push({id:'harpoon-'+ ++this.serial,kind:'harpoon',weaponId:weapon.id,team:ship.team,...projectileLaunch(this,ship,weapon,'harpoon',actor.input,1.4,42)});this.emit('harpoon',{weaponId:weapon.id,team:ship.team,actor:actor.id,x:this.projectiles.at(-1).x,y:this.projectiles.at(-1).y,z:this.projectiles.at(-1).z});return true;
  }
  fireMortar(ship,weapon,actor){return fireArtillery(this,ship,weapon,actor,'mortar');}
  fireCannon(ship,weapon,actor){return fireArtillery(this,ship,weapon,actor,'cannon');}
  artilleryImpact(point,projectile,target){
    const radius=projectile.kind==='mortar'?MORTAR.blastRadius:3.6,damage=projectile.damage??90;
    this.effect('explosion',point.x,point.y,projectile.team,1.3);this.effects.at(-1).z=point.z;
    if(target?.kind==='tentacle')this.hitTentacle(target.id);
    for(const c of this.creatures)if(c.hp>0&&!c.summon&&c.escapeAt===undefined&&krakenBodyExposed(c)&&!['secured','cargo','lost','dead'].includes(c.state)&&(!c.claimedBy||c.claimedBy===projectile.team)){
      const distance=Math.hypot(c.x-point.x,c.y-point.y,c.z-point.z),amount=c===target?damage:distance<radius?damage*(1-distance/radius):0;
      if(amount>0){this.aftermath.blood(c,c.swimSeed);this.audio.add(this,'impact.flesh',c,{sourceId:c.id});c.hp=Math.max(0,c.hp-amount);if(!c.hp)c.state='dead';}
    }
  }
  hookCreature(c,weaponId,point={x:c.x,y:c.y}){
    if(!this.creatures.includes(c)||!krakenBodyExposed(c))return false;
    if(this.phase!=='live'||c.hp<=0||c.summon||c.escapeAt!==undefined||['secured','cargo','lost'].includes(c.state)||this.cables.some(t=>t.weaponId===weaponId&&!t.tow))return false;
    const ship=this.ships[0],weapon=ship.harpoons.find(w=>w.id===weaponId);if(!weapon)return false;
    const mount=this.forcePrototype?{...weapon,z:objectById(weapon.id,ship).z+1.4}:weapon;
    const cable=makeCable('cable-'+ ++this.serial,ship,c,mount,point,weapon.side==='bow'?'rope':this.loadout[weapon.side],weapon.id);
    if(cable.length>70||this.prototype&&!this.prototype.attach(ship,weapon,c,cable))return false;this.cables.push(cable);this.aftermath.blood(c,c.swimSeed);c.hp=Math.max(0,c.hp-5);c.state=c.hp?'hooked':'dead';c.lastStrain=this.time;c.escapeHeading=Math.atan2(c.y-ship.y,c.x-ship.x);this.emit('hooked',{creatureId:c.id});return cable;
  }
  additionalBodies(){return this.creatures.filter(c=>!['cargo','lost','dead'].includes(c.state));}
  stepTethers(dt,loads){
    this.sternNets.forces(dt,loads);
    this.krakens.applyHolds(this.allShips??this.ships,loads,this.time);
    const ship=this.ships[0];this.cables=this.cables.filter(cable=>{
      const target=this.creatures.find(c=>c.id===cable.targetId),operator=this.prototype?this.prototype.operator(ship,cable.weaponId):this.crew.find(a=>a.stationId===cable.weaponId&&!a.dead),input=operator&&this.time-operator.inputTime<.65?operator.input:{};
      if(!target||target.hp<=0||!loads.has(target.id))return false;
      const alive=stepCable(cable,ship,target,input,dt,loads,this.loadout.winch==='strong-winch'?2000:1000);
      if(!alive)this.emit('cable-broken',{creatureId:target.id,material:cable.material,cut:input.cut===true});
      return alive;
    });
    for(const c of this.creatures)if(c.state==='secured'&&!this.cables.some(t=>t.targetId===c.id))this.escapeCapture(c);
    for(const c of this.creatures)if(['hooked','exhausted'].includes(c.state)&&!this.cables.some(t=>t.targetId===c.id))c.state='escaping';
  }
  addAdditionalForces(dt,loads){
    const ship=this.ships[0];
    for(const c of this.additionalBodies()){
      if(c.summon||c.escapeAt!==undefined)continue;
      if(this.prototype?.fight(c,speciesById(c.speciesId),dt,loads.get(c.id)))continue;
      if(c.state==='secured'){const load=loads.get(c.id),flow=this.environment.sample(c).current;load.x-=(c.vx-flow.x)*c.mass*.2;load.y-=(c.vy-flow.y)*c.mass*.2;continue;}
      const feeding=this.aftermath.course(c),s=speciesById(c.speciesId);
      if(feeding){applySwimmingForces(c,s,feeding.heading,this.environment.sample(c).current,c.stamina/c.maxStamina,true,true,loads.get(c.id),dt);continue;}
      const lines=this.cables.filter(t=>t.targetId===c.id),net=(this.allShips??this.ships).map(s=>s.sternNet).find(n=>n?.phase==='deployed'&&n.targetId===c.id),taut=this.prototype?.restraint(c)??lines.reduce((n,t)=>n+t.tension,0)+(net?.ropes.reduce((n,r)=>n+r.tension,0)??0),hooked=lines.length>0||Boolean(net);
      const encounter=this.krakens.get(c.id),boss=encounter?.phase==='revealed';
      const engaged=boss&&Math.hypot(ship.x-encounter.anchor.x,ship.y-encounter.anchor.y)<=KRAKEN_ENCOUNTER.waterRadius&&Math.hypot(c.x-encounter.anchor.x,c.y-encounter.anchor.y)<=KRAKEN_ENCOUNTER.waterRadius;
      const ratio=c.stamina/c.maxStamina,distance=Math.hypot(c.x-ship.x,c.y-ship.y);
      const burst=hooked&&ratio>(this.forcePrototype?.25:.1)&&(this.time+(c.swimSeed??0)*s.burstInterval)%s.burstInterval<1.5;
      if(hooked&&taut>1){c.lastStrain=this.time;c.stamina=Math.max(0,c.stamina-dt*s.staminaDrain*(.25+Math.min(1,taut/c.maxForce))*(burst?1.5:1));}
      else if((!hooked||this.time-(c.lastStrain??0)>3)&&(!this.forcePrototype||this.time-(c.exhaustedAt??-Infinity)>=8))c.stamina=Math.min(c.maxStamina,c.stamina+dt*s.staminaRecovery);
      if(this.forcePrototype&&isExhausted(c))c.exhaustedAt??=this.time;
      let desired=swimmingCourse(c,s,this.time,this.map,ship,hooked);
      if(c.serpentine&&!c.breach&&distance<45)desired=Math.atan2(ship.y-c.y,ship.x-c.x)+(distance<18?1.3:0);
      if(encounter&&encounter.phase!=='hidden')desired=encounter.rigged&&distance<16?Math.atan2(c.y-ship.y,c.x-ship.x)+.85:Math.atan2((engaged?ship.y:encounter.anchor.y)-c.y,(engaged?ship.x:encounter.anchor.x)-c.x);
      if(encounter&&!engaged)c.attackAt=null;
      if(encounter?.rigged)c.attackAt=null;
      if(!c.serpentine&&!encounter?.rigged&&(encounter?engaged:hooked)&&s.attack&&ratio>.12&&distance<s.attack.range+8&&this.time>c.nextAttack&&c.attackAt===null){c.attackAt=this.time+s.attack.telegraph;c.attackPoint={x:ship.x,y:ship.y};this.emit('attack-warning',{creatureId:c.id,attack:s.behavior});}
      if(!c.serpentine&&c.attackAt!==null){desired=Math.atan2(c.attackPoint.y-c.y,c.attackPoint.x-c.x);if(this.time>=c.attackAt){
        if(Math.hypot(c.x-ship.x,c.y-ship.y)<s.attack.range){this.audio.add(this,CREATURE_AUDIO[c.speciesId]?.attack??'creature.attack',c,{sourceId:c.id});this.damageShip(s.attack.damage);this.effect(s.behavior==='jet'?'splash':'explosion',ship.x,ship.y,'azure',1);
          for(const a of this.crew)if(!a.dead&&Math.hypot(this.heroRuntime.point(a).x-c.x,this.heroRuntime.point(a).y-c.y,this.heroRuntime.point(a).z-c.z)<s.attack.range){this.damageActor(a,Math.min(35,s.attack.damage*.2),'creature');this.knockbackActor(a,{x:Math.cos(c.heading)*3,y:Math.sin(c.heading)*3});}
          if(s.behavior==='kraken'||s.behavior==='grip'){ship.vx*=.7;ship.vy*=.7;}
          if(s.behavior==='coil'){ship.vx+=(c.x-ship.x)*.15;ship.vy+=(c.y-ship.y)*.15;}
          if(s.behavior==='jet')c.inkUntil=this.time+4;
        }
        c.nextAttack=this.time+s.attack.cooldown;c.attackAt=null;
      }}
      applySwimmingForces(c,s,desired,this.environment.sample(c).current,ratio,hooked||engaged,burst,loads.get(c.id),dt);
      if(this.forcePrototype&&net)c.state='trapped';else if((this.forcePrototype?isExhausted(c):c.stamina<=c.maxStamina*.1)&&hooked)c.state='exhausted';else if(hooked)c.state='hooked';
    }
  }
  collisionSubsteps(dt){return this.coast?.substeps(dt)??0;}
  resolveShipCollision(){this.coast?.resolve();}
  integrateAdditionalBodies(dt,loads){for(const c of this.additionalBodies()){if(this.forcePrototype&&c.breach?.phase==='leaping'){this.aftermath.carry(c,dt);continue;}integrateLoad(c,loads.get(c.id),dt);c.x=clamp(c.x+c.vx*dt,10,this.map.width-10);c.y=clamp(c.y+c.vy*dt,10,this.map.height-10);c.heading=angleDelta(c.heading+c.turnRate*dt);if(!c.summon&&c.escapeAt===undefined&&!c.serpentine&&!this.aftermath.depth(c,dt)&&!this.prototype?.depth(c,speciesById(c.speciesId),dt,loads.get(c.id)))stepVertical(c,speciesById(c.speciesId),this.time,dt,this.krakens.get(c.id));this.aftermath.carry(c,dt);}this.sternNets.integrate(dt,loads);}
  damageShip(amount){const s=this.ships[0];if(this.phase!=='live')return;s.hp=Math.max(0,s.hp-amount);s.lastDamage=this.time;if(!s.hp){this.sternNets.close(s);s.phase='sinking';s.sinking=0;for(const a of this.crew)if(!a.krakenMotion)this.overboard(a,s,'ship-sunk');this.finish('sunk');}}
  secureStep(dt){
    const ship=this.ships[0];
    for(const t of this.cables.filter(t=>!t.tow)){const c=this.creatures.find(c=>c.id===t.targetId);if(!c)continue;const small=c.length<=5;t.captureReason=captureEligibility(ship,c,t,small?this.cargo.length:new Set(this.cables.filter(c=>c.tow).map(c=>c.targetId)).size,small?(ship.classId==='galleon'?10:6):(ship.classId==='galleon'?3:2));t.secureProgress=0;
      const bot=this.crew.find(a=>a.bot&&a.stationId===t.weaponId&&equippedUtility(a)==='net');if(small&&bot&&!t.captureReason&&(bot.abilities?.netCharges??MAX_NET_CHARGES)>0&&this.time>=(bot.nextNetAt??0)){bot.abilities??={innateAt:0,cardAt:0,netCharges:MAX_NET_CHARGES,buffs:[]};bot.abilities.netCharges--;bot.nextNetAt=this.time+3;this.captureWithNet(bot,c);}}
  }
  captureWithNet(actor,c){
    if(c.length>5)return false;
    const ship=(this.allShips??this.ships).find(s=>s.team===actor.team);if(!ship||ship.phase!=='sailing'||!krakenBodyExposed(c)||captureGate(c)||c.claimedBy&&c.claimedBy!==actor.team)return false;
    if(this.allShips&&this.ships.length>1)return this.withShip(ship,()=>this.captureWithNet(actor,c),{cables:true});
    const lines=this.cables.filter(t=>t.targetId===c.id);
    if(c.length>3&&!lines.length)return false;
    const quality=actor.netQuality??'basic',power=NETS[quality]??NETS.basic;
    const mount={x:-(shipClass(ship).length+1)/2,y:0},base=lines[0]??{mount,anchor:{x:0,y:0}};
    const occupied=this.cargo.length,capacity=ship.classId==='galleon'?10:6;
    if(c.length>3&&captureEligibility(ship,c,base,occupied,capacity))return false;
    if(occupied>=capacity)return false;
    const nets=[...lines.filter(t=>t.netQuality).map(t=>NETS[t.netQuality]),power];
    if(this.random()>=captureChance(c,nets)){this.emit('capture-failed',{creatureId:c.id,team:actor.team});return false;}
    c.claimedBy=actor.team;c.state='cargo';c.attackAt=null;c.securedAt=this.time;
    const entry={creatureId:c.id,speciesId:c.speciesId,name:c.name,hp:c.hp,value:catchValue(c),length:c.length};
    this.prototype?.recover(c,ship);this.cargo.push(entry);this.cables=this.cables.filter(t=>t.targetId!==c.id);
    this.emit('secured',entry);return true;
  }
  escapeCapture(c){
    if(c.escapeAt!==undefined)return;c.escapeAt=this.time;c.state='escaping';c.attackAt=null;c.securedAt=null;c.escapeHeading=Math.atan2(c.y-this.ships[0].y,c.x-this.ships[0].x);const encounter=this.krakens.get(c.id);if(encounter)this.krakens.end(encounter,this.time);this.krakens.delete(c.id);this.emit('catch-lost',{creatureId:c.id});
  }
  stepCaptureEscapes(dt){for(const c of this.creatures)if(c.escapeAt!==undefined){c.z-=4*dt;c.x+=Math.cos(c.escapeHeading)*c.maxSpeed*dt;c.y+=Math.sin(c.escapeHeading)*c.maxSpeed*dt;if(this.time-c.escapeAt>=8){c.state='lost';this.krakens.delete(c.id);}}this.creatures=this.creatures.filter(c=>c.escapeAt===undefined||this.time-c.escapeAt<8);}
  finish(reason='timeout'){
    if(this.phase==='finished')return this.result;
    if(reason==='sunk'&&this.phase==='live'){this.beginSinkingAftermath();return null;}
    if(reason!=='cancelled'&&this.phase==='aftermath'&&this.sinkingAftermath.elapsed<10-1e-7)return null;
    this.krakens.close(this.time);this.leviathans.close(this.creatures);this.krakenPlayers.close();
    for(const s of this.ships)this.sternNets.close(s);
    const catches=this.forcePrototype?this.prototype.banked(this.ships[0].team):['sunk','cancelled'].includes(reason)?[]:[...this.cargo,...this.creatures.filter(c=>c.state==='secured'&&this.cables.some(t=>t.tow&&t.targetId===c.id)).map(c=>({creatureId:c.id,speciesId:c.speciesId,name:c.name,hp:c.hp,value:catchValue(c)}))];
    this.result={id:this.id,reason,duration:this.time,catches,value:catches.reduce((n,c)=>n+c.value,0),participants:[...this.participants]};
    if(reason==='sunk'){this.cargo=[];this.cables=[];for(const c of this.creatures)if(c.state==='secured')c.state='lost';}
    this.phase='finished';for(const a of this.crew)this.releaseActor(a);this.projectiles=[];this.emit('voyage-ended',{reason,value:this.result.value});return this.result;
  }
  releaseCatch(creatureId){
    if(this.phase!=='live')throw Error('Catches can only be released during the voyage.');
    const c=this.creatures.find(c=>c.id===creatureId&&['cargo','secured'].includes(c.state));
    if(!c)throw Error('That catch is no longer aboard.');
    this.cargo=this.cargo.filter(item=>item.creatureId!==c.id);this.cables=this.cables.filter(t=>t.targetId!==c.id);
    const ship=this.ships[0],p=localToWorld(ship,{x:0,y:5+c.length/2});
    if(c.state==='cargo'){c.x=p.x;c.y=p.y;c.vx=ship.vx;c.vy=ship.vy;}
    c.state='escaping';c.stamina=Math.max(c.stamina,c.maxStamina*.2);c.attackAt=null;c.securedAt=null;this.krakens.resume(c,this.time);this.emit('catch-released',{creatureId:c.id});
  }
  step(dt){
    if(!Number.isFinite(dt)||dt<=0)return;dt=Math.min(dt,.1);
    if(this.phase==='aftermath'){if(this.stepSinkingAftermath(dt))this.finish('sunk');return;}
    if(this.phase==='finished'){this.stepEncounters(dt);if(this.ships[0].phase==='sinking'){this.ships[0].sinking=Math.min(9,this.ships[0].sinking+dt);}this.stepBodies(dt,false);return;}
    if(this.phase!=='live')return;dt=Math.min(dt,600-this.time);this.time+=dt;this.environment.advance(dt);this.stepBodies(dt);
    for(const fx of this.effects)fx.age+=dt;this.effects=this.effects.filter(f=>f.age<f.life);
    const ship=this.ships[0],controls=new Map(this.crew.map(a=>[a.id,this.crewStep(a,ship,dt)]));let turn=0,brake=false;
    const helm=this.crew.find(a=>a.stationId==='helm'&&!a.dead);
    if(helm){const input=controls.get(helm.id),order=this.orders[helm.id];if(helm.bot&&order?.job==='sail'){const distance=Math.hypot(order.x-ship.x,order.y-ship.y);turn=clamp(angleDelta(Math.atan2(order.y-ship.y,order.x-ship.x)-ship.heading)*2,-1,1);ship.throttle=distance>8?.8:0;brake=distance<8;}else{ship.throttle=clamp(ship.throttle+input.forward*dt*.6,-.25,1);turn=input.turn;}}
    for(const sail of ship.sails){const a=this.crew.find(a=>a.stationId===sail.id);if(a){const input=controls.get(a.id);if(a.bot||input.autoTrim){const wind=this.environment.sample(ship).wind;sail.trim=clamp(angleDelta(Math.atan2(wind.y,wind.x)-ship.heading-Math.PI/2),-1.4,1.4);}else{setSailDeployment(sail,sail.deployment+input.sails*dt*.45);sail.trim=clamp(sail.trim+input.trim*dt*.8,-1.4,1.4);}}}summarizeSails(ship);
    for(const w of ship.harpoons){const a=this.crew.find(a=>a.stationId===w.id&&!a.dead);w.reloading=false;if(!a)continue;const input=controls.get(a.id),base=w.rotation??(w.side==='port'?-Math.PI/4:Math.PI/4);aimWeapon(this,ship,w,'harpoon',input,1.4,42);a.facing=ship.heading+base+w.yaw;this.reloadWeapon(ship,w,a,dt,input.reload);if(input.fire&&!input.reload)this.fireHarpoon(ship,w,a);}
    stepArtillery(this,ship,this.crew,controls,dt);
    ship.supplies=Math.min(100,ship.supplies+dt*1.2);
    this.prototype?.control(dt);this.sternNets.control(dt);ship.rudderAngle=turn*.55;this.integrateFleet(dt,new Map([[ship.id,{turn,brake}]]));this.stepLeviathans(dt);if(this.phase!=='live')return;
    this.stepFishingProjectiles(dt);
    this.sternNets.land();this.secureStep(dt);this.stepEncounters(dt);if(this.time>=600-1e-8)this.finish('timeout');
  }
  krakenCrew(crew){return crew.map(a=>{const grip=this.krakens.heldPlayer(a.id,this.time);return {...a,z:a.krakenMotion?.z??a.z,krakenMotion:a.krakenMotion?structuredClone(a.krakenMotion):null,krakenGrab:grip?{armId:grip.id,until:grip.holdUntil}:null};});}
  snapshot(options){const base=super.snapshot(options);if(this.coast)base.map=options?.immutableMetadata?snapshotMetadata(this.map,0,structuredClone):structuredClone(this.map);return {...base,ships:this.sternNets.snapshot(base.ships,options),crew:this.krakenCrew(base.crew),mode:'fishing',forcePrototype:this.forcePrototype,phase:this.phase,id:this.id,loadout:{...this.loadout,rigStock:{...this.loadout.rigStock}},zones:ZONES,remaining:Math.max(0,600-this.time),creatures:this.creatures.filter(krakenBodyExposed).map(c=>({...c,feeding:c.feeding?{...c.feeding}:null,...(c.fight?{fight:{...c.fight}}:{}),centerOfMass:{...c.centerOfMass},...(c.serpentine?{bodyPath:structuredClone(c.bodyPath),breach:structuredClone(c.breach)}:{})})),encounters:this.krakens.snapshot(),cables:structuredClone(this.cables),cargo:structuredClone(this.cargo),orders:structuredClone(this.orders),result:this.result?structuredClone(this.result):null,tethers:[]};}
}
