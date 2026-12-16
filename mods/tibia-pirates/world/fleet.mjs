import {HARBOR_LESSONS} from './rules.mjs';
import {randomUUID} from 'node:crypto';
import {makeShip,localToWorld,worldToLocal,shipObjects,createCaravelBlueprint} from '../naval/src/naval-core.mjs';
import {starterBoat,boatLayout,boatStats} from '../naval/src/campaign-shipyard.mjs';
import {initializeComponents,damageComponent,stationOperational,componentOperational} from '../naval/src/component-damage.mjs';
import {anchorShipView} from '../naval/src/ship-hardware.mjs';
import {shipProjectileHit} from '../naval/src/projectile-contact.mjs';
import {projectileLaunch,seaHeight} from '../naval/src/weapon-ballistics.mjs';
import {advanceBallistic,sweepCapsule3D} from '../naval/src/ballistics.mjs';
import {canReachObject} from '../naval/src/interaction.mjs';
import {deckContains,deckElevation} from '../naval/src/deck-geometry.mjs';
import {deckCells} from '../naval/src/deck-index.mjs';
import {walkable} from '../naval/src/navigation.mjs';
import {LAND_SURFACE_FLOOR} from '../naval/src/land-surfaces.mjs';
import {crewBody} from '../naval/src/ghost-crew.mjs';
import {hullGeometry,resolveHullCollision} from '../naval/src/ship-collision.mjs';

