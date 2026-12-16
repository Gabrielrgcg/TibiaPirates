import {isLandSurfaceId} from './land-surface-items.mjs';
import {requestBotRoute,botPlanningState,cancelBotPlanning,advanceBotPlanning} from './bot-planning.mjs';
import {failedRoute,clearFailedRoute} from './failed-route.mjs';
import {crewClaims,withCrewClaims,refreshCrewClaim} from './crew-claims.mjs';
import {crewBody} from './ghost-crew.mjs';
import {slideOnShip,shipBarriers} from './ship-barriers.mjs';
import {compactShipSnapshot} from './snapshot-codec.mjs';
import {snapshotMetadata} from './snapshot-metadata.mjs';
import {compactConstructionLayout} from './ship-construction.mjs';
import {AudioJournal,actorPoint} from './audio-journal.mjs';
import {EFFECT_CUES} from './audio-catalog.mjs';
import {CrewAftermath,beginRagdoll,bloodSnapshot} from './crew-aftermath.mjs';
import {startKnockdown,recoverKnockdown,KNOCKBACK} from './knockdown.mjs';
import {repairSites} from './repair-targets.mjs';
import {HAMMER,hammerFacing,hammerRepairSites} from './repair-hammer.mjs';
import {selectedItemSlot} from './hero-items.mjs';
import {HeroRuntime} from './hero-runtime.mjs';
import {surfaceHeight} from './land-world.mjs';
import {heroSpeed,hasBuff} from './hero-buffs.mjs';
import {MAX_NET_CHARGES,initializeHero,equippedCard,equippedUtility,validateHeroLoadout} from './hero-loadout.mjs';
import {stepCrewJob} from './crew-jobs.mjs';
import {stepHandheld} from './handheld-combat.mjs';
import {eligibleHero} from './hero-entitlements.mjs';
import { shipClass, classScale, fittingItem, layoutFittings, canonicalModel } from './ship-classes.mjs';
import { SINKING } from './sinking.mjs';
/** Authoritative, renderer-independent Ship Wars simulation. Units: metres, radians, seconds. */
import { dampRelativeSpeed, sailPressure, FLUID_SETTINGS } from '../vendor/tibiacraft/fluid-physics.mjs';
import { OceanEnvironment, OCEAN_EFFECTS } from './ocean-effects.mjs';
import { normalizeCharacter } from './tibiaweb-character.mjs';
import { deckGoal, planDeckPath, walkable } from './navigation.mjs';
import {MOTOR_THRUST} from './ship-propulsion.mjs';
import { oarStations, stepOars,stepHeldOar } from './oars.mjs';
import { hullStructure } from './hull-structure.mjs';
import { deckContains, deckElevation, deckHoleAt } from './deck-geometry.mjs';
import { stepExtraction, extractionSites } from './deck-damage.mjs';
import {MORTAR} from './weapon-profile.mjs';
import { moveOnDeck, walkingSpeed } from './crew-movement.mjs';
import { canReachObject, distanceToStation, weaponNeedsReload, interactionTarget } from './interaction.mjs';
import { defaultFittings, hardwareObjects, validateFitting, createAnchorFleet } from './ship-hardware.mjs';
import { createLoad, addForceAtPoint, pointVelocity, integrateLoad } from './rigid-body.mjs';
import { createSails, setSailDeployment, toggleSail, summarizeSails } from './sail-rigging.mjs';
import { componentOperational, stationOperational } from './component-damage.mjs';
import { heroById, heroForRole, validHeroId, DEFAULT_HERO_ID } from './heroes.mjs';
import {constructionDeck,DECK_LEVELS,SHIP_LIMITS} from './ship-construction.mjs';

export const MODE = Object.freeze({ id: 'ship-wars', name: 'Ship Wars', teamSize: 5, maxPlayers: 10, tickRate: 30 });
export const OCEAN = Object.freeze({ id: 'the-sundered-sea', name: 'The Sundered Sea', width: 768, height: 512, waterOnly: true, seed: 860 });
export const ROLES = Object.freeze(['helm', 'port', 'starboard', 'rigger', 'engineer']);
export const ROLE_NAMES = Object.freeze({ helm: 'Captain', port: 'Port gunner', starboard: 'Starboard gunner', rigger: 'Sailmaster', engineer: 'Shipwright' });
export const TEAM_NAMES = Object.freeze({ azure: 'Azure Corsairs', coral: 'Crimson Tide' });
export const TUNING = Object.freeze({ mass: 110, thrust: MOTOR_THRUST, frontalArea: 2.4, lateralArea: 7, sailArea: 8, maxHp: 1200, cannonDamage: 90, cannonSpeed: 19, cannonCooldown: 4.5, harpoonReload: 3, harpoonRange: 42, respawnSeconds: SINKING.duration, pointsToWin: 3,
  playerRespawnSeconds: 6, blastRadius: 3.6, blastDamage: 85, blastKnockback: KNOCKBACK.strongImpulse, knockbackDrag: 3 });
export const TAU = Math.PI * 2;
export const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
export const angleDelta = n => ((n + Math.PI) % TAU + TAU) % TAU - Math.PI;
export const finite = (n, lo, hi, fallback = 0) => typeof n === 'number' && Number.isFinite(n) ? clamp(n, lo, hi) : fallback;
export const SHIP_OBJECTS = Object.freeze([
  { id: 'helm', kind: 'helm', label: 'Steering wheel', x: -4.5, y: 0, z: 1.85, radius: 1.4, solid: .32, stand: { x: -4.05, y: .55 } },
  { id: 'rigging-a', kind: 'rigging', label: 'Aft sail rigging', x: -2.8, y: 0, z: .85, radius: 1.3, solid: .3, stand: { x: -2.3, y: .65 } },
  { id: 'rigging', kind: 'rigging', label: 'Main sail rigging', x: 1.4, y: 0, z: .85, radius: 1.3, solid: .3, stand: { x: 1.4, y: .75 } },
  {id:'mortar',kind:'mortar',model:'pirate-heavy-mortar',label:'Heavy mortar',x:-1,y:-.9,z:.85,radius:1.3,solid:.6,footprintSize:[.6,.6],stand:{x:-1,y:.1}},
  ...['port', 'starboard'].flatMap(side => [-2, 0, 2].map((x, n) => ({ id: `${side}-${n}`, kind: 'cannon', side, label: `${side === 'port' ? 'Port' : 'Starboard'} cannon ${n + 1}`,
    x, y: side === 'port' ? -2.15 : 2.15, z: .85, radius: 1.25, solid: .36, stand: { x, y: side === 'port' ? -1.3 : 1.3 } }))),
  ...['port', 'starboard'].map(side => ({ id: `harpoon-${side}`, kind: 'harpoon', side, label: `${side === 'port' ? 'Port' : 'Starboard'} harpoon`,
    x: 3.5, y: side === 'port' ? -1.15 : 1.15, z: .85, radius: 1.25, solid: .32, stand: { x: 3.1, y: side === 'port' ? -.55 : .55 } })),
  { id: 'anchor-port', kind: 'anchor', label: 'Rope anchor · port', material: 'rope', x: -4.5, y: -2.1, z: .85, rotation: 0, radius: 1.5, solid: .32, stand: { x: -3.85, y: -1.7 } },
  { id: 'anchor-starboard', kind: 'anchor', label: 'Chain anchor · starboard', material: 'chain', x: -4.5, y: 2.1, z: .85, rotation: 180, radius: 1.5, solid: .32, stand: { x: -3.85, y: 1.7 } },
]);
export const deckHeight = deckElevation;
const oarObjects = new WeakMap();
export const shipObjects = ship => {
  const base = hardwareObjects(ship, SHIP_OBJECTS), cached = ship && oarObjects.get(ship);
  if ((cached?.base === base && cached.netStations === ship?.netStations && cached.worldObstacles === ship?.worldObstacles) && cached.damageRevision === ship?.damageRevision && cached.deckRevision === ship?.deckRevision) return cached.objects;
  const raw = (cached?.base === base && cached.netStations === ship?.netStations && cached.worldObstacles === ship?.worldObstacles) ? cached.raw : [...base, ...oarStations(ship, base, walkable), ...(ship?.netStations??[]),...(ship?.worldObstacles??[])];
  const updated = raw.map((object,n) => {
    const destroyed = !componentOperational(ship ?? {}, object.id, object.kind);
    const unsupported = Boolean(deckHoleAt(object, ship));
    const disabled=unsupported || object.kind !== 'anchor' && !stationOperational(ship ?? {}, object.id, object.kind),
      collisionGone=object.kind === 'decoration' && destroyed,stump=destroyed && object.kind !== 'decoration',old=(cached?.base===base&&cached.netStations===ship?.netStations&&cached.worldObstacles===ship?.worldObstacles)?cached.objects[n]:null;
    return old&&old.disabled===disabled&&old.destroyed===destroyed&&old.collisionGone===collisionGone&&old.stump===stump
      ?old:{...object,disabled,destroyed,collisionGone,stump};
  });
  // HP changes update repair prompts, but only changed footprints invalidate route graphs.
  const objects=(cached?.base===base&&cached.netStations===ship?.netStations&&cached.worldObstacles===ship?.worldObstacles)&&updated.every((object,n)=>object===cached.objects[n])?cached.objects:updated;
  if (ship) oarObjects.set(ship, { base, raw, objects, netStations:ship?.netStations,worldObstacles:ship?.worldObstacles, damageRevision: ship.damageRevision,deckRevision:ship.deckRevision });
  return objects;
};
export const objectById = (id, ship) => shipObjects(ship).find(o => o.id === id);
export const nearbyObject = (actor, ship) => shipObjects(ship).filter(o => canReachObject(actor, o)).sort((a, b) => distanceToStation(actor, a) - distanceToStation(actor, b))[0] ?? null;

