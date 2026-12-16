import {tetherTarget,tetherEnd,harpoonMount,harpoonAnchor,harpoonTerrainHit} from './harpoon-tether.mjs';
import {CoastalWorld,coastalSpawns} from './coastal-map.mjs';
import {coastalSegmentHit} from './coastal-geometry.mjs';
import {harpoonTension,HARPOON_FORCE_LIMIT} from './harpoon-load.mjs';
import {fireArtillery} from './mounted-artillery.mjs';
import { shipClass } from './ship-classes.mjs';
/** Authoritative, renderer-independent Ship Wars simulation. Units: metres, radians, seconds. */
import { COLLISION, hullGeometry, resolveHullCollision, collisionSubsteps } from './ship-collision.mjs';
import { canReachObject } from './interaction.mjs';
import { seabedLevel } from './ship-hardware.mjs';
import { addForceAtPoint, pointVelocity } from './rigid-body.mjs';
import { setSailDeployment, summarizeSails } from './sail-rigging.mjs';
import { initializeComponents, damageComponent, repairShip, advancePiercing, componentOperational, stationOperational, componentCentre, damageWorldPoint,crewElevation } from './component-damage.mjs';
import { deckContains } from './deck-geometry.mjs';
import { heroById } from './heroes.mjs';
import {aimWeapon,projectileLaunch,seaHeight} from './weapon-ballistics.mjs';
import {projectileEnvironment,projectileWaterEntry,shipProjectileHit,deckProjectileHit} from './projectile-contact.mjs';
import {advanceBallistic} from './ballistics.mjs';
import {stepFlooding,breakDeck} from './deck-damage.mjs';
import {MORTAR} from './weapon-profile.mjs';
import {BattleMarineLife,marineBodyHit} from './marine-life.mjs';
import {enemyForRole,crewBody} from './ghost-crew.mjs';
import {NatureCall} from './nature-call.mjs';

import { NavalWorld, TUNING, ROLE_NAMES, clamp, angleDelta, objectById, localToWorld, worldToLocal, segmentHullHit, makeShip, createCaravelBlueprint } from './naval-core.mjs';
export { MODE, OCEAN, ROLES, ROLE_NAMES, TEAM_NAMES, TUNING, TAU, clamp, angleDelta, finite, SHIP_OBJECTS, deckHeight, shipObjects, objectById, nearbyObject, localToWorld, worldToLocal, crewLife, sanitizeInput, segmentHullHit, createCaravelBlueprint, applyShipLayout, makeShip } from './naval-core.mjs';