const unarmed=()=>{const boat=starterBoat(3);boat.items=boat.items.filter(i=>!['cannon','mortar','harpoon'].includes(i.kind));return boat;};
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const CLIMB_REACH=2.5,CLIMB_HEIGHT=1.6;
export class PersistentFleet{
 constructor(world){this.world=world;this.store=world.store;this.records=new Map(this.store.objects('ship').map(b=>[b.id,b]));this.sectors=new Map();this.locations=new Map();for(const b of this.records.values())this.index(b);}
 berth(city){const w=this.world;for(let radius=0;radius<=60;radius+=6)for(let n=0;n<(radius?32:1);n++){const angle=n*Math.PI/16,p={x:city.berth.x+Math.cos(angle)*radius,y:city.berth.y+Math.sin(angle)*radius,heading:city.berth.heading};if(!w.coast.blocked(p,4)&&!w.ships.some(s=>s.phase==='sailing'&&distance(s,p)<12))return p;}throw Error('The harbor is full. Launch when another vessel clears its berth.');}
 index(b){const old=this.locations.get(b.id),key=b.position?Math.floor(b.position.x/64)+':'+Math.floor(b.position.y/64):null;if(old===key)return;if(old){this.sectors.get(old)?.delete(b.id);if(!this.sectors.get(old)?.size)this.sectors.delete(old);}if(key){if(!this.sectors.has(key))this.sectors.set(key,new Set());this.sectors.get(key).add(b.id);this.locations.set(b.id,key);}else this.locations.delete(b.id);}
 forget(id){const old=this.locations.get(id);if(old)this.sectors.get(old)?.delete(id);this.locations.delete(id);this.records.delete(id);}
 boat(ship){if(ship===this.world.frame||ship.raider)return null;return this.records.get(ship.id)??this.store.object(ship.id);}
 restore(character){const b=character.boat;if(!b||b.status==='sunk')return null;if(b.owner!==character.id)throw Error('Vessel ownership changed.');this.records.set(b.id,b);const old=this.world.ships.find(s=>s.id===b.id);if(old)return old;
  const boat=b.layout??unarmed(),city=this.world.atlas.cities.find(c=>c.id===b.harbor)??this.world.atlas.cities[0];if(!city.berth)throw Error('This city has no harbor.');const ship=makeShip(b.id,false,{layout:boatLayout(boat),revision:b.recovery??0});
  Object.assign(ship,boatStats(boat),b.position??this.berth(city),{id:b.id,team:b.id,owner:b.owner,reachedMainland:Boolean(character.journey?.milestones?.mainland||b.reachedMainland),name:b.name,pvp:b.pvp===true,throttle:0,supplies:0,distance:b.distance??0});ship.hp=Math.min(b.hp,ship.maxHp);initializeComponents(ship,createCaravelBlueprint(ship));for(const saved of b.components??[]){const c=ship.components.find(p=>p.id===saved.id);if(c){c.hp=Math.max(0,Math.min(c.maxHp,saved.hp));c.destroyed=c.hp===0;}}
  for(const saved of b.sails??[]){const sail=ship.sails.find(s=>s.id===saved.id);if(sail)Object.assign(sail,saved);}for(const saved of b.weapons??[]){const weapon=ship.cannons.find(c=>c.id===saved.id);if(weapon)Object.assign(weapon,saved);}if(b.anchors)this.world.anchors.states.push(...structuredClone(b.anchors).filter(a=>!this.world.anchors.get(a)));
  if(!b.position){for(const sail of ship.sails)sail.deployment=0;this.world.anchors.states=this.world.anchors.states.filter(a=>a.shipId!==ship.id);}
  this.records.set(b.id,b);this.world.ships.push(ship);this.world.anchorFleet.set(ship.id,anchorShipView(ship));if(!b.position&&ship.fittings.anchors[0])this.world.anchors.activate({shipId:ship.id,partId:ship.fittings.anchors[0].id});return ship;
 }
 replaceAnchor(actor){const w=this.world,ship=w.actorHome(actor),object=shipObjects(ship).find(o=>o.id===actor.stationId),fail=error=>({ok:false,error});
  if(actor.dead||actor.water||actor.flight||!this.permission(actor,ship)||ship.phase!=='sailing'||object?.kind!=='anchor'||!canReachObject(actor,object,ship))return fail('Use your vessel’s anchor station first.');
  if(!stationOperational(ship,object.id,'anchor'))return fail('Repair the anchor mount and windlass first.');const ref={shipId:ship.id,partId:object.id},active=w.anchors.get(ref),lost=!componentOperational(ship,object.id,'anchor-body')||!componentOperational(ship,object.id,'anchor-cable');
  if(active?.phase!=='broken'&&(active||!lost))return fail('This anchor does not need replacement.');
  try{w.update(actor,c=>{w.store.removeItem(c,'world:fitting',object.material==='chain'?2:1);if(object.material!=='chain')w.store.removeItem(c,2120,1);});}catch(error){return fail(error.message);}
  if(active)w.anchors.replace(ref);for(const c of ship.components??[])if(c.objectId===object.id&&['anchor-body','anchor-cable'].includes(c.role)){c.hp=c.maxHp;c.destroyed=false;}ship.damageRevision++;this.capture(ship);return {ok:true};
 }
 capture(ship){const b=this.boat(ship);if(!b)return;
  ship.reachedMainland||=Boolean(this.world.character(b.owner)?.journey?.milestones?.mainland);
  Object.assign(b,{position:{x:ship.x,y:ship.y,heading:ship.heading},hp:ship.hp,maxHp:ship.maxHp,distance:ship.distance,reachedMainland:ship.reachedMainland,pvp:ship.pvp,sails:ship.sails.map(({id,deployment,trim,previousDeployment})=>({id,deployment,trim,previousDeployment})),weapons:ship.cannons.map(({id,loaded,cooldown,reloadProgress})=>({id,loaded,cooldown,reloadProgress})),anchors:structuredClone(this.world.anchors.states.filter(a=>a.shipId===ship.id)),status:ship.phase==='sailing'?'afloat':'sunk',components:ship.components.map(c=>({id:c.id,hp:c.hp}))});this.store.putObject('ship',b);this.records.set(b.id,b);this.index(b);return b;}
 synchronize(character){if(!character.boat)return;const ship=this.world.ships.find(s=>s.id===character.boat.id);if(ship)character.boat={...character.boat,...this.capture(ship)};else{const saved=this.store.object(character.boat.id);if(saved)character.boat=saved;}}
 permission(actor,ship){const b=ship&&this.boat(ship);return Boolean(b&&(b.owner===actor.id||b.crew.includes(actor.id)));}
 occupants(ship){return this.world.crew.filter(a=>!a.terrainSupport&&!a.water&&(a.activeShipId===ship.id||a.supportShipId===ship.id));}
 consent(ship){const b=this.boat(ship);return b?.pvp===true&&this.occupants(ship).every(a=>this.world.character(a.id)?.pvp===true);}
 canDamage(actor,ship){const w=this.world;if(ship.raider)return ship.phase==='sailing'&&!w.safe(actor)&&!w.safePoint({x:ship.x,y:ship.y,z:.85});const b=this.boat(ship),source=w.ships.find(s=>s.id===actor.activeShipId);return b&&b.owner!==actor.id&&w.character(actor.id)?.pvp===true&&this.consent(ship)&&(!source||this.consent(source))&&!w.safe(actor)&&!w.safePoint({x:ship.x,y:ship.y,z:.85});}
 swimLanding(actor,ship){
  const w=this.world,p=actor.water;
  if(!p?.swimming||p.diving||p.floor!==LAND_SURFACE_FLOOR||actor.dead||actor.flight)return null;
  const origin=worldToLocal(ship,p),sea=seaHeight(w,ship);
  let best=null,nearest=Infinity,objects;
  for(const cell of deckCells(ship)){
   const gap=distance(cell,origin);
   if(gap>CLIMB_REACH||gap>=nearest)continue;
   const local={x:cell.x,y:cell.y,z:deckElevation(cell,ship)},height=sea+local.z;
   if(Math.abs(height-p.surfaceZ)>CLIMB_HEIGHT||!walkable(local,objects??=shipObjects(ship),ship))continue;
   const end={...localToWorld(ship,local),z:height,floor:p.floor};
   if(!w.land.clearance(end)||w.land.ray({...p,z:p.surfaceZ+.5},{...end,z:height+.5}))continue;
   best=local;nearest=gap;
  }
  return best;
 }
 boardingShipId(actor){
  if(!actor.water?.swimming)return;
  const c=this.world.character(actor.id);
  if(c.boat)return this.world.ships.find(s=>s.phase==='sailing'&&this.permission(actor,s)&&c.pvp===this.boat(s).pvp&&this.swimLanding(actor,s))?.id;
 }
 board(actor,id){const w=this.world,ship=w.ships.find(s=>s.id===id&&s.phase==='sailing'),c=w.character(actor.id);if(!this.permission(actor,ship))throw Error('The owner must invite you to this vessel.');if(!c.boat)throw Error('Finish your own island preparations before joining a voyage.');
  if(c.pvp!==this.boat(ship).pvp)throw Error('Captain and passengers must have matching PvP consent.');
  if(actor.water){
   const landing=this.swimLanding(actor,ship);
   if(!landing)throw Error('Swim closer to a clear edge of the deck to climb aboard.');
   return this.attach(actor,ship,landing);
  }
  const p=w.point(actor),local={...worldToLocal(ship,p),z:p.z-seaHeight(w,ship)},z=deckElevation(local,ship);if(!deckContains(local,ship)||Math.abs(local.z-z)>.25||actor.flight)throw Error('Walk onto the deck, jump across, or swim alongside to climb aboard.');
  this.attach(actor,ship,{...local,z});
 }
 attach(actor,ship,local){const w=this.world,z=deckElevation(local,ship);if(!this.permission(actor,ship)||!deckContains(local,ship)||w.character(actor.id).pvp!==this.boat(ship).pvp)throw Error('This deck support is unavailable.');w.releaseActor(actor);Object.assign(actor,{activeShipId:ship.id,team:ship.team,terrainSupport:null,groundSurface:null,worldPosition:null,supportShipId:null,supportLocal:null,local:{...local,z},z,water:null,flight:null});w.heroRuntime.sync(actor,{...localToWorld(ship,local),z:seaHeight(w,ship)+z});this.boat(ship).trial.boarded=true;}
 collisions(){const w=this.world;for(let i=0;i<w.ships.length;i++)for(let j=i+1;j<w.ships.length;j++){const a=w.ships[i],b=w.ships[j];if(a.phase!=='sailing'||b.phase!=='sailing')continue;const contact=resolveHullCollision(a,b);if(!contact||contact.energyLost<=0)continue;for(const [target,source,damage]of [[a,b,contact.damageA],[b,a,contact.damageB]]){const actor=this.occupants(source).find(v=>this.permission(v,source));if(actor&&this.canDamage(actor,target)){target.hp=Math.max(0,target.hp-damage);w.character(actor.id).combatUntil=w.epoch()+60;const record=this.boat(target);if(record)record.combatUntil=w.epoch()+60;for(const member of this.occupants(target))w.character(member.id).combatUntil=w.epoch()+60;if(!target.hp)this.sink(target);}}}}
 fire(actor,command){const w=this.world,ship=w.ships.find(s=>s.id===actor.activeShipId),weapon=ship?.cannons.find(c=>c.id===command.weaponId),object=shipObjects(ship).find(o=>o.id===weapon?.id),aim=command.aim;
  if(!this.permission(actor,ship)||!weapon||actor.stationId!==weapon.id||!canReachObject(actor,object,ship)||!weapon.loaded||ship.phase!=='sailing'||!stationOperational(ship,weapon.id,'cannon'))throw Error('Use an operational loaded cannon station first.');
  if(!aim||!['x','y','z'].every(k=>Number.isFinite(aim[k]))||aim.x<0||aim.y<0||aim.x>w.map.width||aim.y>w.map.height||Math.abs(aim.z)>40)throw Error('Choose a valid cannon aim point.');
  const c=w.character(actor.id);if(c.pvp&&this.occupants(ship).some(a=>!w.character(a.id).pvp))throw Error('Neutral passengers keep this vessel peaceful.');let applied=false;
  this.store.transact(w.owner(actor.id),actor.id,command.receipt,command,d=>{this.store.removeItem(d,'world:cannonball',1);d.combatUntil=w.epoch()+60;applied=true;return {ok:true};});if(!applied)return {ok:true};w.characters.set(actor.id,this.store.character(w.owner(actor.id),actor.id));
  const launch=projectileLaunch(w,ship,weapon,'cannon',{aimX:aim.x,aimY:aim.y,aimZ:aim.z});weapon.loaded=false;weapon.reloadProgress=0;weapon.cooldown=4.5;w.projectiles.push({id:'world-cannon:'+randomUUID(),kind:'cannon',shotType:'explosive',team:ship.team,attackerId:actor.id,damage:90,...launch});w.effect('muzzle',launch.x,launch.y,ship.team,.6);w.effects.at(-1).z=launch.z;return {ok:true};
 }
 projectileStep(dt){const w=this.world;w.projectiles=w.projectiles.filter(p=>{const from={x:p.x,y:p.y,z:p.z},end=advanceBallistic(p,dt),hits=[],add=(t,object)=>{if(t!==null&&t>=0&&t<=1)hits.push({t,...object});};
  const x0=Math.min(p.x,end.x),x1=Math.max(p.x,end.x),y0=Math.min(p.y,end.y),y1=Math.max(p.y,end.y);
  const nearby=(q,r)=>q.x+r>=x0&&q.x-r<=x1&&q.y+r>=y0&&q.y-r<=y1;
  const land=w.land.ray(p,end);if(land)add(land.t,{terrain:true});for(const s of w.ships)if(s.team!==p.team&&s.phase==='sailing'){
   const b=s.damageBounds;
   const radius=Math.max(hullGeometry(s).radius,b?Math.hypot(Math.max(-b.left,b.right),Math.max(-b.bottom,b.top)):0)+1;
   if(!nearby(s,radius))continue;
   const hit=shipProjectileHit(w,s,p,end);if(hit)add(hit.entry,{ship:s,hit});}
  for(const a of w.crew)if(!a.dead&&a.id!==p.attackerId){const q=w.point(a),body=crewBody(a);if(!nearby(q,body.radius))continue;add(sweepCapsule3D(p,end,{...q,z:q.z+.2},{...q,z:q.z+body.height-.2},body.radius??.25),{actor:a});}
  for(const m of w.monsters.values())if(m.vessel!==p.team&&nearby(m,.35))add(sweepCapsule3D(p,end,m,{...m,z:m.z+1},.35),{monster:m});hits.sort((a,b)=>a.t-b.t);const first=hits[0];Object.assign(p,end);p.age+=dt;
  if(first){const impact={x:from.x+(end.x-from.x)*first.t,y:from.y+(end.y-from.y)*first.t,z:from.z+(end.z-from.z)*first.t};if(p.raider){if(first.ship)w.ocean.impact(p,first.ship,impact,first.hit);}else this.explode(p,impact,first);return false;}return p.age<p.ttl&&p.z>-.2;
 });}
 explode(projectile,point,first){const w=this.world,a=w.crew.find(a=>a.id===projectile.attackerId);if(!a)return;w.effect('explosion',point.x,point.y,projectile.team,1);w.effects.at(-1).z=point.z;
  for(const target of w.crew){const p=w.point(target),r=Math.hypot(p.x-point.x,p.y-point.y,p.z+.6-point.z);if(r<3.6&&Math.abs(p.z+.6-point.z)<1.2&&!w.land.ray(point,{...p,z:p.z+.6}))w.hurt(target,90*(1-r/3.6),a);}
  for(const m of [...w.monsters.values()]){const r=Math.hypot(m.x-point.x,m.y-point.y,m.z+.5-point.z);if(r<3.6&&Math.abs(m.z+.5-point.z)<1.2&&!w.land.ray(point,{...m,z:m.z+.5}))w.hitMonster(a,m,Math.floor(90*(1-r/3.6)),'physical');}
  for(const ship of w.ships)if(this.canDamage(a,ship)&&distance(ship,point)<8&&!w.land.ray(point,{x:ship.x,y:ship.y,z:.85})){const hit=ship===first.ship?first.hit:shipProjectileHit(w,ship,{...point,z:point.z+1},{...point,z:point.z-1});this.damageHull(ship,45,hit,point,projectile);}
 }
 damageHull(ship,damage,hit,point,projectile){
  const w=this.world;
  if(hit?.component)damageComponent(w,ship,hit.component.id,projectile.damage,projectile.team,point,{x:projectile.vx,y:projectile.vy});
  ship.hp=Math.max(0,ship.hp-damage);
  const b=this.boat(ship);if(b)b.combatUntil=w.epoch()+60;
  for(const member of this.occupants(ship))w.character(member.id).combatUntil=w.epoch()+60;
  if(!ship.hp)this.sink(ship);
 }
 sink(ship){const w=this.world;if(ship.raider){w.ocean.sink(ship);return;}const b=this.boat(ship);if(!b||b.status==='sunk')return;this.store.atomic(()=>{const cargo=b.cargo;Object.assign(b,{status:'sunk',hp:0,cargo:[],position:{x:ship.x,y:ship.y,heading:ship.heading}});this.store.putObject('ship',b);if(cargo.length)this.store.putObject('corpse',{id:'salvage:'+b.id+':'+(b.recovery??0),owner:b.owner,name:b.name+' cargo',position:{x:ship.x,y:ship.y,z:0},items:cargo,expires:w.epoch()+1200,protectedUntil:0});});ship.phase='sinking';ship.sinking=0;ship.throttle=0;this.records.set(b.id,b);const owner=w.character(b.owner);if(owner)owner.boat=structuredClone(b);for(const a of this.occupants(ship))w.overboard(a,ship,'ship-sunk');}
 update(dt){const w=this.world;for(const ship of w.ships){if(ship.phase==='sinking'){ship.sinking+=dt;if(ship.sinking>=10)ship.phase='inactive';continue;}if(ship.raider)continue;if(!this.occupants(ship).some(a=>a.stationId==='helm'&&w.time-a.inputTime<.65))ship.throttle=0;const b=this.boat(ship);if(!b)continue;
   for(const c of ship.cannons){c.cooldown=Math.max(0,c.cooldown-dt);const actor=this.occupants(ship).find(a=>a.stationId===c.id);if(actor)w.reloadWeapon(ship,c,actor,dt,false);}
   const city=w.atlas.cities.find(c=>c.id==='rookgaard'),trial=b.trial??={},nearBay=distance(ship,city.berth);if(nearBay>14&&nearBay<45)trial.buoy=true;if(nearBay<12&&trial.buoy&&Math.hypot(ship.vx,ship.vy)<.4)trial.returned=true;
   b.departureReady=HARBOR_LESSONS.every(([key])=>trial[key]);
  }
 }
 activate(){const w=this.world,nearby=new Set();for(const a of w.crew){const p=w.point(a),sx=Math.floor(p.x/64),sy=Math.floor(p.y/64);for(let x=sx-2;x<=sx+2;x++)for(let y=sy-2;y<=sy+2;y++)for(const id of this.sectors.get(x+':'+y)??[])nearby.add(id);}for(const id of nearby){const b=this.records.get(id);if(!b)continue;if(b.status==='sunk'||w.ships.some(s=>s.id===b.id)||!b.position)continue;if(w.crew.some(a=>distance(w.point(a),b.position)<100))this.restore({id:b.owner,boat:b});}
  for(const s of [...w.ships])if(!s.raider&&!w.crew.some(a=>distance(w.point(a),s)<110)&&!this.occupants(s).length){this.capture(s);w.ships=w.ships.filter(v=>v!==s);w.anchorFleet.delete(s.id);}
 }
 close(){for(const ship of this.world.ships)this.capture(ship);}
}