/** Same pivot rotation as TibiaCraft localToWorld/worldToLocal, centred on the working deck. */
export const localToWorld = (ship, p) => ({ x: ship.x + p.x * Math.cos(ship.heading) - p.y * Math.sin(ship.heading), y: ship.y + p.x * Math.sin(ship.heading) + p.y * Math.cos(ship.heading) });
export const worldToLocal = (ship, p) => ({ x: (p.x - ship.x) * Math.cos(ship.heading) + (p.y - ship.y) * Math.sin(ship.heading), y: -(p.x - ship.x) * Math.sin(ship.heading) + (p.y - ship.y) * Math.cos(ship.heading) });
export const crewLife = (heroId = DEFAULT_HERO_ID) => ({ hp: heroById(heroId).hp, maxHp: heroById(heroId).hp, dead: false, deathTime: null, deathCause: null, respawnAt: null, water: null, ragdoll: null, knockdown: null, knockback: { x: 0, y: 0 }, lift: 0, lastHit: -100 });

export function sanitizeInput(value) {
  value = value && typeof value === 'object' ? value : {};
  const input = {};
  input.itemSlot=[1,2,3].includes(value.itemSlot)?value.itemSlot:null;
  for(const key of ['jump','jumpTap','innate','card','utility','gestureStart','gestureCancel'])input[key]=value[key]===true;
  input.stroke=Array.isArray(value.stroke)&&value.stroke.length<=64?value.stroke.filter(p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)).map(p=>({x:finite(p.x,-600,600),y:finite(p.y,-600,600)})):null;
  for (const key of ['forward', 'turn', 'moveX', 'moveY', 'trim', 'sails']) input[key] = finite(value[key], -1, 1);
  for (const key of ['fire', 'reload', 'reel', 'cut', 'repair', 'hammer', 'interact', 'useHeld', 'autoTrim', 'run', 'toggleSail', 'cancelWalk', 'leaveStation', 'row', 'natureCall']) input[key] = value[key] === true;
  input.lookYaw=typeof value.lookYaw==='number'&&Number.isFinite(value.lookYaw)?angleDelta(value.lookYaw):null;
  for (const key of ['aimX', 'aimY']) input[key] = typeof value[key] === 'number' && Number.isFinite(value[key]) && Math.abs(value[key]) <= 10000 ? value[key] : null;
  input.aimZ = typeof value.aimZ === 'number' && Number.isFinite(value.aimZ) && Math.abs(value.aimZ) <= 100 ? value.aimZ : null;
  for (const key of ['walkToX', 'walkToY']) input[key] = typeof value[key] === 'number' && Number.isFinite(value[key]) ? clamp(value[key], -(SHIP_LIMITS.length+1)/2, (SHIP_LIMITS.length+1)/2) : null;
  input.walkToDeck=[0,1].includes(value.walkToDeck)?value.walkToDeck:null;
  input.targetId = typeof value.targetId === 'string' && value.targetId.length <= 128 ? value.targetId : null;
  const land=value.landTarget;
  input.landTarget=land&&Number.isFinite(land.x)&&Number.isFinite(land.y)&&land.x>=0&&land.y>=0&&land.x<=2048&&land.y<=2048&&isLandSurfaceId(land.surfaceId)?{x:land.x,y:land.y,surfaceId:land.surfaceId}:null;
  input.anchorAction = ['activate', 'cut', 'replace'].includes(value.anchorAction) ? value.anchorAction : null;
  return input;
}

/** Segment-vs-oriented-hull slab intersection; returns the first fractional impact, never a tile. */
export function segmentHullHit(start, end, ship) {
  const a = worldToLocal(ship, start), b = worldToLocal(ship, end);
  if (ship.layout?.version === 2) {
    let first = null;
    for (const cell of ship.layout.structures.filter(p => p.kind === 'deck')) {
      let near = 0, far = 1;
      for (const axis of ['x','y']) {
        const d = b[axis] - a[axis], lo = cell[axis] - .5, hi = cell[axis] + .5;
        if (Math.abs(d) < 1e-9) { if (a[axis] < lo || a[axis] > hi) { near = 2; break; } }
        else { const t1=(lo-a[axis])/d,t2=(hi-a[axis])/d; near=Math.max(near,Math.min(t1,t2)); far=Math.min(far,Math.max(t1,t2)); }
      }
      if (near <= far && (first === null || near < first)) first = near;
    }
    return first;
  }
  let near = 0, far = 1;
  const cls = shipClass(ship);
  for (const [axis, half] of [['x', (cls.length - 11) / 2 + 6.35], ['y', (cls.beam - 5) / 2 + 2.85]]) {
    const d = b[axis] - a[axis];
    if (Math.abs(d) < 1e-9) { if (Math.abs(a[axis]) > half) return null; }
    else {
      let lo = (-half - a[axis]) / d, hi = (half - a[axis]) / d;
      if (lo > hi) [lo, hi] = [hi, lo];
      near = Math.max(near, lo); far = Math.min(far, hi);
      if (near > far) return null;
    }
  }
  return near;
}

/** Assembly adapted from TibiaCraft's createHullShowcase caravel: editable, independently rotatable pieces. */
export function createCaravelBlueprint(ship) {
  const pieces = [];
  const put = (kind, x, y, z = 0, rotation = 0, objectId = null) => pieces.push({ kind, x, y, z, rotation, objectId });
  const cls = shipClass(ship);
  for (const oar of shipObjects(ship).filter(o => o.kind === 'oar')) {
    put(oar.model + '-lock', oar.x, oar.y, oar.pivotZ, oar.rotation, oar.id);
    put(oar.model, oar.x, oar.y, oar.pivotZ, oar.rotation, oar.id);
  }
  pieces.push(...hullStructure(ship).filter(p => p.kind !== 'deck' || !deckHoleAt(p, ship)).map(p => ({ ...p, structural: true })));
  if (ship?.layout) {
    for (const f of ship.layout.fittings) {
      if(fittingItem(f.model)?.kind==='repair')continue;
      const item = fittingItem(f.model), obj = shipObjects(ship).find(o => o.id === f.id);
      const offered = canonicalModel(ship.layout.appearances?.[f.id] ?? f.model);
      const appearance = item.kind === 'cannon' && (fittingItem(offered)?.shotType ?? 'explosive') !== (item.shotType ?? 'explosive') ? f.model : offered;
      put(item.kind === 'anchor' ? appearance + '-windlass' : item.kind==='rudder'?'construction-rudder-large':appearance, f.x, f.y, item.kind === 'rudder' ? .25 : (obj?.z ?? .85) + (item.kind === 'helm' ? .1 : item.kind === 'cannon' ? .15 : 0), f.rotation, f.id);
    }
    const ornament=fittingItem(ship.layout.appearances?.decoration);
    if(ornament?.kind==='decoration')put(ornament.model??ornament.id,cls.length/2-.7,0,.95,0);
    return pieces;
  }
  const fittings = ship?.fittings ?? defaultFittings();
  if (fittings.wheel) put('boat-steering-wheel', fittings.wheel.x, fittings.wheel.y, fittings.wheel.z, fittings.wheel.rotation, 'helm');
  if (fittings.rudder) put('construction-rudder-large', fittings.rudder.x, fittings.rudder.y, fittings.rudder.z, fittings.rudder.rotation,'rudder');
  for (const a of fittings.anchors) put(`anchor-${a.material}-windlass`, a.x, a.y, a.z, a.rotation, a.id);
  put('mast-short-open', -2.8, 0, .9, 0, 'rigging-a');
  put('lateen-tall', 1.4, 0, .9, 0, 'rigging');
  put('pirate-heavy-mortar',-1,-.9,.85,0,'mortar');
  for (const [n, x] of [-2, 0, 2].entries()) { put('cannon-piercing', x, -2.15, 1, -90, `port-${n}`); put('cannon-small', x, 2.15, 1, 90, `starboard-${n}`); }
  put('harpoon-large', 3.5, -1.15, .85, -45, 'harpoon-port');
  put('harpoon-large', 3.5, 1.15, .85, 45, 'harpoon-starboard');
  return pieces;
}

export function applyShipLayout(ship, layout, revision = 0) {
  ship.classId = layout.classId; ship.layout = structuredClone(layout); ship.layout.fittings=ship.layout.fittings.filter(f=>fittingItem(f.model)?.kind!=='repair'); ship.equipmentRevision = revision; ship.hardwareRevision++; ship.fittings = layoutFittings(layout);
  const objects = shipObjects(ship);
  const rigs = objects.filter(o => o.kind === 'rigging');
  const rigWeight=rigs.reduce((n,f)=>n+(f.id==='rigging-a'?1:2),0);
  ship.sails = rigs.map(f => ({ ...(ship.sails.find(s => s.id === f.id) ?? { deployment:.75, trim:0, previousDeployment:.75 }), id:f.id, maxArea:fittingItem(f.model)?.sailArea??TUNING.sailArea*(f.id==='rigging-a'?1:2)/rigWeight, x:f.x, y:f.y, rotation:(f.rotation??0)*Math.PI/180 }));
  for (const [field, kind] of [['cannons', 'cannon'], ['harpoons', 'harpoon'],['mortars','mortar']]) ship[field] = objects.filter(o => o.kind === kind).map(o => ({ id: o.id, side: o.side, x: o.x, y: o.y, shotType: kind === 'cannon' ? fittingItem(o.model)?.shotType ?? 'explosive' : undefined, rotation: o.rotation === undefined ? undefined : o.rotation * Math.PI / 180, yaw: 0, pitch:kind==='mortar'?MORTAR.restPitch:0, loaded: true, reloadProgress: 1, reloading: false, cooldown: 0 }));
  return ship;
}
export function makeShip(team, bots, loadout) {
  const ship = { id: team, team, name: team === 'azure' ? 'The Peregrine' : 'The Red Wake', x: team === 'azure' ? 367 : 394, y: team === 'azure' ? 252 : 264,
    heading: team === 'azure' ? .24 : Math.PI + .24, vx: 0, vy: 0, turnRate: 0, throttle: bots ? .35 : 0,
    mass: TUNING.mass, inertia: TUNING.mass * 15, centerOfMass: { x: 0, y: 0 }, sails: createSails(TUNING.sailArea),
    sail: .75, sailTrim: 0, hp: TUNING.maxHp, maxHp: TUNING.maxHp, supplies: 100, phase: 'sailing', sinking: 0, loss: null, lastImpact: null,
    fittings: defaultFittings(), hardwareRevision: 0, rudderAngle: 0, refit: null, oars: [],
    cooldown: { port: 0, starboard: 0 }, aim: { port: 0, starboard: 0 },deckHoles:[],deckRevision:0,
    mortars:[{id:'mortar',x:-1,y:-.9,rotation:0,yaw:0,pitch:MORTAR.restPitch,loaded:true,reloadProgress:1,reloading:false,cooldown:0}],
    cannons: SHIP_OBJECTS.filter(o => o.kind === 'cannon').map(o => ({ id: o.id, side: o.side, x: o.x, y: o.y, shotType: o.side==='port'?'piercing':'explosive', yaw: 0, loaded: true, reloadProgress: 1, reloading: false, cooldown: 0 })),
    harpoons: SHIP_OBJECTS.filter(o => o.kind === 'harpoon').map(o => ({ id: o.id, side: o.side, x: o.x, y: o.y, yaw: 0, loaded: true, reloadProgress: 1, reloading: false, cooldown: 0 })), lastDamage: -100, kills: 0, distance: 0 };
  return loadout ? applyShipLayout(ship, loadout.layout ?? loadout, loadout.revision ?? 0) : ship;
}