export class ShipWarsMatch extends NavalWorld {
  constructor(options = {}) { super(options);if(options.coastalMap){this.coast=new CoastalWorld(this,options.coastalMap,{spawnShips:false});this.coastSpawns=coastalSpawns(this.coast.profile,this.ships.length);this.ships.forEach((s,i)=>Object.assign(s,this.coastSpawns[i]));} for (const ship of this.ships) initializeComponents(ship, createCaravelBlueprint(ship));this.marine=new BattleMarineLife(this,options.seed??this.map.seed);this.creatures=this.marine.creatures;this.natureCall=new NatureCall(this);this.syncBotEnemies(); }
  input(playerId,value,sequence) {
    const accepted=super.input(playerId,value,sequence);
    if(accepted)this.natureCall.receive(this.crew.find(a => a.playerId===playerId));
    return accepted;
  }
  finish(winner) { super.finish(winner);this.natureCall.clear(); }
  syncBotEnemies() {
    const humanTeams=new Set(this.crew.filter(a=>!a.bot).map(a=>a.team));
    for(const actor of this.crew) {
      const enemy=this.bots&&actor.bot&&!humanTeams.has(actor.team)?enemyForRole(actor.role):null;
      if(enemy){actor.enemyType=enemy.id;actor.name=enemy.name;}
      else {if(actor.bot&&actor.enemyType)actor.name=ROLE_NAMES[actor.role];actor.enemyType=null;}
    }
  }
  join(playerId,options){const actor=super.join(playerId,options);this.syncBotEnemies();return actor;}
  leave(playerId){super.leave(playerId);this.syncBotEnemies();}
  additionalBodies(){return this.marine.alive();}
  addAdditionalForces(dt,loads){this.marine.forces(dt,loads);this.krakens.applyHolds(this.ships,loads,this.time);}
  integrateAdditionalBodies(dt,loads){this.marine.integrate(dt,loads);}
  snapshot(options){const state=super.snapshot(options);return {...state,encounters:this.krakens.snapshot(),crew:state.crew.map(a=>({...a,natureCall:{readyAt:this.natureCall.readyAt(this.crew.find(c=>c.id===a.id))}})),creatures:this.creatures.map(c=>({id:c.id,speciesId:c.speciesId,x:c.x,y:c.y,z:c.z,vx:c.vx,vy:c.vy,vz:c.vz,heading:c.heading,length:c.length,width:c.width,hp:c.hp,maxHp:c.maxHp,swimPhase:c.swimPhase,swimSeed:c.swimSeed,state:c.state,predator:c.predator,riggedKraken:c.riggedKraken,bodyLength:c.bodyLength,bodyWidth:c.bodyWidth,serpentine:c.serpentine,pathEpoch:c.pathEpoch,bodyPath:c.bodyPath?structuredClone(c.bodyPath):undefined,breach:c.breach?structuredClone(c.breach):null,lastBreachImpact:c.lastBreachImpact?{...c.lastBreachImpact}:null,summon:c.summon?{ownerId:c.summon.ownerId,team:c.summon.team,form:c.summon.form,phase:c.summon.phase,phaseAt:c.summon.phaseAt,activeAt:c.summon.activeAt,expiresAt:c.summon.expiresAt}:undefined,feeding:c.feeding?{...c.feeding}:null,attackAt:c.attackAt,targetId:c.targetId,attackPoint:c.attackPoint?{...c.attackPoint}:undefined}))};}
  objectForDamage(id, ship) { return objectById(id, ship); }
  deckForDamage(point, ship) { return deckContains(point, ship); }
  damageComponent(ship, id, amount, team, point, direction) { return damageComponent(this, ship, id, amount, team, point, direction); }
  repairShip(ship, dt, actor, target) { return repairShip(this, ship, dt, actor, target); }
  cannonExplosion(point, attackingTeam, direction = { x: 1, y: 0 }, profile = null, directCreature = null) {
    if (this.phase !== 'live') return;
    const radius=profile?.blastRadius??TUNING.blastRadius,damage=profile?.damage??90;
    this.effect('explosion', point.x, point.y, attackingTeam, 1);
    this.effects.at(-1).z=point.z??0;
    for (const ship of this.ships) if (ship.team !== attackingTeam && ship.phase === 'sailing') {
      for (const component of ship.components) {
        const centre = damageWorldPoint(ship, componentCentre(ship, component));
        const distance = Math.hypot(centre.x - point.x, centre.y - point.y, component.z+((component.minZ??0)+(component.maxZ??0))/2+seaHeight(this,ship)-(point.z??0));
        if (distance < radius) this.damageComponent(ship, component.id, damage * (1 - distance / radius), attackingTeam, centre, direction);
      }
    }
    for (const actor of this.crew) {
      if (actor.water || actor.dead) continue;
      const ship = this.ships.find(s => s.team === actor.team), position = actor.worldPosition||actor.flight?this.heroRuntime.point(actor):{...localToWorld(ship,actor.local),z:crewElevation(ship,actor)+seaHeight(this,ship)};
      const dx = position.x - point.x, dy = position.y - point.y, distance = Math.hypot(dx, dy, position.z+crewBody(actor).height/2-(point.z??0));
      if (distance >= radius) continue;
      const strength = 1 - distance / radius, fallback = Math.hypot(direction.x, direction.y) || 1;
      const nx = distance > .001 ? dx / distance : direction.x / fallback, ny = distance > .001 ? dy / distance : direction.y / fallback;
      const impulse = TUNING.blastKnockback * strength * heroById(actor.heroId).knockback;
      this.knockbackActor(actor,{x:nx*impulse,y:ny*impulse},.8*strength);
      this.damageActor(actor, (profile?damage:TUNING.blastDamage) * strength, attackingTeam);
    }
    for(const creature of this.marine?.alive()??[]){const distance=Math.hypot(creature.x-point.x,creature.y-point.y,creature.z-(point.z??0));if(creature===directCreature||distance<radius)this.marine.hit(creature,creature===directCreature?damage:damage*(1-distance/radius));}
  }
  stepSinking(ship, dt, respawn = true) {
    ship.sinking = Math.min(TUNING.respawnSeconds, ship.sinking + dt);
    ship.vx *= Math.exp(-dt); ship.vy *= Math.exp(-dt);
    if (respawn && ship.sinking >= TUNING.respawnSeconds - 1e-8) {
      const revision = ship.hardwareRevision + 1, reset = makeShip(ship.team, this.bots, ship.layout ? { layout: ship.layout, revision: ship.equipmentRevision } : null), offset = ship.team === 'azure' ? -1 : 1;
      Object.assign(ship, reset, { hardwareRevision: revision, x: this.map.width / 2 + offset * 35, y: this.map.height / 2 + offset * 14 });
      if(this.coast)Object.assign(ship,this.coastSpawns[this.ships.indexOf(ship)]);
      ship.components = null; initializeComponents(ship, createCaravelBlueprint(ship));
      for (const actor of this.crew.filter(c => c.team === ship.team)) this.respawnActor(actor);
      this.emit('respawn', { team: ship.team });
    }
  }
  mortarExplosion(point,team,direction,directCreature){
    this.cannonExplosion(point,team,direction,MORTAR,directCreature);
    for(const ship of this.ships)breakDeck(this,ship,point,team);
  }
  fireMortar(ship,weapon,actor){return fireArtillery(this,ship,weapon,actor,'mortar');}
  fireCannon(ship,weapon,actor){return fireArtillery(this,ship,weapon,actor,'cannon');}
  fireHarpoon(ship, weapon, actor) {
    const object = objectById(weapon.id, ship);
    if (!actor || actor.dead || this.phase !== 'live' || actor.team !== ship.team || actor.stationId !== weapon.id || !weapon.loaded || ship.phase !== 'sailing'
      || !canReachObject(actor, object) || !componentOperational(ship, weapon.id, 'harpoon')
      || this.tethers.some(t => t.team === ship.team && t.weaponId === weapon.id) || this.projectiles.length >= 120) return false;
    weapon.loaded = false; weapon.reloadProgress = 0; weapon.cooldown = TUNING.harpoonReload * heroById(actor.heroId).reloadTime;
    this.projectiles.push({id:`harpoon-${++this.serial}`,kind:'harpoon',weaponId:weapon.id,team:ship.team,material:weapon.material??'rope',...projectileLaunch(this,ship,weapon,'harpoon',actor.input),damage:15});
    this.emit('harpoon', {team:ship.team,weaponId:weapon.id,actor:actor.id,x:this.projectiles.at(-1).x,y:this.projectiles.at(-1).y,z:this.projectiles.at(-1).z}); return true;
  }
  attachHarpoon(shell,target,point,targetKind='ship') {
    if(this.tethers.some(t=>t.team===shell.team&&t.weaponId===shell.weaponId))return false;
    const ship=this.ships.find(s=>s.team===shell.team),mount=ship&&harpoonMount(ship,shell.weaponId);
    if(!mount)return false;
    const material=ship.harpoons.find(w=>w.id===shell.weaponId)?.material??'rope';
    this.tethers.push({id:'rope-'+ ++this.serial,team:shell.team,weaponId:shell.weaponId,targetId:target.id,targetKind,material,breakForce:ship.campaignBoat?(material==='chain'?360:120):undefined,anchor:harpoonAnchor(target,point),length:Math.hypot(point.x-mount.x,point.y-mount.y),reeling:false});
    this.emit('tether',{team:shell.team,targetId:target.id,targetKind,weaponId:shell.weaponId});return true;
  }
  stepTethers(dt, loads) {
    this.tethers = this.tethers.filter(tether => {
      const ship = this.ships.find(s => s.team === tether.team), target = tetherTarget(this,tether);
      const actor = this.crew.find(c => c.team === ship?.team && c.stationId === tether.weaponId), input = actor && this.time - actor.inputTime < .65 ? actor.input : {};
      if(input.cut&&ship){this.audio.add(this,'harpoon.cut',ship,{sourceId:ship.id+':'+tether.weaponId});return false;}
      if (!ship || !target || ship.phase !== 'sailing' || (tether.targetKind==='creature'&&target.hp<=0)) return false;
      const a = harpoonMount(ship,tether.weaponId), b = tetherEnd(target,tether);if(!a)return false;
      const dx = b.x - a.x, dy = b.y - a.y, distance = Math.hypot(dx, dy);
      if (distance > TUNING.harpoonRange) return false;
      tether.reeling = input.reel === true;
      if (tether.reeling) tether.length = Math.max(2, tether.length - dt * 1.8);
      const rawTension=harpoonTension(distance,tether.length);
      if(tether.breakForce&&rawTension>tether.breakForce){this.emit('harpoon-line-broken',{team:tether.team,weaponId:tether.weaponId,material:tether.material});return false;}
      const tension = Math.min(HARPOON_FORCE_LIMIT, rawTension);tether.tension=tension;tether.breakingForce=tether.breakForce??HARPOON_FORCE_LIMIT;
      if (distance > .01) {
        const force = { x: dx / distance * tension, y: dy / distance * tension };
        addForceAtPoint(loads.get(ship.id), ship, force, a);
        if(tether.targetKind!=='terrain'&&loads.has(target.id))addForceAtPoint(loads.get(target.id), target, { x: -force.x, y: -force.y }, b);
      }
      return true;
    });
  }
  sinkShip(ship, impact = null) {
    if (ship.phase === 'sinking') return;
    ship.hp = 0; ship.phase = 'sinking'; ship.sinking = 0;
    const cls = shipClass(ship), point = impact ?? ship.lastImpact;
    const local = point && Number.isFinite(point.x) && Number.isFinite(point.y) ? worldToLocal(ship, point) : { x: cls.length * .3, y: -cls.beam * .35 };
    const vertices = hullGeometry(ship).polygons.flat(), margin = COLLISION.separation * 2;
    // The original projectile envelope and actual pointed gunwales must both
    // fit: a real bow contact can extend beyond the old class-size estimate.
    const minX = Math.min(-cls.length / 2 - 1, ...vertices.map(p => p.x - margin)), maxX = Math.max(cls.length / 2 + 1, ...vertices.map(p => p.x + margin));
    const minY = Math.min(-cls.beam / 2 - 1, ...vertices.map(p => p.y - margin)), maxY = Math.max(cls.beam / 2 + 1, ...vertices.map(p => p.y + margin));
    ship.loss = { impact: { x: clamp(local.x, minX, maxX), y: clamp(local.y, minY, maxY), z: .6 },
      seabed: seabedLevel(ship, this.map.seed), velocity: { x: ship.vx, y: ship.vy }, turnRate: ship.turnRate };
    this.closeRefit(ship);
    for (const actor of this.crew.filter(c => c.team === ship.team)) this.overboard(actor, ship, 'ship-sunk');
    this.anchors.states = this.anchors.states.filter(a => a.shipId !== ship.id);
    this.anchors.forces?.delete(ship.id); this.anchors.torques?.delete(ship.id);
    this.tethers = this.tethers.filter(t => t.team !== ship.team && t.targetId !== ship.id);
    const breach = localToWorld(ship, ship.loss.impact);
    this.effect('sink', breach.x, breach.y, ship.team, 4);
  }
  damage(ship, amount, attackingTeam, impact = null) {
    this.damageHulls([{ ship, amount, attackingTeam, impact }]);
  }
  damageHulls(hits) {
    if (this.phase !== 'live') return;
    const valid = hits.filter(({ ship, amount, attackingTeam }) => ship.phase === 'sailing' && Number.isFinite(amount) && amount > 0 && attackingTeam !== ship.team);
    for (const { ship, amount, impact } of valid) {
      ship.hp = Math.max(0, ship.hp - amount); ship.lastDamage = this.time;
      if (impact && Number.isFinite(impact.x) && Number.isFinite(impact.y)) ship.lastImpact = { x: impact.x, y: impact.y };
    }
    for (const { ship, attackingTeam, impact } of valid) if (ship.hp === 0 && ship.phase === 'sailing') {
      this.sinkShip(ship, impact);
      const scorer = this.teams.includes(attackingTeam)?attackingTeam:this.teams.find(t => t !== ship.team);
      this.score[scorer]++; this.emit('sunk', { team: ship.team, scorer });
    }
    const winners = this.teams.filter(team => this.score[team] >= TUNING.pointsToWin);
    if (winners.length) this.finish(winners.length > 1 ? 'draw' : winners[0]);
  }
  finish(winner,{immediate=false}={}) {
    if (this.phase === 'finished') return;
    if(!immediate&&this.phase==='aftermath'&&this.sinkingAftermath.elapsed<10-1e-7)return;
    // A timeout defeat has the same loss animation, without awarding an extra sink.
    if (winner !== 'draw') this.sinkShip(this.ships.find(ship => ship.team !== winner));
    for (const ship of this.ships) this.closeRefit(ship);
    for (const actor of this.crew) this.releaseActor(actor);
    this.projectiles = []; this.tethers = [];
    if(!immediate&&this.phase!=='aftermath'&&this.ships.some(s=>s.phase==='sinking')){this.winner=winner;this.beginSinkingAftermath();return;}
    this.phase = 'finished'; this.winner = winner; this.emit('victory', { winner });
  }
  step(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    dt = Math.min(dt, .1);
    if(this.phase==='aftermath'){if(this.stepSinkingAftermath(dt))this.finish(this.winner);return;}
    for (const fx of this.effects) fx.age += dt;
    this.effects = this.effects.filter(fx => fx.age < fx.life);
    if (this.phase !== 'live') {
      this.natureCall.clear();
      for (const ship of this.ships) if (ship.phase === 'sinking') this.stepSinking(ship, dt, false);
      this.stepBodies(dt, false);
      return;
    }
    this.time += dt; this.environment.advance(dt);
    this.natureCall.step(dt);
    this.damageShapeSerial=(this.damageShapeSerial??0)+1;
    this.damageTickDuration=dt;this.damagePreviousCrew=new Map(this.crew.map(actor=>[actor.id,{...actor.local,world:this.heroRuntime.point(actor)}]));
    this.stepBodies(dt);
    const physicsControls = new Map();
    for (const ship of this.ships) {
      if (ship.phase === 'sailing' && ship.damageLayoutRevision !== ship.hardwareRevision) initializeComponents(ship, createCaravelBlueprint(ship));
      for (const side of ['port', 'starboard']) ship.cooldown[side] = Math.max(0, ship.cooldown[side] - dt);
      for (const weapon of [...ship.cannons, ...ship.harpoons]) weapon.reloading = false;
      if (ship.phase === 'sinking') {
        this.stepSinking(ship, dt);
        continue;
      }
      const other = this.opponentForShip?.(ship) ?? this.ships.find(s => s !== ship), crew = this.crew.filter(c => c.team === ship.team);
      stepFlooding(this,ship,dt);
      const controls = new Map(crew.map(actor => [actor.id, this.crewStep(actor, ship, dt)]));
      if (ship.refit && this.time >= ship.refit.expires) this.closeRefit(ship);
      const helmActor = crew.find(c => c.stationId === 'helm'), helm = helmActor ? controls.get(helmActor.id) : null;
      let turn = 0, brake = false;
      if (helmActor && !helmActor.bot) {
        ship.throttle = clamp(ship.throttle + helm.forward * dt * .6, -.25, 1); turn = helm.turn;
      } else if (helmActor?.bot && this.bots) {
        const dx = other.x - ship.x, dy = other.y - ship.y, distance = Math.hypot(dx, dy);
        const target = Math.atan2(dy, dx) + (distance < 38 ? 1.25 : .1);
        turn = clamp(angleDelta(target - ship.heading) * 1.5, -1, 1);
        ship.throttle = distance < 21 ? .18 : distance > 55 ? .9 : .48;
      }
      if (helmActor) helmActor.facing = ship.heading;
      for (const sail of ship.sails) {
        const riggerActor = crew.find(c => c.stationId === sail.id), rigger = riggerActor ? controls.get(riggerActor.id) : null;
        if (!riggerActor || ship.refit || !stationOperational(ship, sail.id, 'rigging')) continue;
        if (!riggerActor.bot && !rigger.autoTrim) {
          setSailDeployment(sail, sail.deployment + rigger.sails * dt * .45);
          sail.trim = clamp(sail.trim + rigger.trim * dt * .8, -1.4, 1.4);
        } else if (riggerActor.bot && this.bots || rigger?.autoTrim) {
          const mount = localToWorld(ship, sail), field = this.environment.sample(mount), velocity = pointVelocity(ship, mount);
          const desired = angleDelta(Math.atan2(field.wind.y - velocity.y, field.wind.x - velocity.x) - ship.heading - (sail.rotation ?? 0) - Math.PI / 2);
          const trim = desired > Math.PI / 2 ? desired - Math.PI : desired < -Math.PI / 2 ? desired + Math.PI : desired;
          sail.trim = clamp(sail.trim + clamp(trim - sail.trim, -dt, dt), -1.4, 1.4);
        }
      }
      summarizeSails(ship);
      for (const cannon of ship.cannons) {
        const gunnerActor = crew.find(c => c.stationId === cannon.id);
        if (!gunnerActor || !componentOperational(ship, cannon.id, 'cannon')) continue;
        const gunner = controls.get(gunnerActor.id), base = cannon.rotation ?? (cannon.side === 'port' ? -Math.PI / 2 : Math.PI / 2);
        let aim = null;
        if (!gunnerActor.bot && gunner.aimX !== null && gunner.aimY !== null) aim = { x: gunner.aimX, y: gunner.aimY };
        else if (gunnerActor.bot && this.bots) aim = other;
        const muzzle = localToWorld(ship, cannon);
        if (aim) aimWeapon(this,ship,cannon,'cannon',{aimX:aim.x,aimY:aim.y,aimZ:gunnerActor.bot?undefined:gunner.aimZ});
        gunnerActor.facing = ship.heading + base + cannon.yaw;
        this.reloadWeapon(ship, cannon, gunnerActor, dt, gunnerActor.bot ? this.bots : gunner.reload);
        if (!gunnerActor.bot && gunner.fire && !gunner.reload) this.fireCannon(ship, cannon, gunnerActor);
        if (gunnerActor.bot && this.bots && other.phase === 'sailing' && Math.hypot(other.x - muzzle.x, other.y - muzzle.y) < 46
          && Math.abs(angleDelta(Math.atan2(other.y - muzzle.y, other.x - muzzle.x) - ship.heading - base)) < .63) this.fireCannon(ship, cannon, gunnerActor);
      }
      for (const weapon of ship.harpoons) {
        const operator = crew.find(c => c.stationId === weapon.id); if (!operator || !componentOperational(ship, weapon.id, 'harpoon')) continue;
        const input = controls.get(operator.id), base = weapon.rotation ?? (weapon.side === 'port' ? -Math.PI / 4 : Math.PI / 4);
        aimWeapon(this,ship,weapon,'harpoon',input);
        operator.facing = ship.heading + base + weapon.yaw;
        this.reloadWeapon(ship, weapon, operator, dt, input.reload);
        if (input.fire && !input.reload) this.fireHarpoon(ship, weapon, operator);
      }
      for(const weapon of ship.mortars??[]){
        const operator=crew.find(c=>c.stationId===weapon.id);if(!operator)continue;
        const input=controls.get(operator.id),aim=operator.bot?{aimX:other.x,aimY:other.y}:input;
        aimWeapon(this,ship,weapon,'mortar',aim);operator.facing=ship.heading+(weapon.rotation??0)+weapon.yaw;
        this.reloadWeapon(ship,weapon,operator,dt,operator.bot?this.bots:input.reload);
        if(operator.bot&&this.bots&&Math.hypot(other.x-ship.x,other.y-ship.y)<=MORTAR.range||!operator.bot&&input.fire&&!input.reload)this.fireMortar(ship,weapon,operator);
      }
      ship.supplies = Math.min(100, ship.supplies + dt * 1.2);
      for (const side of ['port', 'starboard']) ship.cooldown[side] = Math.min(...ship.cannons.filter(c => c.side === side).map(c => c.cooldown));
      if (ship.refit) { turn = 0; brake = true; ship.throttle = 0; }
      if (!ship.fittings.wheel || !ship.fittings.rudder) turn = 0;
      if (!componentOperational(ship, 'helm', 'helm')) ship.throttle = 0;
      if (!componentOperational(ship, 'helm', 'helm') || !componentOperational(ship, 'rudder', 'rudder')) turn = 0;
      ship.rudderAngle += ((ship.fittings.rudder ? turn * .55 : 0) - ship.rudderAngle) * Math.min(1, dt * 5);
      physicsControls.set(ship.id, { turn, brake });
    }
    this.projectilePhysicsTime = 0;
    this.integrateFleet(dt, physicsControls);
    this.natureCall.advanceMythics(dt);
    if (this.projectilePhysicsTime < dt - 1e-9 && this.phase === 'live') this.stepWeaponProjectiles(dt - this.projectilePhysicsTime);
    if (this.time >= this.duration && this.phase === 'live') {
      const a = this.ships[0].hp, b = this.ships[1].hp;
      const [first,second]=this.teams;
      this.finish(this.score[first] !== this.score[second] ? this.score[first] > this.score[second] ? first : second : Math.abs(a - b) < 1 ? 'draw' : a > b ? first : second);
    }
  }
  stepWeaponProjectiles(dt) {
    this.damageSweepSerial=(this.damageSweepSerial??0)+1;this.damagePhysicsStep=dt;
    this.projectilePhysicsTime=(this.projectilePhysicsTime??0)+dt;
    const surviving=[];
    for(const shell of this.projectiles){
      let remaining=Math.min(dt,Math.max(0,shell.ttl-shell.age)),alive=true;
      while(remaining>1e-9&&alive&&this.phase==='live'){
        const h=Math.min(1/120,remaining);remaining-=h;
        const env=projectileEnvironment(this,shell,h),next=env.end;
        let hit=null;
        for(const ship of this.ships)if(ship.team!==shell.team&&ship.phase==='sailing'){
          const contact=shell.shotType==='piercing'?deckProjectileHit(ship,shell,next,seaHeight(this,ship)):shipProjectileHit(this,ship,shell,next);
          if(contact&&(!hit||contact.entry<hit.entry))hit=contact;
        }
        for(const creature of this.marine.alive()){if(creature.summon?.team===shell.team||shell.hitIds?.has(creature.id))continue;const t=marineBodyHit(shell,next,creature);if(t!==null&&(!hit||t<hit.entry))hit={entry:t,creature};}
        const armHit=this.krakens.projectileHit(shell,next,p=>seaHeight(this,p),arm=>this.creatures.find(c=>c.id===arm.creatureId)?.summon?.team!==shell.team&&!shell.hitIds?.has(arm.id));
        if(armHit&&(!hit||armHit.t<hit.entry))hit={entry:armHit.t,arm:armHit.arm};
        if(shell.kind==='harpoon'){const terrain=harpoonTerrainHit(this.map,shell,next);if(terrain&&(!hit||terrain.entry<hit.entry))hit=terrain;}
        else{const entry=this.land?(this.land.ray(shell,next)?.t??null):coastalSegmentHit(this.map.coast,shell,next);if(entry!==null&&(!hit||entry<hit.entry))hit={entry,coast:true};}
        const segmentTime=env.stop??env.travel,hitTime=hit?segmentTime*hit.entry:Infinity;
        if(env.water!==null&&env.water<=Math.min(hitTime,segmentTime))projectileWaterEntry(this,shell,env.water);
        const end=hit?advanceBallistic(shell,hitTime):next;
        if(shell.shotType==='piercing')advancePiercing(this,shell,end);
        if(hit){
          if(hit.coast){if(shell.kind==='mortar')this.mortarExplosion(end,shell.team,{x:shell.vx,y:shell.vy});else if(shell.shotType!=='piercing')this.cannonExplosion(end,shell.team,{x:shell.vx,y:shell.vy});alive=false;Object.assign(shell,end);shell.age+=h;continue;}
          if(hit.terrain?.kind==='coast'){alive=false;Object.assign(shell,end);shell.age+=h;continue;}
          if(hit.terrain){this.attachHarpoon(shell,hit.terrain,end,'terrain');alive=false;Object.assign(shell,end);shell.age+=h;continue;}
          if(hit.arm){
            this.krakens.hit(hit.arm.id,this.time,shell.kind==='harpoon'?5:shell.damage??90);
            if(shell.kind==='mortar')this.mortarExplosion(end,shell.team,{x:shell.vx,y:shell.vy});
            else if(shell.kind==='cannon'&&shell.shotType!=='piercing')this.cannonExplosion(end,shell.team,{x:shell.vx,y:shell.vy});
            if(shell.shotType==='piercing'){shell.hitIds??=new Set();shell.hitIds.add(hit.arm.id);Object.assign(shell,next);shell.age+=h;continue;}
            alive=false;Object.assign(shell,end);shell.age+=h;continue;
          }
          if(hit.creature){
            if(shell.kind==='mortar')this.mortarExplosion(end,shell.team,{x:shell.vx,y:shell.vy},hit.creature);
            else if(shell.kind==='cannon'&&shell.shotType!=='piercing')this.cannonExplosion(end,shell.team,{x:shell.vx,y:shell.vy},null,hit.creature);
            else this.marine.hit(hit.creature,shell.damage??90);
            if(shell.kind==='harpoon'&&hit.creature.hp>0)this.attachHarpoon(shell,hit.creature,end,'creature');
            if(shell.shotType==='piercing'){shell.hitIds??=new Set();shell.hitIds.add(hit.creature.id);advancePiercing(this,shell,next);Object.assign(shell,next);shell.age+=h;continue;}
            alive=false;Object.assign(shell,end);shell.age+=h;continue;
          }
          const target=hit.ship,point={x:end.x,y:end.y,z:end.z};
          this.effect('impact',point.x,point.y,target.team,1.3);this.effects.at(-1).z=point.z;
          if(shell.kind==='mortar')this.mortarExplosion(point,shell.team,{x:shell.vx,y:shell.vy});
          else if(shell.kind!=='harpoon'&&shell.shotType!=='piercing')this.cannonExplosion(point,shell.team,{x:shell.vx,y:shell.vy});
          if(shell.shotType!=='piercing')this.damage(target,shell.damage,shell.team,point);
          if(shell.kind==='harpoon'&&target.phase==='sailing')this.attachHarpoon(shell,target,point);
          alive=false;
        }else if(env.stop!==null){if(shell.kind==='mortar')this.mortarExplosion(end,shell.team,{x:shell.vx,y:shell.vy});alive=false;}
        Object.assign(shell,{x:end.x,y:end.y,z:end.z,vz:end.vz});shell.age+=h;
      }
      if(alive&&shell.age<shell.ttl&&this.phase==='live')surviving.push(shell);
    }
    this.projectiles=this.phase==='live'?surviving:[];
  }
  collisionSubsteps(dt) { return collisionSubsteps(this.ships, dt); }
  resolveShipCollision() {
    if (this.phase !== 'live') return;
    this.coast?.resolve();
    for (let i = 0; i < this.ships.length; i++) for (let j = i + 1; j < this.ships.length; j++) {
      const a = this.ships[i], b = this.ships[j];
      if (a.phase !== 'sailing' || b.phase !== 'sailing') continue;
      const contact = resolveHullCollision(a, b); if (!contact || contact.energyLost <= 0) continue;
      this.emit('collision', { shipA: a.id, shipB: b.id, x: contact.point.x, y: contact.point.y, energyLost: contact.energyLost,
        damageA: contact.damageA, damageB: contact.damageB, bowA: contact.protectedA, bowB: contact.protectedB });
      this.damageHulls([{ ship: a, amount: contact.damageA, attackingTeam: b.team, impact: contact.point },
        { ship: b, amount: contact.damageB, attackingTeam: a.team, impact: contact.point }]);
    }
  }

}