/** Shared naval construction, characters, stations and force integration. Mode rules live in subclasses. */
export class NavalWorld {
  constructor({ seed = OCEAN.seed, duration = 480, bots = true, map = OCEAN, shipLoadouts = null, teams = ['azure', 'coral'], crewSize = 5, oceanEffects = OCEAN_EFFECTS } = {}) {
    if (!Number.isInteger(crewSize) || crewSize < 1 || crewSize > 5 || !teams.length || new Set(teams).size !== teams.length) throw Error('Invalid naval crew configuration.');
    this.crewSize=crewSize; this.teams=[...teams];
    this.map = { ...OCEAN, ...map }; this.duration = duration; this.bots = bots;
    this.aftermath = new CrewAftermath(this);this.sinkingAftermath=null;
    this.heroRuntime=new HeroRuntime(this);
    this.environment = new OceanEnvironment(seed, oceanEffects); this.time = 0; this.phase = 'live'; this.winner = null;
    this.score = Object.fromEntries(teams.map(t=>[t,0])); this.serial = 0; this.projectiles = []; this.tethers = []; this.effects = []; this.events = [];this.audio=new AudioJournal();
    this.ships = teams.map(team => makeShip(team, bots, shipLoadouts?.[team]));
    const anchors = createAnchorFleet(this.ships, this.map, TUNING.mass);
    this.anchors = anchors.system; this.anchorFleet = anchors.fleet; this.anchorMount = anchors.mount;
    this.crew = teams.flatMap(team => ROLES.slice(0,crewSize).map((role, n) => ({ id: `${team}-${role}`, team, role, bot: true, playerId: null,
      name: (team === 'azure' ? ['Marin', 'Ivo', 'Sera', 'Luna', 'Brann'] : ['Rook', 'Nera', 'Vale', 'Finn', 'Ash'])[n],
      local: { ...(objectById(role === 'port' ? 'port-0' : role === 'starboard' ? 'starboard-0' : role === 'rigger' ? 'rigging' : role === 'engineer' ? 'repair' : 'helm', this.ships.find(s => s.team === team))?.stand ?? this.ships.find(s=>s.team===team).layout?.spawns?.[n] ?? {x:0,y:0}) },
      heroId: heroForRole(role), ...crewLife(heroForRole(role)), walking: true, stationId: null, nearbyId: null, moving: false, facing: 0, destination: null, interactHeld: false, input: sanitizeInput({}), inputTime: -10 })));
  }
  join(playerId, { team, role = 'engineer', name = 'Sailor', character = null, heroId = DEFAULT_HERO_ID, heroUnlocks=[],cardUnlocks=[],heroLoadout } = {}) {
    const existing = this.crew.find(c => c.playerId === playerId);
    if (existing) return existing;
    heroId=heroById(heroId).id;
    if(!eligibleHero(heroId,heroUnlocks))return null;
    if (!this.teams.includes(team)) team = [...this.teams].sort((a,b)=>this.crew.filter(c=>!c.bot&&c.team===a).length-this.crew.filter(c=>!c.bot&&c.team===b).length)[0];
    const seat = this.crew.find(c => c.bot && c.team === team && c.role === role) ?? this.crew.find(c => c.bot && c.team === team);
    if (!seat) return null;
    const index = ROLES.indexOf(seat.role);
    const appearance = normalizeCharacter(character, character?.accountBound === true);
    heroId = heroById(heroId).id;
    Object.assign(seat, { bot: false, playerId, name: appearance?.name ?? (String(name).replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 29) || 'Sailor'), character: appearance,
      heroId, ...crewLife(heroId),actionFacing:null,terrainSupport:null,worldPosition:null,flight:undefined,groundSurface:null,landDestination:null,landPath:[],supportLocal:null,supportShipId:null, walking: true, stationId: null, nearbyId: null, destination: null, path: [], moving: false, local: { x: -.9 + index * .3, y: .7 }, interactHeld: false, pendingInteraction: null, pendingAnchorAction: null, pendingSailToggle: null, sailToggleHeld: false, input: sanitizeInput({}), inputTime: this.time, inputSequence: 0, acknowledgedInput: null });
    seat.heroUnlocks=[...heroUnlocks];
    seat.cardUnlocks=[...cardUnlocks];seat.heroLoadout=validateHeroLoadout(heroLoadout,cardUnlocks);seat.abilities={innateAt:0,cardAt:0,netCharges:MAX_NET_CHARGES,buffs:[],extraJump:false};
    const ship = this.ships.find(s => s.team === seat.team);
    if (ship.layout?.spawns?.[index]) seat.local={...ship.layout.spawns[index]};
    if (ship.phase !== 'sailing') this.overboard(seat, ship, 'ship-sunk');
    return seat;
  }
  leave(playerId) {
    const crew = this.crew.find(c => c.playerId === playerId);
    const ship = this.ships.find(s => s.team === crew?.team); if (ship?.refit?.owner === crew?.id) this.closeRefit(ship);
    if (crew) this.releaseActor(crew);
    if (crew) Object.assign(crew, { bot: true, playerId: null, name: ROLE_NAMES[crew.role], character: null, walking: true, stationId: null, destination: null, interactHeld: false, pendingInteraction: null, pendingAnchorAction: null, pendingSailToggle: null, sailToggleHeld: false, input: sanitizeInput({}) });
  }
  switchSeat(playerId, { team, role }) {
    const old = this.crew.find(c => c.playerId === playerId);
    if (!old || old.dead) return null;
    team = this.teams.includes(team) ? team : old.team;
    if (old.team === team) return old;
    role = old.role;
    if (!this.crew.some(c => c.bot && c.team === team)) return null;
    const name = old.name, character = old.character, heroId = old.heroId,heroUnlocks=old.heroUnlocks;
    this.leave(playerId);
    return this.join(playerId, { team, role, name, character, heroId,heroUnlocks });
  }
  selectHero(playerId, heroId) {
    const actor = this.crew.find(c => c.playerId === playerId);
    if (!validHeroId(heroId)) return { ok: false, status: 400, error: 'Choose one of the five pirate heroes.' };
    if(!eligibleHero(heroId,actor?.heroUnlocks))return {ok:false,status:403,error:'This player appearance has not been unlocked.'};
    if (!actor || actor.dead || actor.knockdown || actor.water || actor.krakenMotion || actor.krakenGrab || actor.stationId || this.phase === 'finished'
      || actor.hp < actor.maxHp - 1e-8 || this.ships.find(s => s.team === actor.team)?.refit) {
      return { ok: false, status: 409, error: 'Choose a hero on foot at full health, away from a station.' };
    }
    actor.heroId = heroId; actor.hp = actor.maxHp = heroById(heroId).hp;
    actor.destination = null; actor.path = [];
    this.emit('hero', { actorId: actor.id, heroId });
    return { ok: true, heroId };
  }
  input(playerId, value, sequence = 0) {
    const player = this.crew.find(c => c.playerId === playerId);
    if (!player) return false;
    if (player.dead || player.knockdown || this.phase !== 'live') { player.input = sanitizeInput({}); player.inputTime = this.time; return true; }
    player.input = sanitizeInput(value); player.inputTime = this.time;
    if(player.input.hammer&&!player.hammerHeld)player.pendingHammer={...player.input,at:this.time};
    player.hammerHeld=player.input.hammer;
    if(player.input.gestureCancel){player.pendingHammer=null;player.hammer=null;}
    player.itemSlot=selectedItemSlot(player.input.itemSlot??(player.input.hammer?3:player.itemSlot),player.heroId,player.heroLoadout??player.loadout);
    if(player.input.itemSlot!==null)player.hammerEnabled=player.input.itemSlot===3&&equippedUtility(player)==='hammer';
    this.heroRuntime.receive(player,player.input);
    if(Math.hypot(player.input.moveX,player.input.moveY)>.01)player.pendingMoveCancel=true;
    if (player.input.cancelWalk) { player.destination = player.landDestination = null; player.path = [];player.landPath=[];this.land?.cancelRoute(player.id);player.landRouteJob=null;player.landRouting=false; }
    player.inputSequence = Number.isSafeInteger(sequence) && sequence > 0 ? sequence : 0;
    // Preserve a discrete press even if the following key-up packet arrives before the next tick.
    if (player.input.interact && !player.interactHeld) player.pendingInteraction = { targetId: player.input.targetId };
    player.interactHeld = player.input.interact;
    const ship = this.ships.find(s => s.team === player.team);
    if (!player.input.fire) player.fireBlocked = false;
    if (weaponNeedsReload(ship, player.stationId, this)
      && ((player.input.fire && !player.weaponFireHeld) || (player.input.reload && !player.reloadHeld))) {
      player.pendingReload = player.stationId;
      if (player.input.fire) player.fireBlocked = true;
    }
    player.weaponFireHeld = player.input.fire; player.reloadHeld = player.input.reload;
    if (player.input.leaveStation) player.pendingLeave = true;
    if (player.input.toggleSail && !player.sailToggleHeld) player.pendingSailToggle = { stationId: player.stationId, time: this.time };
    player.sailToggleHeld = player.input.toggleSail;
    if (player.input.anchorAction) player.pendingAnchorAction = player.input.anchorAction;
    if (player.input.walkToX !== null && player.input.walkToY !== null) this.setDestination(player, { x: player.input.walkToX, y: player.input.walkToY,...(player.input.walkToDeck!==null&&this.ships.find(s=>s.team===player.team)?.layout?.construction?{z:player.input.walkToDeck===1?4:.85}:{}) });
    if(player.input.landTarget&&this.land&&player.terrainSupport&&this.time-(player.landRouteAt??-10)>.25){
      const target=player.input.landTarget,surface=this.land.geometry.query(target.x,target.y,target.x,target.y).surfaces.find(s=>s.id===target.surfaceId);
      player.landRouteAt=this.time;
      if(surface){player.landDestination={x:target.x,y:target.y,z:surfaceHeight(surface.r,target.x,target.y)};this.heroRuntime.routeLand(player,player.worldPosition);}
    }
    return true;
  }
  anchorCommand(playerId, action) {
    const actor = this.crew.find(c => c.playerId === playerId), ship = this.ships.find(s => s.team === actor?.team), object = objectById(actor?.stationId, ship);
    if (!actor || actor.dead || this.phase !== 'live' || !ship || ship.phase !== 'sailing' || ship.refit || object?.kind !== 'anchor' || !canReachObject(actor, object, ship)) return { ok: false, error: 'Walk into the marked anchor operating area first.' };
    const ref = { shipId: ship.id, partId: object.id }; let ok = false;
    if (action !== 'cut' && !stationOperational(ship, object.id, 'anchor')) return { ok: false, error: 'Repair the anchor mount and windlass first.' };
    if (action === 'activate') ok = this.anchors.activate(ref);
    if (action === 'cut') ok = this.anchors.cut(ref);
    if (action === 'replace' && ship.supplies >= (object.material === 'chain' ? 20 : 10)) {
      const active = this.anchors.get(ref);
      const lost = !componentOperational(ship, object.id, 'anchor-body') || !componentOperational(ship, object.id, 'anchor-cable');
      ok = active ? this.anchors.replace(ref) : lost; if (ok) ship.supplies -= object.material === 'chain' ? 20 : 10;
      if (ok) for (const c of ship.components ?? []) if (c.objectId === object.id && ['anchor-body', 'anchor-cable'].includes(c.role)) { c.hp = c.maxHp; c.destroyed = false; ship.damageRevision++; }
    }
    if (ok) this.emit('anchor', { team: ship.team, anchorId: object.id, action, actor: actor.id });
    return { ok, ...(ok ? {} : { error: 'That anchor action is not available yet.' }) };
  }
  closeRefit(ship) {
    if (!ship.refit) return;
    ship.sails = ship.refit.previousSails; summarizeSails(ship); ship.refit = null; ship.throttle = 0;
  }
  refitCommand(playerId, command = {}) {
    const actor = this.crew.find(c => c.playerId === playerId), ship = this.ships.find(s => s.team === actor?.team);
    const fail = error => ({ ok: false, error });
    if (ship?.layout) return fail('Use the guild shipyard before the next match.');
    if (!actor || actor.dead || actor.knockdown || !ship || ship.phase !== 'sailing' || this.phase !== 'live') return fail('Refit requires a living crew member and a live ship.');
    if (command.action === 'begin') {
      if (ship.refit && ship.refit.owner !== actor.id) return fail('A crew member is already refitting this ship.');
      if (!ship.refit) ship.refit = { owner: actor.id, stage: actor.refitDraft?.stage??'catalog', previousSails: structuredClone(ship.sails), expires: this.time + 120, pendingWheel: actor.refitDraft?.pendingWheel??null };
      actor.stationId = null; actor.destination = null; actor.path = []; ship.throttle = 0;
      for (const sail of ship.sails) sail.deployment = 0;
      summarizeSails(ship);
    } else {
      if (!ship.refit || ship.refit.owner !== actor.id) return fail('Open your own ship fittings screen first.');
      const refit = ship.refit; refit.expires = this.time + 120;
      if (command.action === 'cancel') { actor.refitDraft=null;this.closeRefit(ship); }
      else if (command.action === 'finish') {
        if (refit.stage === 'rudder') return fail('Place the paired rudder, or cancel the wheel placement.');
        actor.refitDraft=null;this.closeRefit(ship);
      } else if (command.action === 'select') {
        if (refit.stage === 'rudder') return fail('Finish the paired rudder before choosing another fitting.');
        if (!['wheel', 'anchor-rope', 'anchor-chain'].includes(command.kind)) return fail('Choose a wheel pair or an anchor.');
        refit.stage = command.kind;
      } else if (command.action === 'place') {
        if (Math.hypot(ship.vx, ship.vy) > .35) return fail('Braking for refit. Wait until the ship slows down.');
        if (!['wheel', 'rudder', 'anchor-rope', 'anchor-chain'].includes(refit.stage)) return fail('Choose a fitting first.');
        const checked = validateFitting(ship, refit.stage, command, shipObjects(ship)); if (!checked.ok) return checked;
        if (refit.stage === 'wheel') { refit.pendingWheel = checked.value; refit.stage = 'rudder'; }
        else if (refit.stage === 'rudder') {
          if (!refit.pendingWheel) return fail('Place the steering wheel first.');
          const helm = this.crew.find(c => c.team === ship.team && c.stationId === 'helm');
          if (helm && !helm.bot) return fail('Ask the helmsman to let go before replacing the wheel.');
          if (helm) helm.stationId = null;
          ship.fittings.wheel = refit.pendingWheel; ship.fittings.rudder = checked.value; refit.pendingWheel = null; refit.stage = 'catalog'; ship.hardwareRevision++;
        } else {
          const id = checked.value.y < 0 ? 'anchor-port' : 'anchor-starboard', active = this.anchors.get({ shipId: ship.id, partId: id });
          if (active && active.phase !== 'broken') return fail('Raise the deployed anchor before replacing its fitting.');
          if (active) this.anchors.replace({ shipId: ship.id, partId: id });
          ship.fittings.anchors = ship.fittings.anchors.map(a => a.id === id ? { ...checked.value, id, material: refit.stage.endsWith('chain') ? 'chain' : 'rope' } : a);
          ship.hardwareRevision++; refit.stage = 'catalog';
        }
      } else return fail('Unknown refit action.');
    }
    return { ok: true, refit: ship.refit ? structuredClone(ship.refit) : null };
  }
  interact(playerId, targetId = null) {
    const actor = this.crew.find(c => c.playerId === playerId || c.id === playerId);
    if (!actor || actor.flight||actor.terrainSupport||actor.restrained||actor.water||actor.supportShipId&&actor.supportShipId!==this.ships.find(s=>s.team===actor.team)?.id||actor.dead || this.phase !== 'live') return false;
    if (actor.lookout) { if (actor.lookout.phase !== 'descending') { actor.lookout.phase = 'descending'; actor.lookout.started = this.time; actor.lookout.from = actor.lookout.height; } return true; }
    const ship = this.ships.find(s => s.team === actor.team);
    if (actor.stationId && (!targetId || targetId === actor.stationId)) {
      if (this.beginReload(ship, actor)) return true;
      actor.stationId = actor.reloadStationId = null; actor.walking = true; return true;
    }
    if (ship.phase !== 'sailing' || ship.refit?.owner === actor.id) return false;
    const target = interactionTarget(actor,ship,this,shipObjects(ship),targetId);
    if(target?.kind==='extraction')return !target.busy;
    if (!canReachObject(actor, target, ship)) return false;
    const occupant = this.crew.find(c => c.team === actor.team && c.stationId === target.id && c !== actor);
    if (occupant && (!occupant.bot || actor.bot)) return false;
    if (occupant) { occupant.stationId = null; occupant.walking = true; }
    if (target.kind === 'decoration') return false;
    if (target.kind === 'lookout') {
      const angle = target.rotation * Math.PI / 180, nest = target.nest ?? { x: 0, y: 0, z: 2.15 };
      actor.lookout = { stationId: target.id, phase: 'climbing', started: this.time, base: { ...actor.local }, from: target.z, height: target.z, top: target.z + nest.z, nest: { x: target.x + nest.x * Math.cos(angle) - nest.y * Math.sin(angle), y: target.y + nest.x * Math.sin(angle) + nest.y * Math.cos(angle) } };
    }
    actor.stationId = target.id; actor.walking = false; actor.moving = false; actor.destination = null; actor.path = [];
    actor.reloadStationId = null; this.beginReload(ship, actor);
    return true;
  }
  beginReload(ship, actor) {
    if (!actor || actor.dead || this.phase !== 'live' || ship?.phase !== 'sailing' || ship.refit
      || !canReachObject(actor, objectById(actor.stationId, ship),ship) || !weaponNeedsReload(ship, actor.stationId, this)) return false;
    actor.reloadStationId = actor.stationId;
    return true;
  }
  moveActor(actor, ship, dx, dy, dt, run = false) {
    if (actor.dead || actor.knockdown) return;
    const result = moveOnDeck(actor.local, shipObjects(ship), dx, dy, dt*heroSpeed(actor,this.time)*(hasBuff(actor,'slow',this.time)?.6:1), run, actor.heroId,ship);
    actor.local = result.local;if(!constructionDeck(ship)&&Number.isFinite(actor.local.z))actor.local.z=deckElevation(actor.local,ship); actor.moving = result.moving; actor.running = result.running; actor.blockedIds = result.blockedIds;
    if (result.facing !== null) actor.facing = result.facing + ship.heading;
    if (!deckContains(actor.local, ship)) this.unsupportedActor(actor, ship);
  }
  unsupportedActor(actor,ship){
    if(this.land){
      const p=this.heroRuntime.point(actor),support=this.land.support(p);
      if(support&&this.land.clearance({...p,z:support.z})){actor.terrainSupport=support.id;actor.supportShipId=actor.supportLocal=null;this.heroRuntime.sync(actor,{...p,z:support.z});return;}
      this.heroRuntime.release(actor);actor.supportShipId=actor.supportLocal=null;actor.flight={...p,vx:ship.vx,vy:ship.vy,vz:0,baseVx:ship.vx,baseVy:ship.vy};this.heroRuntime.sync(actor,p);return;
    }
    if(constructionDeck(ship)&&deckElevation(actor.local,ship)>DECK_LEVELS[0]+.2){
      const floor={...actor.local,z:DECK_LEVELS[0]};delete floor.rampId;
      if(deckContains(floor,ship)){const fall=deckElevation(actor.local,ship)-DECK_LEVELS[0];this.releaseActor(actor);actor.local=floor;actor.lift=Math.max(actor.lift,fall);return;}
    }
    this.overboard(actor,ship);
  }
  setDestination(actor, value) {
    if (actor.dead||actor.flight||actor.water||actor.restrained) return;
    if(!actor.bot||this.botPlanningQuota===0)cancelBotPlanning(actor);
    const ship = this.ships.find(s => s.team === actor.team), objects = shipObjects(ship);
    const requested={...value,...(ship.layout?.construction&&value.z===undefined?{z:actor.local.z??.85}:{})};
    const failure=actor.bot?failedRoute(actor,requested,objects,ship):null;
    if(failure?.cached){cancelBotPlanning(actor);actor.path=[];actor.destination=null;return;}
    actor.pathRevision = {objects,barriers:shipBarriers(ship),deck:ship.deckRevision??0};
    if(actor.bot&&this.botPlanningQuota!==0){
      const result=requestBotRoute(this,actor,requested,objects,ship);
      if(result.status==='pending'){actor.destination={...requested};actor.path=[];return;}
      actor.destination=result.goal??null;actor.path=result.path??[];
      if(!actor.path.length){actor.destination=null;failure?.remember();}else failure?.clear();
      return;
    }
    actor.destination = deckGoal(requested, objects, ship);
    actor.path = actor.destination ? planDeckPath(actor.local, actor.destination, objects, ship) : [];
    if (!actor.path.length){actor.destination = null;failure?.remember();}else failure?.clear();
  }
  followPath(actor, ship, dt, run = false) {
    if(actor.bot&&actor.destination&&botPlanningState(actor)!=='idle'){
      this.setDestination(actor,actor.destination);if(botPlanningState(actor)==='pending')return;
    }
    if (actor.destination && (actor.pathRevision?.objects!==shipObjects(ship)||actor.pathRevision?.barriers!==shipBarriers(ship)||actor.pathRevision?.deck!==(ship.deckRevision??0))) this.setDestination(actor, actor.destination);
    while (actor.path?.length && Math.hypot(actor.path[0].x - actor.local.x, actor.path[0].y - actor.local.y) < .08) actor.path.shift();
    const goal = actor.path?.[0];
    if (!goal) { actor.destination = null; return; }
    const dx = goal.x - actor.local.x, dy = goal.y - actor.local.y, distance = Math.hypot(dx, dy), speed = walkingSpeed(run, actor.heroId);
    const strength = Math.min(1, distance / (speed * dt));
    this.moveActor(actor, ship, dx / distance * strength, dy / distance * strength, dt, run);
  }
  crewStep(actor, ship, dt) {
    if(this.botPlanningQuota!==0)advanceBotPlanning(this);
    if(!actor.bot)actor.acknowledgedInput={sequence:actor.inputSequence??0,elapsed:Math.max(0,this.time-actor.inputTime)};
    if(this.heroRuntime.stepActor(actor,ship,dt))return sanitizeInput({});
    const support=this.heroRuntime.support(actor),boarding=support!==ship;
    if(boarding){actor.local={...actor.supportLocal};actor.stationId=null;}
    try{return withCrewClaims(this,actor,()=>this.stepCrewActor(actor,support,dt));}
    finally{if(actor.supportLocal&&!actor.flight&&!actor.water){actor.supportLocal={...actor.local};this.heroRuntime.sync(actor,this.heroRuntime.point(actor));}}
  }
  stepCrewActor(actor, ship, dt) {
    const movingInput = !actor.bot && this.time-actor.inputTime<.65 && (actor.pendingMoveCancel||Math.hypot(actor.input.moveX,actor.input.moveY)>.01);
    actor.pendingMoveCancel=false;
    if (movingInput && !actor.dead && !actor.water && !actor.krakenGrab && !actor.krakenMotion) {
      if (actor.lookout) { if(actor.lookout.phase!=='descending'){actor.lookout.phase='descending';actor.lookout.started=this.time;actor.lookout.from=actor.lookout.height;} }
      else actor.stationId=null;
      actor.reloadStationId=actor.pendingReload=actor.pendingInteraction=actor.pendingAnchorAction=actor.pendingSailToggle=actor.destination=null;actor.path=[];
      if(ship.refit?.owner===actor.id){actor.refitDraft={stage:ship.refit.stage,pendingWheel:ship.refit.pendingWheel?structuredClone(ship.refit.pendingWheel):null};this.closeRefit(ship);}
    }
    if (actor.lookout) {
      const l = actor.lookout, t = clamp((this.time - l.started) / .9, 0, 1), descending = l.phase === 'descending';
      l.height = descending ? l.from + (deckHeight(l.base, ship) - l.from) * t : l.from + (l.top - l.from) * t;
      actor.local = descending ? { ...l.base } : { ...l.nest };
      if (t >= 1 && descending) { actor.local = { ...l.base }; actor.lookout = null; actor.stationId = null; }
      else if (t >= 1) l.phase = 'occupied';
    }
    this.stepKnockback(actor, ship, dt);
    if (actor.dead || actor.knockdown) {actor.hammer=null;return sanitizeInput({});}
    const fresh = this.time - actor.inputTime < .65;
    const input = !actor.bot && fresh ? { ...actor.input } : sanitizeInput({});
    if(movingInput)for(const k of ['forward','turn','trim','sails','fire','reload','repair','reel','row','autoTrim','interact','toggleSail','useHeld'])input[k]=typeof input[k]==='number'?0:false;
    actor.moving = false;
    actor.blockedIds = [];
    if (!actor.bot) {
      if (actor.pendingAnchorAction) { this.anchorCommand(actor.playerId, actor.pendingAnchorAction); actor.pendingAnchorAction = null; }
      stepHeldOar(this,actor,ship,input,shipObjects(ship));
      if (actor.pendingInteraction && this.time - actor.inputTime < .65) this.interact(actor.playerId, actor.pendingInteraction.targetId);
      actor.pendingInteraction = null;
      if (actor.pendingLeave && fresh) {
        if (actor.lookout) this.interact(actor.playerId);
        else { actor.stationId = null; actor.walking = true; }
      }
      actor.pendingLeave = false;
      if (actor.pendingReload === actor.stationId && fresh) this.beginReload(ship, actor);
      actor.pendingReload = null;
      if (actor.stationId && !actor.lookout) {
        const object = objectById(actor.stationId, ship);
        if (!canReachObject(actor, object)
          || Math.hypot(input.moveX, input.moveY) > .01) actor.stationId = null;
      }
      const toggle = actor.pendingSailToggle;
      if (toggle && toggle.stationId === actor.stationId && this.time - toggle.time < .65 && !ship.refit && ship.phase === 'sailing') {
        const sail = ship.sails.find(s => s.id === actor.stationId);
        if (sail) toggleSail(sail);
      }
      actor.pendingSailToggle = null;
      if (!actor.stationId) {
        const cos = Math.cos(ship.heading), sin = Math.sin(ship.heading);
        let dx = input.moveX * cos + input.moveY * sin, dy = -input.moveX * sin + input.moveY * cos;
        if (Math.hypot(dx, dy) > .01) { actor.destination = null; actor.path = []; }
        else if (actor.destination) {
          this.followPath(actor, ship, dt, input.run); dx = dy = null;
        }
        if (dx !== null) this.moveActor(actor, ship, dx, dy, dt, input.run);
      }
      // Reload is a started server action; packet expiry only stops held controls.
      if (actor.reloadStationId !== actor.stationId) actor.reloadStationId = null;
      input.hammer=fresh&&equippedUtility(actor)==='hammer'&&(actor.hammerEnabled===true||input.hammer===true||Boolean(actor.hammer)||Boolean(actor.pendingHammer));
      const target=interactionTarget(actor,ship,this,shipObjects(ship),actor.extraction?.targetId??input.targetId);
      if(target?.kind==='extraction'){input.targetId=target.id;if(input.useHeld)input.hammer=false;}
      stepExtraction(this,ship,actor,input.hammer?{}:input,dt);
      this.stepHammer(actor,ship,input,dt);
      stepHandheld(this,actor,ship,input);
      // A reload click is consumed. Holding it must never fire the newly loaded weapon.
      if (actor.reloadStationId || actor.fireBlocked) input.fire = false;
    } else if (this.bots) {
      if(actor.crewJob||['rigger','engineer'].includes(actor.role)){
        stepCrewJob(this,actor,ship,dt,shipObjects(ship));actor.walking=!actor.stationId;actor.nearbyId=interactionTarget(actor,ship,this,shipObjects(ship))?.id??null;return input;
      }
      const desired = actor.role === 'helm' ? 'helm' : actor.role === 'rigger' ? 'rigging' : null;
      let object = desired ? objectById(desired, ship) : shipObjects(ship).find(o => o.side === actor.role && !o.disabled && !this.crew.some(c => c.team === actor.team && c !== actor && c.stationId === o.id));
      const mortar=shipObjects(ship).find(o=>o.kind==='mortar'&&!o.disabled&&!this.crew.some(c=>c!==actor&&c.team===actor.team&&c.stationId===o.id));
      if(actor.role==='starboard'&&mortar){object=mortar;if(actor.stationId!==mortar.id)actor.stationId=null;}
      if(actor.role==='engineer'){this.repairBotStep(actor,ship,dt);actor.nearbyId=interactionTarget(actor,ship,this,shipObjects(ship))?.id??null;return input;}
      if(actor.extraction)stepExtraction(this,ship,actor,{},0);
      if (actor.stationId && this.crew.some(c => c.team === actor.team && c !== actor && c.stationId === actor.stationId)) actor.stationId = null;
      if (!actor.stationId && object && !this.crew.some(c => c.team === actor.team && c !== actor && c.stationId === object.id)) {
        const dx = object.stand.x - actor.local.x, dy = object.stand.y - actor.local.y, distance = Math.hypot(dx, dy);
        if (distance > .15 || !canReachObject(actor, object, ship)) {
          if (!actor.destination || Math.hypot(actor.destination.x - object.stand.x, actor.destination.y - object.stand.y) > .05) this.setDestination(actor, object.stand);
          this.followPath(actor, ship, dt);
        }
        if (canReachObject(actor, object, ship) && distance < .25) this.interact(actor.id, object.id);
      } else if (!actor.stationId && object) {
        const dx = object.stand.x + .65 - actor.local.x, dy = clamp(object.stand.y + .65, -1.7, 1.7) - actor.local.y, distance = Math.hypot(dx, dy);
        if (distance > .15) {
          const goal = { x: object.stand.x + .65, y: clamp(object.stand.y + .65, -1.7, 1.7) };
          if (!actor.destination || Math.hypot(actor.destination.x - goal.x, actor.destination.y - goal.y) > .05) this.setDestination(actor, goal);
          this.followPath(actor, ship, dt);
        }
      }
    }
    actor.walking = !actor.dead && actor.stationId === null;
    actor.nearbyId = interactionTarget(actor,ship,this,shipObjects(ship))?.id??null;
    if (!actor.bot) actor.acknowledgedInput = { sequence: actor.inputSequence ?? 0, elapsed: Math.max(0, this.time - actor.inputTime) };
    return input;
  }
  stepHammer(actor,ship,input,dt){
    if(!input.hammer||input.itemSlot!==null&&input.itemSlot!==undefined&&input.itemSlot!==3||equippedUtility(actor)!=='hammer'||actor.flight||actor.supportShipId&&actor.supportShipId!==ship.id||actor.stationId||actor.bot||actor.dead||actor.knockdown||actor.water||actor.krakenMotion||actor.krakenGrab||actor.lookout||ship.refit||ship.phase!=='sailing'||this.phase!=='live'||Math.hypot(actor.knockback?.x??0,actor.knockback?.y??0)>.02){actor.hammer=null;actor.pendingHammer=null;return;}
    const click=actor.pendingHammer;actor.pendingHammer=null;
    if(click&&this.time-click.at<.65&&this.time>=(actor.hammer?.startedAt??-Infinity)+HAMMER.period-1e-8){
      actor.hammer={startedAt:this.time};
      input={...input,aimX:click.aimX,aimY:click.aimY,aimZ:click.aimZ,lookYaw:click.lookYaw};
    }
    if(!actor.hammer||this.time>=actor.hammer.startedAt+HAMMER.period-1e-8){actor.hammer=null;return;}
    dt=Math.min(dt,actor.hammer.startedAt+HAMMER.period-this.time);
    actor.stationId=actor.reloadStationId=null;actor.repair=actor.extraction=null;
    actor.facing=hammerFacing(actor,ship,input);
    if(ship.supplies<=0)return;
    const sites=hammerRepairSites(actor,ship,repairSites(ship),this.crew).filter(t=>!actor.terrainSupport||!this.land?.ray({...actor.worldPosition,z:actor.worldPosition.z+.7},{...localToWorld(ship,t),z:t.z+(ship.heave??0)+.1}));
    for(const target of sites)this.repairShip(ship,dt,actor,target);
  }
  stepBotRepair(actor,ship,dt,target){
    if(!actor.bot)return;
    if(actor.moving||!target||target.kind!=='repair-target'||ship.supplies<=0||actor.lookout||actor.dead||actor.knockdown||actor.water||actor.krakenMotion||actor.krakenGrab||this.phase!=='live'||ship.phase!=='sailing'||Math.hypot(actor.knockback?.x??0,actor.knockback?.y??0)>.02||!canReachObject(actor,target,ship)||actor.repair&&actor.repair.lastHit!==actor.lastHit){
      actor.repair=null;return;
    }
    actor.repair??={targetId:target.id,lastHit:actor.lastHit,progress:target.progress};
    actor.stationId=actor.reloadStationId=actor.destination=null;actor.path=[];
    this.repairShip(ship,dt,actor,target);
    const next=repairSites(ship).find(s=>s.id===target.id);
    if(next)actor.repair.progress=next.progress;
    else actor.repair=null;
  }
  repairBotStep(actor,ship,dt){
    if(!actor.bot)return;
    const claims=crewClaims(this);let target,best;
    const compare=(a,b)=>(a.repairKind==='deck'?0:1)-(b.repairKind==='deck'?0:1)||Math.hypot(a.x-actor.local.x,a.y-actor.local.y)-Math.hypot(b.x-actor.local.x,b.y-actor.local.y)||a.id.localeCompare(b.id);
    for(const site of repairSites(ship)){
      if(claims.has(actor.team,site.id,actor,['repair','task']))continue;
      if(site.id===actor.repair?.targetId)target=site;
      if(!best||compare(site,best)<0)best=site;
    }
    target??=best??extractionSites(this,ship).find(t=>(!t.operatorId||t.operatorId===actor.id)&&!this.crew.some(a=>a!==actor&&a.botTask?.targetId===t.id));
    actor.stationId=null;
    if(!target||target.kind==='repair-target'&&ship.supplies<=0){actor.repair=null;actor.repairApproachId=null;actor.destination=null;actor.path=[];stepExtraction(this,ship,actor,{},0);return;}
    if(!canReachObject(actor,target,ship)){
      actor.repair=null;
      if(!actor.destination||actor.repairApproachId!==target.id){this.setDestination(actor,target.stand);if(!actor.destination)return;actor.repairApproachId=target.id;}
      this.followPath(actor,ship,dt);
    }else{
      actor.moving=false;actor.destination=null;actor.path=[];
      if(target.kind==='extraction')stepExtraction(this,ship,actor,{useHeld:true,targetId:target.id},dt);
      else this.stepBotRepair(actor,ship,dt,target);
    }
  }
  releaseActor(actor) {
    actor.botTask=null;actor.repairApproachId=null;
    const rowing = this.ships.find(s => s.team === actor.team)?.oars.find(o => o.id === actor.stationId);
    if (rowing) { rowing.active = false; rowing.force = 0; }
    if (actor.lookout) { actor.local = { ...actor.lookout.base }; actor.lookout = null; }
    actor.repair=null;
    actor.hammer=null;actor.pendingHammer=null;actor.hammerHeld=false;actor.oarHeldId=null;
    actor.stationId = actor.nearbyId = actor.destination = actor.pendingInteraction = actor.pendingAnchorAction = null;
    actor.path = [];this.land?.cancelRoute(actor.id);actor.landRouteJob=null;actor.landRouting=false;actor.landPath=[];actor.landDestination=null; actor.moving = actor.running = actor.walking = actor.interactHeld = false;
    actor.input = sanitizeInput({});
    actor.pendingSailToggle = null; actor.sailToggleHeld = false;
    actor.reloadStationId = actor.pendingReload = null;
    actor.weaponFireHeld = actor.reloadHeld = actor.fireBlocked = actor.pendingLeave = false;
    stepExtraction(this,this.ships.find(s=>s.team===actor.team),actor,{},0);
    cancelBotPlanning(actor);clearFailedRoute(actor);refreshCrewClaim(this,actor);
  }
  killActor(actor, cause, attackingTeam = null) {
    if (actor.dead) return false;
    const landPosition=actor.terrainSupport?this.heroRuntime.point(actor):null;
    if(actor.sharkForm)initializeHero(actor).cardAt=this.time+120;
    beginRagdoll(this,actor,actor.krakenMotion);
    actor.knockdown=null; actor.hp = 0; actor.dead = true; actor.deathCause = cause; actor.deathTime = this.time;
    actor.respawnAt = this.time + TUNING.playerRespawnSeconds;
    this.releaseActor(actor);
    actor.flight=actor.gesture=actor.restrained=null;actor.sharkForm=false;actor.supportLocal=actor.supportShipId=null;actor.worldPosition=landPosition;actor.heroEvents=[];
    const ship = this.ships.find(s => s.team === actor.team);
    if (ship.refit?.owner === actor.id) this.closeRefit(ship);
    this.emit('player-death', { actorId: actor.id, team: actor.team, cause, attackingTeam });
    return true;
  }
  damageActor(actor, amount, attackingTeam = null) {
    if (actor.returned || actor.dead || !Number.isFinite(amount) || amount <= 0 || this.phase !== 'live') return false;
    if(actor.extraction)stepExtraction(this,this.ships.find(s=>s.team===actor.team),actor,{},0);
    if (actor.lookout) { actor.local = { ...actor.lookout.base }; actor.lookout = null; actor.stationId = null; }
    initializeHero(actor);
    if(equippedCard(actor)?.effect==='serenity')amount*=.95;
    if(hasBuff(actor,'ink',this.time))amount*=.8;
    if(hasBuff(actor,'skin',this.time))amount*=.7;
    const shield=actor.abilities.shield;if(shield?.until>this.time){const absorbed=Math.min(shield.hp,amount);shield.hp-=absorbed;amount-=absorbed;}
    actor.hp = Math.max(0, actor.hp - amount); actor.lastHit = this.time;
    if(actor.water)this.aftermath.blood(actor.water,0);
    this.audio.add(this,'impact.flesh',actorPoint(actor,this.ships.find(s=>s.team===actor.team)),{actorId:actor.id});
    if (actor.hp === 0) this.killActor(actor, 'cannon', attackingTeam);
    return true;
  }
  overboard(actor, ship, cause = 'overboard') {
    if (actor.water) return;
    const point = actor.worldPosition??localToWorld(ship, actor.local), cos = Math.cos(ship.heading), sin = Math.sin(ship.heading), impulse = actor.knockback;
    actor.water = { ...point, vx: ship.vx + impulse.x * cos - impulse.y * sin, vy: ship.vy + impulse.x * sin + impulse.y * cos };
    if(!actor.dead&&cause!=='ship-sunk'&&equippedCard(actor)?.effect==='shark-form'&&this.time>=initializeHero(actor).cardAt){this.releaseActor(actor);actor.sharkForm=true;actor.flight=actor.supportLocal=actor.supportShipId=null;actor.ragdoll=null;return;}
    this.killActor(actor, cause);
    this.releaseActor(actor); actor.knockback = { x: 0, y: 0 }; actor.lift = 0;
    this.effect('splash', point.x, point.y, actor.team, 1.5);
  }
  respawnActor(actor) {
    actor.respawnSerial=(actor.respawnSerial??0)+1;
    const spawn=this.ships.find(s=>s.team===actor.team)?.layout?.spawns?.[ROLES.indexOf(actor.role)];
    Object.assign(actor, crewLife(actor.heroId), { local: spawn ? {...spawn} : { x: -.8 + ROLES.indexOf(actor.role) * .3, y: .7 } });
    actor.actionFacing=null;actor.flight=actor.gesture=actor.restrained=actor.supportLocal=actor.supportShipId=actor.worldPosition=null;actor.terrainSupport=null;actor.groundSurface=actor.landDestination=null;actor.landPath=[];actor.landLoading=false;actor.sharkForm=false;actor.heroEvents=[];delete actor.z;
    const ship=this.ships.find(s=>s.team===actor.team);if(!deckContains(actor.local,ship))actor.local=deckGoal(actor.local,shipObjects(ship),ship)??actor.local;
    this.releaseActor(actor); actor.walking = true; actor.inputTime = -10;
    this.emit('player-respawn', { actorId: actor.id, team: actor.team });
  }
  stepKnockback(actor, ship, dt) {
    if(actor.flight||actor.terrainSupport||actor.dead)return;
    startKnockdown(this,actor);
    if (actor.water) return;
    if (!deckContains(actor.local, ship)) { this.unsupportedActor(actor, ship); return; }
    const impulse = actor.knockback, decay = Math.exp(-TUNING.knockbackDrag * dt), travel = (1 - decay) / TUNING.knockbackDrag;
    if (Math.hypot(impulse.x, impulse.y) > .02) {
      const body=crewBody(actor),result=slideOnShip(actor.local,{x:impulse.x*travel,y:impulse.y*travel},[],ship,{radius:body.radius,height:body.height,lift:actor.lift,endLift:actor.lift*Math.exp(-dt*4),onContact:normal=>{
        const inward=Math.min(0,impulse.x*normal.x+impulse.y*normal.y);impulse.x-=inward*normal.x;impulse.y-=inward*normal.y;
      }});
      actor.local=result.local;actor.blockedIds=result.blockedIds;
      impulse.x *= decay; impulse.y *= decay;
      if (!deckContains(actor.local, ship)) this.unsupportedActor(actor, ship);
    } else impulse.x = impulse.y = 0;
    actor.lift *= Math.exp(-dt * 4);
    recoverKnockdown(this,actor);
  }
  knockbackActor(actor,velocity,lift=0){
    const ship=this.ships.find(s=>s.team===actor.team);
    if(!ship||actor.returned||actor.dead||actor.water||this.phase!=='live')return false;
    const c=Math.cos(ship.heading),s=Math.sin(ship.heading);
    actor.knockback.x=clamp(actor.knockback.x+velocity.x*c+velocity.y*s,-KNOCKBACK.maxSpeed,KNOCKBACK.maxSpeed);
    actor.knockback.y=clamp(actor.knockback.y-velocity.x*s+velocity.y*c,-KNOCKBACK.maxSpeed,KNOCKBACK.maxSpeed);
    actor.lift=Math.max(actor.lift,lift);
    if(actor.terrainSupport&&lift>0&&this.land){startKnockdown(this,actor,true);this.heroRuntime.launch(actor,lift);actor.lift=0;actor.flight.vx+=velocity.x;actor.flight.vy+=velocity.y;return true;}
    if(actor.flight){actor.flight.vx+=velocity.x;actor.flight.vy+=velocity.y;if(Math.hypot(velocity.x,velocity.y)>8){actor.knockdown={since:this.time,minUntil:this.time+.6};beginRagdoll(this,actor);}return;}
    this.releaseActor(actor);startKnockdown(this,actor,true);return true;
  }
  beginSinkingAftermath(){
    if(this.phase==='aftermath')return;
    this.krakens?.close(this.time);this.krakenPlayers?.close();this.natureCall?.clear();
    this.sinkingAftermath={elapsed:0,duration:10};this.phase='aftermath';this.projectiles=[];this.tethers=[];if(this.cables)this.cables=[];
    for(const actor of this.crew)this.releaseActor(actor);
  }
  stepSinkingAftermath(dt){
    const scene=this.sinkingAftermath,delta=Math.min(dt,scene.duration-scene.elapsed);
    scene.elapsed=Math.min(scene.duration,scene.elapsed+delta);this.time+=delta;this.environment.advance(delta);
    for(const ship of this.allShips??this.ships)if(ship.phase==='sinking')ship.sinking=Math.min(SINKING.duration,ship.sinking+delta);
    for(const fx of this.effects)fx.age+=delta;this.effects=this.effects.filter(f=>f.age<f.life);
    this.stepBodies(delta,false);
    for(let left=delta;left>1e-8;){const h=Math.min(left,1/120);left-=h;
      const bodies=this.marine?.alive()??this.additionalBodies?.()??[],loads=new Map([...(this.allShips??this.ships),...bodies].map(b=>[b.id,createLoad()]));
      if(this.marine){this.marine.forces(h,loads);this.marine.integrate(h,loads);}
      else{this.addAdditionalForces?.(h,loads);this.integrateAdditionalBodies?.(h,loads);}
    }
    return scene.elapsed>=scene.duration-1e-7;
  }
  stepBodies(dt, respawn = true) {
    this.heroRuntime.step(dt);
    this.aftermath.step(dt);
    for (const actor of this.crew) {
      if (actor.water && !actor.water.swimming && !actor.water.carrierId&&(!actor.sharkForm||actor.restrained)) {
        const body = actor.water, flow = body.surfaceZ<-.01?{x:0,y:0}:this.environment.sample(body).current, decay = Math.exp(-dt * 3), travel = (1 - decay) / 3;
        const dx=flow.x*dt+(body.vx-flow.x)*travel,dy=flow.y*dt+(body.vy-flow.y)*travel;
        if(body.floor>7&&this.land)this.land.driftInPool(body,dx,dy);
        else {body.x+=dx;body.y+=dy;}
        body.vx = flow.x + (body.vx - flow.x) * decay; body.vy = flow.y + (body.vy - flow.y) * decay;
      }
      if (respawn && actor.dead && this.time >= actor.respawnAt - 1e-8 && this.ships.find(s => s.team === actor.team).phase === 'sailing') this.respawnActor(actor);
    }
  }
  emit(type, payload) {
    this.audio.event(this,type,payload);
    const event = { id: ++this.serial, type, time: this.time, ...payload };
    this.events.push(event); if (this.events.length > 30) this.events.shift();
    return event;
  }
  effect(kind, x, y, team, life = 1) {
    if(EFFECT_CUES[kind])this.audio.add(this,EFFECT_CUES[kind],{x,y,z:0},{team});
    if (this.effects.length >= 100) this.effects.shift();
    this.effects.push({ id: ++this.serial, kind, x, y, team, age: 0, life });
  }
  reloadWeapon(ship, weapon, actor, dt, held) {
    weapon.reloading = false;
    const object = objectById(weapon.id, ship);
    const requested = actor && (held || actor.reloadStationId === weapon.id);
    if (!requested || !actor || actor.dead || this.phase !== 'live' || actor.stationId !== weapon.id || actor.team !== ship.team
      || !canReachObject(actor, object) || ship.phase !== 'sailing' || ship.refit || !weaponNeedsReload(ship, weapon.id, this)) {
      if (actor?.reloadStationId === weapon.id) actor.reloadStationId = null;
      return;
    }
    actor.reloadStationId = weapon.id;
    const seconds = (object.kind === 'mortar'?MORTAR.reload:object.kind === 'harpoon' ? TUNING.harpoonReload : TUNING.cannonCooldown) * heroById(actor.heroId).reloadTime;
    weapon.reloading = true; weapon.reloadProgress = Math.min(1, weapon.reloadProgress + dt / seconds);
    weapon.cooldown = seconds * (1 - weapon.reloadProgress);
    if (weapon.reloadProgress >= 1 - 1e-8) {
      weapon.loaded = true; weapon.reloadProgress = 1; weapon.cooldown = 0; weapon.reloading = false;
      actor.reloadStationId = null;
      this.emit('reload', { team: ship.team, weaponId: weapon.id, actor: actor.id });
    }
  }
  addSailForces(ship, load) {
    for (const sail of ship.sails) {
      if (sail.deployment <= 0 || !stationOperational(ship, sail.id, 'rigging')) continue;
      const mount = localToWorld(ship, sail), velocity = pointVelocity(ship, mount), { wind } = this.environment.sample(mount);
      const normal = ship.heading + (sail.rotation ?? 0) + sail.trim + Math.PI / 2;
      const force = sailPressure({ x: wind.x - velocity.x, y: wind.y - velocity.y }, { x: Math.cos(normal), y: Math.sin(normal) }, sail.maxArea * sail.deployment);
      addForceAtPoint(load, ship, force, mount);
    }
  }
  integrateFleet(dt, controls) {
    for (const ship of this.ships) stepOars(ship, shipObjects(ship), this.crew, this.time, dt, this.phase === 'live');
    const steps = Math.max(Math.ceil(dt * 120), this.collisionSubsteps?.(dt) ?? 0), h = dt / steps;
    for (let i = 0; i < steps; i++) {
      if (this.stepWeaponProjectiles) this.damagePreviousPoses = new Map(this.ships.map(s => [s.id, { x:s.x,y:s.y,heading:s.heading }]));
      const loads = new Map([...this.ships, ...(this.additionalBodies?.() ?? [])].map(body => [body.id, createLoad()]));
      this.anchors.step(h); this.stepTethers(h, loads); this.addAdditionalForces?.(h, loads);
      // Evaluate every body's load before moving either endpoint of a shared cable.
      for (const ship of this.ships) if (ship.phase === 'sailing') {
        const load = loads.get(ship.id), force = this.anchors.forces.get(ship.id), { turn = 0 } = controls.get(ship.id) ?? {};
        if (force) { load.x += force.x; load.y += force.y; }
        load.torque += this.anchors.torques.get(ship.id) ?? 0;
        addForceAtPoint(load, ship, { x: Math.cos(ship.heading) * ship.throttle * TUNING.thrust, y: Math.sin(ship.heading) * ship.throttle * TUNING.thrust });
        this.addSailForces(ship, load);
        for (const oar of ship.oars) if (oar.force > 0) {
          const station = objectById(oar.id, ship), mount = localToWorld(ship, station);
          addForceAtPoint(load, ship, { x: Math.cos(ship.heading) * oar.force, y: Math.sin(ship.heading) * oar.force }, mount);
        }
        const steering = componentOperational(ship, 'helm', 'helm') && componentOperational(ship, 'rudder', 'rudder');
        const desiredRate = steering ? turn * .6 / (1 + Math.hypot(ship.vx, ship.vy) / 9) : 0;
        load.torque += ship.inertia * 3 * desiredRate;
        load.torque -= ship.inertia * 3 * ship.turnRate;
      }
      for (const ship of this.ships) if (ship.phase === 'sailing') {
        const { brake = false } = controls.get(ship.id) ?? {};
        integrateLoad(ship, loads.get(ship.id), h);
        const cos = Math.cos(ship.heading), sin = Math.sin(ship.heading), { current } = this.environment.sample(ship);
        const ux = ship.vx - current.x, uy = ship.vy - current.y;
        const forward = dampRelativeSpeed(ux * cos + uy * sin, ship.mass, TUNING.frontalArea, FLUID_SETTINGS.hullDrag, FLUID_SETTINGS.waterDensity, h);
        const lateral = dampRelativeSpeed(-ux * sin + uy * cos, ship.mass, TUNING.lateralArea, FLUID_SETTINGS.lateralDrag, FLUID_SETTINGS.waterDensity, h);
        const drag = brake ? Math.exp(-h * 3) : 1;
        ship.vx = (current.x + cos * forward - sin * lateral) * drag;
        ship.vy = (current.y + sin * forward + cos * lateral) * drag;
        const dx = ship.vx * h, dy = ship.vy * h;
        ship.x = clamp(ship.x + dx, 10, this.map.width - 10); ship.y = clamp(ship.y + dy, 10, this.map.height - 10);
        ship.heading = angleDelta(ship.heading + ship.turnRate * h);
        ship.distance += Math.hypot(dx, dy);
      }
      this.integrateAdditionalBodies?.(h, loads);
      this.resolveShipCollision?.();
      if (this.phase === 'live') this.stepWeaponProjectiles?.(h);
      if (this.resolveShipCollision && this.phase !== 'live') break;
    }
  }
  snapshot({immutableMetadata=false}={}) {
    const metadata=(source,revision,copy)=>immutableMetadata?snapshotMetadata(source,revision,copy):copy(source);
    return { mode: MODE.id, version: 1, time: this.time, duration: this.duration, phase: this.phase, heroLocked:this.heroLocked===true||Boolean(this.campaignPhase&&!['intro','reward','defeat','complete'].includes(this.campaignPhase)),winner: this.winner, map: this.map,landDoors:this.land?.doorState(),landPlacements:this.land?.geometry.placementState(),audio:this.audio.snapshot(this),
      oceanEffects: structuredClone(this.environment.effectsAt()), heroEffects:this.heroRuntime.snapshot(),bloodClouds: bloodSnapshot(this.bloodClouds),sinkingAftermath:this.sinkingAftermath?{...this.sinkingAftermath}:null,
      score: { ...this.score }, ships: this.ships.map(ship => {const {components,damageBounds,damageLayoutRevision,...s}=ship;return compactShipSnapshot({ ...s, repairHullSites:s.repairHullSites?.map(p=>({...p})), repairSites:repairSites(ship), components: components?metadata(components,ship.damageRevision,items=>items.map(c => ({id:c.id,hp:c.hp,maxHp:c.maxHp,destroyed:c.destroyed}))):undefined, oars: s.oars.map(o => ({ ...o })), loss: s.loss ? structuredClone(s.loss) : null, lastImpact: s.lastImpact ? { ...s.lastImpact } : null, centerOfMass: { ...s.centerOfMass }, sails: s.sails.map(sail => ({ ...sail })), layout: s.layout?metadata(s.layout,`${s.hardwareRevision}:${s.equipmentRevision}:${s.deckRevision}`,compactConstructionLayout):null, fittings: metadata(s.fittings,s.hardwareRevision,structuredClone), refit: s.refit ? structuredClone(s.refit) : null, cannons: s.cannons.map(c => ({ ...c,aim:c.aim?structuredClone(c.aim):undefined })), harpoons: s.harpoons.map(c => ({ ...c,aim:c.aim?structuredClone(c.aim):undefined })), mortars: (s.mortars??[]).map(c=>({...c,aim:c.aim?structuredClone(c.aim):undefined})), deckHoles: (s.deckHoles??[]).map(h=>({...h})), cooldown: { ...s.cooldown }, aim: { ...s.aim }, ...this.environment.sample(s) });}),
      crew: this.crew.map(({ input, inputTime, inputSequence, playerId, interactHeld, pendingMoveCancel, pendingHammer, hammerHeld, oarHeldId, refitDraft, pendingInteraction, pendingAnchorAction, pendingSailToggle, sailToggleHeld, reloadStationId, pendingReload, repairApproachId, heroEvents, gesture, held_jump, held_jumpTap, held_innate, held_card, held_utility, held_gestureStart, held_gestureCancel, held_stroke, weaponFireHeld, reloadHeld, fireBlocked, pendingLeave, landPath,landRouteJob,landRouteAt,landDoorRevision,path, pathRevision, ...c }) => ({ ...c, acknowledgedInput: c.acknowledgedInput ? { ...c.acknowledgedInput } : null,
        respawnIn: c.dead ? Math.max(0, this.ships.find(s => s.team === c.team).phase === 'sinking' ? TUNING.respawnSeconds - this.ships.find(s => s.team === c.team).sinking : c.respawnAt - this.time) : 0,
        z: c.krakenMotion?.z ?? c.z ?? (c.water ? 0 : c.lookout?.height ?? (deckHeight(c.local, this.ships.find(s => s.team === c.team)) + c.lift)), abilities:c.abilities?structuredClone(c.abilities):null,jump:c.jump?{...c.jump}:null,restrained:c.restrained?{...c.restrained}:null,supportLocal:c.supportLocal?{...c.supportLocal}:null,heroLoadout:c.heroLoadout?{...c.heroLoadout}:null,flight:c.flight?{...c.flight}:null,worldPosition:c.worldPosition?{...c.worldPosition}:null,knockdown:c.knockdown?{...c.knockdown}:null, krakenMotion:c.krakenMotion?structuredClone(c.krakenMotion):null, hammer:c.hammer?{...c.hammer}:null, repair:c.repair?{...c.repair}:null, extraction:c.extraction?{...c.extraction}:null, lookout: c.lookout ? structuredClone(c.lookout) : null, ragdoll:c.ragdoll?structuredClone(c.ragdoll):null, local: { ...c.local }, water: c.water ? { ...c.water } : null, knockback: { ...c.knockback } })),
      anchors: structuredClone(this.anchors.states),
      tethers: this.tethers.map(t => ({ ...t, anchor: { ...t.anchor },extraction:t.extraction?{...t.extraction}:undefined })), projectiles: this.projectiles.map(({hitIds,hullIds,...p}) => ({ ...p })), effects: this.effects.map(e => ({ ...e })), events: this.events.map(e => ({ ...e })) };
  }
}
