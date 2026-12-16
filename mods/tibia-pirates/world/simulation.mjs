import {actorFloor,pointFloor,withinFloorReach} from '../naval/src/actor-floors.mjs';
import {heldHands} from './web/held-hands.mjs';
import {projectFixtures,visibleLight} from './web/lighting.mjs';
import {bloodSnapshot} from '../naval/src/crew-aftermath.mjs';
import {OCEAN_RISE,worldOpenings,worldWater,enterWorldWater,swimWorld,checkWaterFooting,creatureCanStand} from './water.mjs';
import {OceanEncounters} from './ocean-encounters.mjs';
import {WorldFishing} from './fishing.mjs';
import {WorldBodies} from './bodies.mjs';
import {randomUUID} from 'node:crypto';
import {NavalWorld,makeShip,crewLife,sanitizeInput,localToWorld,worldToLocal,shipObjects,createCaravelBlueprint,angleDelta} from '../naval/src/naval-core.mjs';
import {CoastalWorld} from '../naval/src/coastal-map.mjs';
import {surfaceHeight,bindLandMap,sweepSolid,groundQueryFloor} from '../naval/src/land-world.mjs';
import {floorAtHeight,landFloorHeight,LAND_SLAB_THICKNESS,LAND_LAST_FLOOR} from '../naval/src/land-surfaces.mjs';
import {migrateVerticalLayout} from './vertical-layout.mjs';
import {starterBoat,boatLayout,boatStats,editBoat} from '../naval/src/campaign-shipyard.mjs';
import {initializeComponents} from '../naval/src/component-damage.mjs';
import {anchorShipView} from '../naval/src/ship-hardware.mjs';
import {compactConstructionLayout} from '../naval/src/ship-construction.mjs';
import {summarizeSails,setSailDeployment} from '../naval/src/sail-rigging.mjs';
import {normalizeCharacter} from '../naval/src/tibiaweb-character.mjs';
import {RpgRules,canHarm} from './rpg.mjs';
import {WORLD_BALANCE} from './balance.mjs';
import {worldContent,QUESTS} from './content.mjs';
import {WorldMechanisms} from './mechanisms.mjs';
import {PersistentFleet} from './fleet.mjs';
import {deckContains} from '../naval/src/deck-geometry.mjs';
import {blockPhysical,isDamageSpell,tileDistance} from './combat.mjs';
import {creatureDefenses,creatureAttack,creatureTargets,creatureSpeed,creatureFields} from './creatures.mjs';
import {snapshotMetadata} from '../naval/src/snapshot-metadata.mjs';
import {compactShipSnapshot} from '../naval/src/snapshot-codec.mjs';
import {reefCrab,reefCrabFooting,ReefCrabHabitat,scuttle} from './reef-crabs.mjs';
import {WorldItems} from './transfers.mjs';
import {WorldMapItems} from './map-items.mjs';
import {WorldInteractions} from './interactions.mjs';
import {WorldChat} from './chat.mjs';

const MOVEMENT=new Set(['moveX','moveY','run','dive','jump','jumpTap','lookYaw','landTarget','cancelWalk','walkToX','walkToY','walkToDeck','leaveStation','forward','turn','trim','sails','autoTrim','row','toggleSail','anchorAction','useHeld','targetId']);
const publicActor=a=>Object.fromEntries(['id','name','character','nativeLooktype','activeShipId','team','role','local','worldPosition','terrainSupport','groundSurface','supportShipId','supportLocal','facing','moving','running','walking','moveVelocity','locomotionMultiplier','z','flight','jump','landedAt','water','lift','knockback','knockdown','stationId','nearbyId','nearbyDoor','acknowledgedInput','respawnSerial','dead','hp','maxHp','pvp','weaponSwing','actionFacing','landNotice','landNoticeAt','landLoading'].filter(k=>a[k]!==undefined).map(k=>[k,a[k]]));
const spatial=p=>Math.floor(p.x/32)+':'+Math.floor(p.y/32)+':'+(p.floor??floorAtHeight(p.z));
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const actorSightRadius=24;
const actorEyeHeight=1.4;
const sameFloor=(a,b)=>Math.abs(a.z-b.z)<1.1;

/** Persistent actors and owned hulls share traversal/force integration, never match teams or rewards. */
export class PersistentWorld extends NavalWorld{
 constructor({store,atlas,classic,now=Date.now,random=Math.random}={}){
  const bare=starterBoat(3);bare.items=bare.items.filter(i=>!['cannon','mortar','harpoon'].includes(i.kind));
  super({teams:['world-origin'],crewSize:1,bots:false,shipLoadouts:{'world-origin':{layout:boatLayout(bare)}},oceanEffects:{seaState:'rippled',windScale:.2,currentScale:.2,vortex:null,vortexSpawn:{chance:0,duration:0}}});
  this.frame=this.ships[0];Object.assign(this.frame,{x:0,y:0,heading:0,vx:0,vy:0,phase:'inactive'});this.template=this.crew[0];this.ships=[];this.crew=[];this.teams=[];this.anchorFleet.clear();
  this.store=store;this.atlas=atlas;this.now=now;this.random=random;this.rpg=new RpgRules(store,atlas.data,{classic,random});this.characters=new Map();this.accounts=new Map();this.disconnected=new Set();this.monsters=new Map();this.respawns=new Map(store.objects('spawn').map(s=>[s.id,s.until]));this.spawnIndex=new Map();this.nextThink=0;this.nextSave=0;this.creatures=[];this.closed=false;
  this.coast=new CoastalWorld(this,atlas.profile,{spawnShips:false});this.environment.effects={...this.environment.effects,seaLevel:(this.environment.effects.seaLevel??0)+OCEAN_RISE};this.mechanisms=new WorldMechanisms(this.land.geometry,store,atlas,()=>this.epoch());this.land=this.mechanisms.attach();bindLandMap(this);
  this.verticalMigration=migrateVerticalLayout(store,this.land);
  this.content=worldContent(atlas,this.land);this.species=new Map(atlas.data.monsters.map(m=>[m.id,m]));
  this.species.set(reefCrab.id,reefCrab);this.reefCrabs=new ReefCrabHabitat();
  for(const s of atlas.data.spawns){const key=spatial(s);if(!this.spawnIndex.has(key))this.spawnIndex.set(key,[]);this.spawnIndex.get(key).push(s);}
  this.heroRuntime.enemy=()=>false;
  this.fleet=new PersistentFleet(this);this.ocean=new OceanEncounters(this);this.fishing=new WorldFishing(this);this.items=new WorldItems(this);this.interactions=new WorldInteractions(this);this.chat=new WorldChat(this);this.nativeItems=new WorldMapItems(this);bindLandMap(this);
  this.bodies=new WorldBodies(this);
  let previousLights,fixtureIndex;
  this.findLights=(point,floor,last=floor)=>{
   const lights=this.land.geometry.currentPlacements()?.lights;
   if(!fixtureIndex||lights!==previousLights){fixtureIndex=projectFixtures(atlas.data.fixedLights,lights);previousLights=lights;}
   return fixtureIndex(point,floor,last);
  };this.fields=new Map();this.hazards=new Map();for(const h of atlas.data.mechanisms??[])if(h.kind==='hazard'){const key=Math.floor(h.point.x)+':'+Math.floor(h.point.y)+':'+floorAtHeight(h.point.z);if(!this.hazards.has(key))this.hazards.set(key,[]);this.hazards.get(key).push(h);}
 }
 epoch(){return this.now()/1000;}
 actorHome(a){return this.ships.find(s=>s.id===a.activeShipId)??this.frame;}
 point(a){return this.heroRuntime.point(a);}
 active(id){const a=this.crew.find(a=>a.id===id);if(!a)throw Error('Enter this character in the world first.');return a;}
 character(id){return this.characters.get(id);}
 join(account,id,{resume=false}={}){
  if(resume&&this.accounts.get(account)===id&&this.disconnected.has(id)){this.store.character(account,id);const a=this.active(id);this.releaseActor(a);a.connected=true;a.inputSequence=-1;a.acknowledgedInput=null;this.disconnected.delete(id);this.store.heartbeat(account,this.epoch());return a;}
  if(this.crew.length>=WORLD_BALANCE.players)throw Error('This world is full.');if(this.accounts.has(account)||this.characters.has(id))throw Error('This account already has an active character.');
  const c=this.store.character(account,id);this.store.acquire(account,id,'world',this.epoch());
  const a={...structuredClone(this.template),...crewLife('adventurer'),id:c.id,playerId:c.id,team:c.id,bot:false,name:c.name,heroId:'adventurer',character:normalizeCharacter({...c,outfit:c.outfit},true),hp:c.hp,maxHp:c.maxHp,pvp:c.pvp,input:sanitizeInput({}),inputTime:-10,abilities:{buffs:[],innateAt:0,cardAt:0,netCharges:0},heroEvents:[],local:{x:0,y:0},path:[],landPath:[],acknowledgedInput:null};
  this.characters.set(id,c);this.accounts.set(account,id);this.crew.push(a);
  const p=c.position&&this.land.support(c.position)&&this.land.clearance(c.position)?c.position:this.respawnPoint(c);
  try{
   const loweredShelf=!c.support&&c.position?.floor===7&&p!==c.position&&this.land.geometry.oceanProfile&&this.land.coveredOcean(c.position);
   const water=c.position&&(c.support?.kind==='water'||loweredShelf)&&worldWater(this,c.position,c.support?.floor??7);
   const climb=c.support?.kind==='ladder'&&c.position&&this.land.ladderMove(c.position,{x:0,y:0},0,0,c.support.id);
   if(climb&&!climb.loading&&!climb.blockedIds.length&&climb.support.id===c.support.id&&Math.hypot(climb.point.x-c.position.x,climb.point.y-c.position.y,climb.point.z-c.position.z)<.001)this.place(a,climb.point,climb.support);
   else if(water)enterWorldWater(this,a,c.position,water,c.support?.diving===true);else this.place(a,p);
  }catch(error){this.characters.delete(id);this.accounts.delete(account);this.crew=this.crew.filter(v=>v.id!==id);this.store.release(account,id);throw error;}if(c.boat&&c.boat.status!=='sunk')this.restoreBoat(c);if(c.support?.kind==='ship'){const b=this.fleet.records.get(c.support.shipId),ship=b&&b.status!=='sunk'?this.restoreBoat({id:b.owner,boat:b}):null;if(ship&&this.permission(a,ship)&&c.pvp===b.pvp&&deckContains(c.support.local,ship))this.fleet.attach(a,ship,c.support.local);}return a;
 }
 owner(id){const entry=[...this.accounts].find(([,value])=>value===id);if(!entry)throw Error('Character session ended.');return entry[0];}
 place(a,p,ladder=null){const support=ladder??this.land.support(p);if(!support||!ladder&&!this.land.clearance({...p,z:support.z}))throw Error('No clear ground at this location.');
  this.interactions?.cancel(a,{attack:true});a.selectedTarget=null;this.releaseActor(a);Object.assign(a,{...crewLife('adventurer'),hp:this.character(a.id)?.hp??a.hp,maxHp:this.character(a.id)?.maxHp??a.maxHp,terrainSupport:support.id,groundSurface:{id:support.id,floor:support.floor},worldPosition:{...p,z:support.z},flight:null,supportLocal:null,supportShipId:null,activeShipId:null,team:a.id,heroEvents:[],actionFacing:null});this.heroRuntime.sync(a,{...p,z:support.z});a.respawnSerial=(a.respawnSerial??0)+1;
 }
 flush(id){const c=this.character(id),a=this.active(id);if(!a.flight&&!a.dead){const {x,y,z}=this.point(a);c.position={x,y,z,...(a.groundSurface?{floor:a.groundSurface.floor}:{})};c.support=a.water?{kind:'water',floor:a.water.floor,...(a.water.diving?{diving:true}:{})}:String(a.terrainSupport).startsWith('ladder:')?{kind:'ladder',id:a.terrainSupport}:a.activeShipId&&!a.terrainSupport?{kind:'ship',shipId:a.activeShipId,local:{...a.local}}:null;}if(c.position)c.map=[...new Set([...c.map,spatial({...c.position,floor:a.water?.floor??a.groundSurface?.floor})])].slice(-2048);this.fleet.synchronize(c);return this.store.save(this.owner(id),c);}
 update(a,change){this.flush(a.id);const c=this.store.change(this.owner(a.id),a.id,change);this.characters.set(a.id,c);if(c.boat)this.fleet.records.set(c.boat.id,c.boat);a.hp=c.hp;a.maxHp=c.maxHp;a.pvp=c.pvp;return c;}
 disconnect(id){const a=this.active(id);this.interactions.cancel(a,{attack:true});a.connected=false;this.releaseActor(a);this.flush(id);if(this.character(id).combatUntil>this.epoch()){this.disconnected.add(id);return false;}this.leave(id);return true;}
 leave(id){const a=this.active(id),account=this.owner(id);this.flush(id);this.releaseActor(a);this.bodies.index.remove(id);this.crew=this.crew.filter(v=>v!==a);this.accounts.delete(account);this.chat.forget(id);this.characters.delete(id);this.disconnected.delete(id);this.store.release(account,id);}
 input(id,value,sequence=0){
  const a=this.active(id);if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!MOVEMENT.has(k))||!Number.isSafeInteger(sequence)||sequence<0)throw Error('Only MMO movement intentions are accepted.');
  if(sequence<=(a.inputSequence??-1))return false;const input=sanitizeInput(value);input.dive=value.dive===true;if(a.dead){a.input=sanitizeInput({});a.inputSequence=sequence;return true;}
  if(input.cancelWalk||input.jump||input.landTarget||input.walkToX!==null||Math.hypot(input.moveX,input.moveY)>.01)this.interactions.cancel(a);
  a.input=input;a.inputTime=this.time;if(input.moveX||input.moveY||input.forward||input.turn||input.jump||input.dive||input.landTarget)a.lastAction=this.time;a.inputSequence=sequence;this.heroRuntime.receive(a,input);
  if(input.cancelWalk){a.heroEvents=[];a.held_jump=false;}
  if(input.cancelWalk||input.jump||Math.hypot(input.moveX,input.moveY)>.01){this.land.cancelRoute(a.id);a.landDestination=null;a.landPath=[];}
  if(input.landTarget&&a.terrainSupport){const t=input.landTarget,s=this.land.geometry.query(t.x,t.y,t.x,t.y).surfaces.find(v=>v.id===t.surfaceId);if(s){a.landDestination={x:t.x,y:t.y,z:surfaceHeight(s.r,t.x,t.y)};this.heroRuntime.routeLand(a,this.point(a));}}
  if(input.walkToX!==null&&!a.terrainSupport&&a.activeShipId)this.setDestination(a,{x:input.walkToX,y:input.walkToY});
  if(input.leaveStation)a.stationId=null;if(input.toggleSail&&!a.sailToggleHeld)a.pendingSailToggle={stationId:a.stationId,time:this.time};a.sailToggleHeld=input.toggleSail;
  if(input.anchorAction)a.pendingAnchorAction=input.anchorAction;return true;
 }
 stepHammer(a){a.hammer=a.pendingHammer=null;}
 resolveShipCollision(){this.coast.resolve();this.fleet.collisions();}
 collisionSubsteps(dt){return this.coast.substeps(dt);}
 stepTethers(dt,loads){if(this.tethers.length)this.ocean.tethers(dt,loads);}
 restoreBoat(c){return this.fleet.restore(c);}
 permission(a,ship){return this.fleet.permission(a,ship);}
 canTraverseShip(a,ship){const c=this.character(a.id),b=this.fleet.boat(ship);if(!c?.boat||!b)return false;if(this.permission(a,ship))return c.pvp===b.pvp;return c.pvp&&this.fleet.consent(ship)&&!this.safe(a)&&!this.safePoint({x:ship.x,y:ship.y,z:.85});}
 board(a,shipId){return this.fleet.board(a,shipId);}
 canDamageShip(a,ship){return this.fleet.canDamage(a,ship);}
 sinkShip(ship){return this.fleet.sink(ship);}
 objectForDamage(id,ship){return shipObjects(ship).find(o=>o.id===id);}
 deckForDamage(point,ship){return deckContains(point,ship);}
 stepWeaponProjectiles(dt){this.fleet.projectileStep(dt);}
 anchorCommand(playerId,action){const result=action==='replace'?this.fleet.replaceAnchor(this.crew.find(v=>v.playerId===playerId)):super.anchorCommand(playerId,action);if(result.ok){const a=this.crew.find(v=>v.playerId===playerId),b=this.fleet.boat(this.actorHome(a));if(b)b.trial.anchor=true;}return result;}
 near(a,p,radius=3){const q=this.point(a);return !a.dead&&!a.flight&&!a.water&&distance(q,p)<=radius&&sameFloor(q,p)&&!this.land.ray({...q,z:q.z+1.2},{...p,z:p.z+1.2});}
 safe(a){return this.safePoint(this.point(a));}
 safePoint(p){const rook=this.rookSafeCenter??=this.atlas.source({x:32100,y:32150,z:7});return p.x>=rook.x-120&&p.x<=rook.x+130&&p.y>=rook.y-160&&p.y<=rook.y+150||this.atlas.cities.slice(1).some(c=>distance(p,c.point)<22&&sameFloor(p,c.point))||this.content.npcs.some(n=>n.role==='healer'&&distance(p,n.point)<12&&sameFloor(p,n.point));}
 protected(a,p=this.point(a)){return this.content.npcs.some(n=>n.role==='healer'&&distance(p,n.point)<7&&sameFloor(p,n.point));}
 nearest(a){return [...this.content.npcs,...this.content.objects].filter(n=>this.near(a,n.point,3)).sort((n,m)=>distance(this.point(a),n.point)-distance(this.point(a),m.point))[0]??null;}
 requireNpc(a,id,roles){const npc=this.content.npcs.find(n=>n.id===id);if(!npc||!roles.includes(npc.role)||!this.near(a,npc.point))throw Error('Speak to the appropriate nearby NPC on this floor.');return npc;}
 command(id,command){
  const a=this.active(id),c=this.character(id),now=this.epoch();if(!command||typeof command!=='object'||Array.isArray(command))throw Error('Invalid RPG command.');if(a.dead)throw Error('Wait until you return to the temple.');
  if(command.action==='select')return this.interactions.select(a,command.targetId);
  if(command.action==='attack')return this.interactions.attack(a,command.targetId);
  if(command.action==='follow')return this.interactions.follow(a,command.targetId);
  if(command.action==='chat')return this.chat.send(a,command);
  if(command.action==='chat-join')return this.chat.join(id,command.channel,command.joined??true);
  if(command.action==='chase')return this.interactions.chase(a,command.enabled);
  if(command.action==='approach')return this.interactions.approach(a,command);
  if(['transfer-item','move-item','drop-item','loot','depot','cargo'].includes(command.action))return this.items.transfer(a,command);
  if(command.action==='open-container')return this.items.open(a,command.location,command.receipt);
  if(command.action==='close-container')return this.items.close(a,command.location);
  if(command.action==='inspect')return this.items.inspect(a,command.target);
  if(command.action==='use-with')return this.interactions.useWith(a,command);
  if(command.action==='use-item')return this.items.use(a,command);
  const continuedPath=a.landPath,continuedRevision=a.landDoorRevision,continuedRoute=command.action==='interact'?a.landDestination:null;
  a.lastAction=this.time;const action=command.action;
  if(action==='game-check'){if(!this.safe(a)||c.combatUntil>now||a.water||a.flight)throw Error('Reach a safe town and leave combat before entering a separate game.');return {ok:true};}
  if(action==='target')return this.interactions.attack(a,command.targetId);
  if(action==='cancel'){this.interactions.cancel(a,{attack:true});this.releaseActor(a);return {ok:true};}
  if(action==='interact'){
   const object=[...this.content.npcs,...this.content.objects].find(n=>n.id===command.targetId)??(!command.targetId?this.nearest(a):null);
   if(object){if(!this.near(a,object.point))throw Error('Walk closer on the same floor.');if(object.role)return {ok:true,npc:this.dialogue(a,object)};return this.useObject(a,object,command.receipt);}
   if(!a.terrainSupport){if(!this.permission(a,this.actorHome(a)))throw Error('You are a passenger.');return {ok:super.interact(id,command.targetId)};}
   const p=this.point(a),target=this.land.interaction(p,command.targetId);if(!target)throw Error('No reachable interaction here.');const occupants=this.crew.filter(v=>v!==a&&!v.dead).map(v=>this.point(v));
   if(target.kind==='door'&&target.restricted&&!this.mechanisms.state.keys.includes(target.id)){const door=this.atlas.data.mechanisms?.find(m=>m.id===target.id&&m.kind==='key-door'),key=door&&c.items.find(i=>i.actionId===door.actionId&&!this.store.inDepot(c,i));if(!key)throw Error(door?.actionId===101?'This door has no available key and remains sealed.':'This door requires its matching key or existing quest permission.');this.mechanisms.unlock(target.id,key);}
   let use;if(target.kind==='door')use=this.land.useDoor(target.id,p,[p,...occupants],this.time);else{if(target.kind==='rope'&&!this.store.amount(c,2120))throw Error('You need a rope.');use=this.land.usePassage(target.id,p,occupants);}if(!use.ok)throw Error(use.message);if(use.point)this.place(a,use.point);if(continuedRoute){a.landDestination=continuedRoute;if(!use.point||continuedPath?.waitingPassage!==target.id||!this.heroRuntime.continueLand(a,this.point(a),continuedPath,continuedRevision))this.heroRuntime.routeLand(a,this.point(a));}return {ok:true,message:use.message};
  }
  if(action==='board'){this.board(a,command.shipId??c.boat?.id);return {ok:true};}
  if(action==='disembark'){const p=this.point(a),city=this.atlas.cities.filter(t=>t.berth&&distance(p,t.point)<20).sort((x,y)=>distance(p,x.point)-distance(p,y.point))[0];if(!a.terrainSupport||!city)throw Error('Walk or jump onto the harbor before registering your return location.');this.update(a,d=>{d.location=city.id;d.home=city.id;if(d.boat)d.boat.harbor=city.id;});return {ok:true,message:'Return location registered at '+city.name+'.'};}
  if(action==='trade-offer'){const other=this.active(command.otherId);if(!this.near(a,this.point(other),2))throw Error('Stand beside the other player.');this.flush(id);this.flush(other.id);return {ok:true,trade:this.rpg.offerTrade(this.owner(id),id,this.owner(other.id),other.id,command.give??[],command.receive??[],now)};}
  if(['trade-confirm','trade-cancel','trade-update'].includes(action)){const trade=this.store.object(command.tradeId);if(!trade?.parties.some(p=>p.id===id))throw Error('Trade not found.');const other=this.crew.find(v=>v.id===trade.parties.find(p=>p.id!==id)?.id);if(action!=='trade-cancel'&&(!other||!this.near(a,this.point(other),2)))throw Error('The other player moved away.');for(const party of trade.parties)if(this.characters.has(party.id))this.flush(party.id);const result=action==='trade-update'?this.rpg.updateTrade(command.tradeId,this.owner(id),id,command.items??[],now):action==='trade-confirm'?this.rpg.confirmTrade(command.tradeId,this.owner(id),id,now):this.rpg.cancelTrade(command.tradeId,this.owner(id),id);for(const p of trade.parties){const actor=this.crew.find(v=>v.id===p.id);if(actor)this.characters.set(p.id,this.store.character(p.account,p.id));}return {ok:true,trade:result};}
  if(action==='cast')return this.cast(a,command);
  if(action==='cannon-fire'){this.flush(id);return this.fleet.fire(a,command);}
  const allowed=['buy','sell','bank','consume','use-light','learn','fight-mode','pvp','heal','quest','deliver-boat','build-boat','recover-boat','invite','refit','repair','blessing','outfit','vip','fish'];if(!allowed.includes(action))throw Error('Unknown MMO action.');
  this.flush(id);let result={ok:true};
  this.store.transact(this.owner(id),id,command.receipt,command,d=>{
   if(['buy','sell'].includes(action)){this.requireNpc(a,command.npcId,['trader']);this.rpg[action](d,command.type,command.count??1);}
   if(action==='bank'){this.requireNpc(a,command.npcId,['bank']);this.rpg.bank(d,command.operation,command.count);}
   if(action==='use-light')this.rpg.useLight(d,command.uid,now);
   if(action==='consume'){if((d.consumeUntil??0)>now)throw Error('You are exhausted.');this.rpg.consume(d,command.uid,now);d.consumeUntil=now+1;}
   if(action==='fight-mode')this.rpg.setFightMode(d,command.mode);
   if(action==='learn'){this.requireNpc(a,command.npcId,['instructor']);this.rpg.learn(d,command.spellId);}
   if(action==='pvp'){if(this.crew.some(v=>v!==a&&v.activeShipId===a.activeShipId&&a.activeShipId))throw Error('Leave the crew before changing PvP consent.');this.rpg.togglePvp(d,command.enabled,{safe:this.safe(a),now});if(d.boat)d.boat.pvp=d.pvp;}
   if(action==='heal'){this.requireNpc(a,command.npcId,['healer']);if(d.pvp&&d.combatUntil>now)throw Error('Leave PvP exposure before asking for healing.');if((d.healUntil??0)>now)throw Error('The healer asks you to return in a moment.');d.hp=d.maxHp;d.conditions=d.conditions.filter(v=>v.kind!=='poison');d.healUntil=now+10;}
   if(action==='quest')result=this.quest(a,d,command);
   if(action==='deliver-boat'){const n=this.requireNpc(a,command.npcId,['shipyard']);if(n.city!=='rookgaard')throw Error('Deliver starter supplies to Mara on Rookgaard.');this.rpg.deliverBoat(d,command.type,command.count);}
   if(action==='build-boat'){this.requireNpc(a,command.npcId,['shipyard']);this.rpg.buildBoat(d);}
   if(action==='recover-boat'){const n=this.requireNpc(a,command.npcId,['shipyard']);this.rpg.recoverBoat(d,n.city,command.payment);}
   if(action==='invite'){if(!d.boat||typeof command.characterId!=='string'||command.characterId.length>100)throw Error('Choose a valid crew member.');const members=new Set(d.boat.crew);if(command.remove)members.delete(command.characterId);else members.add(command.characterId);if(members.size>4)throw Error('Four invited crew members maximum.');d.boat.crew=[...members];this.store.putObject('crew',{id:'crew:'+d.boat.id,members:[...members]});}
   if(action==='refit'){const n=this.requireNpc(a,command.npcId,['shipyard']);if(n.city==='rookgaard')throw Error('Armed fittings are sold on the mainland.');const moored=this.ships.find(s=>s.id===d.boat?.id),harbor=this.atlas.cities.find(c=>c.id===n.city);if(!moored||!harbor?.berth||distance(moored,harbor.berth)>15||Math.hypot(moored.vx,moored.vy)>.3||this.fleet.occupants(moored).length)throw Error('Moor the vessel here and have everyone disembark before refitting.');if(!d.boat||d.boat.status==='sunk'||!['cannon','sail'].includes(command.operation?.kind)&&command.operation?.action==='buy'||command.operation?.kind==='mortar'||command.operation?.kind==='harpoon')throw Error('Choose an ordinary owned fitting.');const b=d.boat.layout??starterBoat(3);if(!d.boat.layout)b.items=b.items.filter(i=>!['cannon','mortar','harpoon'].includes(i.kind));const edited=editBoat(b,command.operation,randomUUID());this.store.spend(d,edited.cost);d.boat.layout=edited.boat;d.boat.armed=edited.boat.items.some(i=>i.kind==='cannon');d.boat.fittings=edited.boat.items.filter(i=>i.kind==='cannon').map(i=>({id:i.id,value:2500}));}
   if(action==='repair'){const ship=this.ships.find(s=>s.id===d.boat?.id);if(!ship||!this.near(a,{...ship,z:.85},10))throw Error('Stand on or beside your owned vessel.');this.store.removeItem(d,'world:timber',1);d.boat.hp=Math.min(ship.maxHp,ship.hp+100);d.boat.trial.repair=true;}
   if(action==='blessing'){this.requireNpc(a,command.npcId,['healer']);if(d.blessings>=5)throw Error('All five blessings are held.');this.store.spend(d,Math.max(2000,Math.min(20000,(d.level-20)*200)));d.blessings++;}
   if(action==='outfit'){if(!this.safe(a)||d.combatUntil>now)throw Error('Change your appearance in safety.');d.outfit=this.store.validateOutfit(command.outfit,d.sex);}
   if(action==='vip'){if(typeof command.name!=='string'||command.name.length>29)throw Error('Invalid player name.');d.vip=command.remove?d.vip.filter(n=>n!==command.name):[...new Set([...d.vip,command.name])].slice(-50);}
   if(action==='fish')this.fishing.cast(a,d,now);
   return result;
  });
  const updated=this.store.character(this.owner(id),id);this.characters.set(id,updated);if(action==='consume'||action==='heal')this.recovery(a,c,updated);if(updated.boat){this.fleet.records.set(updated.boat.id,updated.boat);const own=this.ships.find(s=>s.id===updated.boat.id);if(own)own.pvp=updated.pvp;}a.hp=updated.hp;a.maxHp=updated.maxHp;a.pvp=updated.pvp;a.character=normalizeCharacter(updated,true);
  if(['build-boat','recover-boat','refit'].includes(action)){const old=this.ships.find(s=>s.owner===id);if(old){this.ships=this.ships.filter(s=>s!==old);this.anchorFleet.delete(old.id);}this.restoreBoat(updated);}
  if(action==='repair'){const ship=this.ships.find(s=>s.owner===id);ship.hp=updated.boat.hp;for(const part of ship.components){part.hp=Math.min(part.maxHp,part.hp+20);part.destroyed=part.hp===0;}ship.damageRevision++;}
  return result;
 }
 dialogue(a,n){const c=this.character(a.id);return {id:n.id,name:n.name,role:n.role,city:n.city,text:n.text,quests:QUESTS.map(q=>({...q,state:c.quests[q.id]??null})),...(n.role==='trader'?{shop:this.atlas.data.shop}:{}),...(n.role==='instructor'?{spells:this.atlas.data.spells}:{}),...(n.role==='shipyard'?{boat:c.boat}:{} )};}
 quest(a,c,command){
  const id=command.questId;if(id==='rapier'){this.requireNpc(a,command.npcId,['quest']);if(c.quests.rapier?.complete)throw Error('This quest is complete.');if(!c.quests.rapier?.chest)throw Error('Find the rapier chest in the sewer first.');c.quests.rapier.complete=true;this.store.addItem(c,2148,80);return {ok:true,message:'Keep the rapier. Amber gives you 80 gold for your supplies.'};}
  if(id==='honey'){const n=this.requireNpc(a,command.npcId,['trader']);if(n.id!=='lee-delle')throw Error('Bring the flower to Lee’Delle.');if(c.quests.honey?.complete)throw Error('This quest is complete.');this.store.removeItem(c,'world:honey-flower');this.store.addItem(c,2468);this.store.addItem(c,'world:sailcloth',6);this.store.addItem(c,2148,120);c.quests.honey={complete:true};return {ok:true,message:'Lee’Delle gives you studded legs, 6 sailcloth and 120 gold.'};}
  if(id==='chart'){this.requireNpc(a,command.npcId,['shipyard']);if(c.quests.chart?.complete)throw Error('The chart is complete.');if(!['shore-mark','north-mark','lookout'].every(v=>c.quests.chart?.[v]))throw Error('Read all three navigation markers first.');this.store.addItem(c,'world:chart');c.quests.chart.complete=true;return {ok:true,message:'The bearings form a safe course east to Thais.'};}
  throw Error('Unknown personal quest.');
 }
 useObject(a,o,receipt){if(['chest','native-chest'].includes(o.kind))return this.items.open(a,{kind:'quest',objectId:o.id},receipt);this.flush(a.id);let message='',drop=null;const result=this.store.transact(this.owner(a.id),a.id,receipt,{action:'object',id:o.id},c=>{
  if(o.kind==='lever'){this.mechanisms.toggleBridge(this.crew.map(v=>this.point(v)));this.land.doorRevision++;message=this.mechanisms.state.bridge?'Drawbridge lowered.':'Drawbridge raised.';}
  if(['shovel','pick'].includes(o.kind)){if(o.kind==='shovel'&&tileDistance(this.point(a),o.point)>1)throw Error('Move next to the diggable hole.');if(!this.store.amount(c,o.kind==='shovel'?2554:2553))throw Error('You need a '+o.kind+'.');const below={...o.point,z:this.atlas.floorHeight(o.floor+1)},support=this.land.support(below);if(!support||!this.land.clearance({...below,z:support.z}))throw Error('The passage below is obstructed or outside the exported world.');if(this.mechanisms.dig(o.id)){this.land.doorRevision++;if(o.kind==='shovel')drop={...below,z:support.z};message='You opened the '+o.kind+' hole.';}else message='The hole is already open.';}
  if(o.kind==='key'){c.quests.nativeKeys??={};if(c.quests.nativeKeys[o.id])throw Error('You have already found this key.');const items=this.store.addItem(c,o.type);items[0].actionId=o.actionId;c.quests.nativeKeys[o.id]=true;message='You found a key.';}
  if(o.kind==='spellbook'){if(!this.rpg.spells.has(o.spellId))throw Error('This spell is unavailable.');if(!c.spells.includes(o.spellId))c.spells.push(o.spellId);message='You learned Light. Its level and mana requirements still apply.';}
  if(o.kind==='chart'){c.quests.chart??={};c.quests.chart[o.id]=true;message=({ 'shore-mark':'The southern shore bends east toward Thais.','north-mark':'The northern route leads around the island’s cliffs.',lookout:'Thais lies east of the outer light. Keep the island astern.'})[o.id];}
  if(o.kind==='supply'){c.quests.supplies??={};if((c.quests.supplies[o.id]??0)>this.epoch())throw Error('These supplies have been gathered. Riona sells replacements.');this.store.addItem(c,o.type,o.count);c.quests.supplies[o.id]=this.epoch()+600;message='Gathered '+o.count+' '+this.store.catalogue.get(o.type).name+'.';}
  return {ok:true,message};});this.characters.set(a.id,this.store.character(this.owner(a.id),a.id));
  if(drop)for(const actor of this.crew){
   const p=this.point(actor);
   if(actor.terrainSupport&&actor.groundSurface?.floor===o.floor&&tileDistance(p,o.point)===0){
    this.place(actor,drop);this.flush(actor.id);
   }
  }
  return result;}
 targetPoint(target){return target.spawn?{x:target.x,y:target.y,z:target.z,floor:pointFloor(target)}:this.actorPoint(target);}
 actorPoint(a){const p=this.point(a);return {...p,floor:actorFloor(a,p)};}
 cast(a,command){const {spellId,targetId}=command,c=this.character(a.id),spec=this.rpg.spells.get(spellId);if(!spec)throw Error('Unknown spell.');const target=this.monsters.get(targetId)??this.crew.find(v=>v.id===targetId),p=this.actorPoint(a);
  if(isDamageSpell(spec)&&this.protected(a))throw Error('Leave temple protection before attacking.');
  if(isDamageSpell(spec)&&(!target||!withinFloorReach(p,this.targetPoint(target))||tileDistance(p,this.targetPoint(target))>spec.range||this.land.ray({...p,z:p.z+.6},{...this.targetPoint(target),z:this.targetPoint(target).z+.6})))throw Error('Choose a reachable target on this floor.');
  if(isDamageSpell(spec)&&target&&!target.spawn&&!canHarm(c,this.character(target.id),{safe:this.safe(a)||this.safe(target)}))throw Error('Both players must consent outside safe areas.');
  let passage;if(spec.kind==='rope'){const spot=this.land.interaction(p);if(spot?.kind!=='rope')throw Error('Stand at a rope spot.');passage=this.land.usePassage(spot.id,p,this.crew.filter(v=>v!==a).map(v=>this.point(v)));if(!passage.ok)throw Error(passage.message);}
  this.flush(a.id);let applied=false;const result=this.store.transact(this.owner(a.id),a.id,command.receipt,command,d=>{const spell=this.rpg.cast(d,spellId,this.epoch(),command.uid);applied=true;return {ok:true,message:spell.name,spell};});
  this.characters.set(a.id,this.store.character(this.owner(a.id),a.id));if(!applied)return {ok:true,message:result.message};const spell=result.spell;this.recovery(a,c,this.character(a.id));
  const center=isDamageSpell(spell)?{...this.targetPoint(target)}:p;
  if(spell.shot)this.emit('rpg-projectile',{origin:p,...center,shot:spell.shot});
  if(spell.effect)this.emit('rpg-effect',{...center,effect:spell.effect});
  if(isDamageSpell(spell)){this.emit('spell-light',{element:spell.kind,position:{x:center.x,y:center.y,z:center.z},origin:{x:p.x,y:p.y,z:p.z}});const targets=spell.radius?[...this.monsters.values(),...this.crew].filter(t=>distance(this.targetPoint(t),center)<3&&withinFloorReach(this.targetPoint(t),center)&&!this.land.ray({...center,z:center.z+.6},{...this.targetPoint(t),z:this.targetPoint(t).z+.6})):[target];for(const t of targets){if(t.spawn)this.hitMonster(a,t,spell.power,spell.kind==='fireball'?'fire':spell.kind);else this.hurt(t,spell.power,a,{physical:false,element:spell.kind==='fireball'?'fire':spell.kind});}a.actionFacing={x:center.x-p.x,y:center.y-p.y,until:this.time+.35};}
  if(passage)this.place(a,passage.point);a.hp=this.character(a.id).hp;return {ok:true,message:spell.name};
 }
 recovery(a,before,after){
  for(const [stat,element] of [['hp','healing'],['mana','mana']]){
   const amount=after[stat]-before[stat];if(amount>0)this.emit('rpg-hit',{actorId:a.id,amount,element,...this.point(a)});
  }
 }
 hurt(a,amount,attacker=null,options={}){if(a.dead)return 0;const c=this.character(a.id);if(attacker){const other=this.character(attacker.id);const vessels=[attacker,a].map(v=>this.ships.find(s=>s.id===(v.activeShipId??v.supportShipId))).filter(Boolean);if(!canHarm(other,c,{safe:this.safe(a)||this.safe(attacker)})||vessels.some(s=>!this.fleet.consent(s)))return 0;other.combatUntil=this.epoch()+60;}
  const result=this.rpg.resolveHit(c,amount,this.epoch(),{...options,pvp:Boolean(attacker&&attacker!==a)});a.hp=c.hp;this.emit('rpg-hit',{actorId:a.id,attackerId:attacker?.id,source:attacker?.name??options.source,element:options.element??'physical',...result,targetName:a.name,...this.point(a)});if(attacker)this.rpg.trainWeapon(this.character(attacker.id),options.skill,result.block);if(!c.hp)this.die(a);return result.amount;}
 respawnPoint(c){
  const city=this.atlas.cities.find(t=>t.id===c.home)??this.atlas.cities[0];
  return city.spawn??city.point;
 }
 queueTownTerrain(c,until){
  const geometry=this.land.geometry;
  if(!geometry.readChunk)return;
  const p=this.respawnPoint(c),floor=p.floor??floorAtHeight(p.z);
  this.returnChunks??=new Map();
  this.returnShores??=new Map();
  this.returnSpawns??=new Map();
  for(let x=Math.floor((p.x-56)/32);x<=Math.floor((p.x+56)/32);x++)for(let y=Math.floor((p.y-56)/32);y<=Math.floor((p.y+56)/32);y++){
   const key=x+':'+y;
   if(!geometry.descriptors.has(key))continue;
   const dx=Math.max(x*32-p.x,0,p.x-(x+1)*32),dy=Math.max(y*32-p.y,0,p.y-(y+1)*32);
   const shore=floor===7&&dx<=16&&dy<=16;
   if(shore){
    const work=this.returnShores.get(key)??{};
    work.until=until;this.returnShores.set(key,work);
   }
   let needed=shore;
   for(const site of this.spawnIndex.get(key+':'+floor)??[]){
    if(distance(p,site)>=56||this.monsters.has(site.id)||this.blockedSpawns?.has(site.id))continue;
    needed=true;this.returnSpawns.set(site,until);
   }
   if(needed&&!geometry.cache.has(key))this.returnChunks.set(key,until);
  }
 }
 warmTownTerrain(){
  if(!this.returnChunks)return;
  for(const [key,until] of this.returnChunks){
   if(until<=this.time){this.returnChunks.delete(key);continue;}
   if(this.land.geometry.warmChunk(key))this.returnChunks.delete(key);
   return;
  }
  for(const [key,work] of this.returnShores){
   if(work.until<=this.time){this.returnShores.delete(key);continue;}
   if(this.reefCrabs.prepare(this,key,work)!==undefined)this.returnShores.delete(key);
   return;
  }
  // Warm one exact footing query. The live spawn still checks support and clearance.
  for(const [site,until] of this.returnSpawns){
   this.returnSpawns.delete(site);
   if(until<=this.time||this.monsters.has(site.id)||this.blockedSpawns?.has(site.id))continue;
   this.land.support(this.spawnPoint(site),{rise:.25,drop:1});
   return;
  }
 }
 spawnPoint(s){return {x:s.x,y:s.y,floor:s.floor,z:s.z??this.atlas.floorHeight?.(s.floor)??1.205};}
 die(a){this.interactions.cancel(a,{attack:true});a.selectedTarget=null;this.flush(a.id);const p=this.point(a);this.store.atomic(()=>{const c=this.character(a.id);this.rpg.death(c,p,this.epoch());this.store.save(this.owner(a.id),c);});this.bodies.index.remove(a.id);a.dead=true;a.hp=0;a.respawnAt=this.time+6;this.queueTownTerrain(this.character(a.id),a.respawnAt);this.releaseActor(a);a.flight=a.water=a.supportLocal=a.supportShipId=null;a.attackTarget=null;}
 checkWaterFooting(a,p,support,floor){return checkWaterFooting(this,a,p,support,floor);}
 waterContact(p,floor){return worldWater(this,p,floor);}
 enterWater(a,p,water){enterWorldWater(this,a,p,water);}
 overboard(a){if(a.water||a.dead)return;const p=this.point(a);this.enterWater(a,p,this.waterContact(p,a.groundSurface?.floor));}
 swimActor(a,input,dt){if(!a.water.carrierId)swimWorld(this,a,input,dt);}
 removeMonster(id){const m=this.monsters.get(id);if(m?.feeding&&this.ocean.sharks.has(m))this.ocean.retreat(m);this.land.cancelRoute(id);this.bodies.index.remove(id);this.monsters.delete(id);}
 hitMonster(a,m,damage,element='physical',checkShield=true,skill){if(m.hp<=0||this.protected(a))return;const def=this.species.get(m.type),resistance=def.immunities?.includes(element)?100:Number(def.elements?.[element+'Percent']??0);let block=null;if(resistance>=100){damage=0;block='immunity';}else if(element==='physical'){const result=blockPhysical(m,damage,{armor:def.armor??0,defense:def.defense??0,checkShield,now:this.time,random:this.random});damage=result.damage;block=result.block;}damage=Math.min(m.hp,Math.max(0,Math.floor(damage*(1-resistance/100))));this.rpg.trainWeapon(this.character(a.id),skill,block);m.hp-=damage;m.target=a.id;m.lastActive=this.time;m.damage??={};if(damage)m.damage[a.id]={amount:(m.damage[a.id]?.amount??0)+damage,at:this.time};this.emit('rpg-hit',{targetId:m.id,source:a.name,attackerId:a.id,targetName:def.description??def.name,race:def.race,element,block,amount:damage,x:m.x,y:m.y,z:m.z});
  if(damage&&this.ocean.sharks.has(m))this.ocean.retreat(m,this.point(a));
  if(!m.hp&&m.trainingDummy){m.hp=m.maxHp;return;}
  if(!m.hp){
   for(const actor of this.crew)if(actor.attackTarget===m.id)actor.attackTarget=null;
   if(m.summoned){this.removeMonster(m.id);return;}
   const contributions=Object.entries(m.damage).filter(([,v])=>this.time-v.at<=60).sort((a,b)=>b[1].amount-a[1].amount),total=contributions.reduce((n,[,v])=>n+v.amount,0)||1,awards=[];
   const corpse={id:'corpse:'+randomUUID(),owner:contributions[0]?.[0]??a.id,kind:'corpse',...(m.type==='ocean-tiger-shark'?{floating:true}:{}),name:def.name,position:{x:m.x,y:m.y,z:m.z},expires:this.epoch()+1200,protectedUntil:this.epoch()+120,art:def.corpse,items:this.rpg.lootRows(def.loot)};
   this.store.atomic(()=>{for(const [id,v]of contributions){const actor=this.crew.find(a=>a.id===id&&!a.dead);if(!actor)continue;const c=structuredClone(this.character(id));this.rpg.kill(c,{...def,experience:Math.floor(def.experience*v.amount/total)},this.epoch());this.store.save(this.owner(id),c);awards.push(c);}this.store.putObject('corpse',corpse);if(!m.ocean)this.store.putObject('spawn',{id:m.id,until:this.epoch()+m.spawn.respawn});});
   for(const c of awards){this.characters.set(c.id,c);const actor=this.active(c.id);actor.hp=c.hp;actor.maxHp=c.maxHp;actor.character=normalizeCharacter(c,true);}
   if(!m.ocean)this.respawns.set(m.id,this.epoch()+m.spawn.respawn);this.removeMonster(m.id);
  }
 }
 step(dt){if(this.closed||!Number.isFinite(dt)||dt<=0)return;dt=Math.min(dt,.1);if(this.mechanisms.expire())this.land.doorRevision++;this.time+=dt;this.environment.advance(dt);for(const fx of this.effects)fx.age+=dt;this.effects=this.effects.filter(f=>f.age<f.life);this.stepBodies(dt,false);this.bodies.begin(dt);this.warmTownTerrain();
  const controls=new Map();
  for(const a of [...this.crew]){const c=this.character(a.id);if(a.dead){if(this.time>=a.respawnAt)this.place(a,this.respawnPoint(c));continue;}
   const intent=this.interactions.step(a,dt),held=a.input;if(intent)a.input={...held,...intent};
   const before=this.point(a),input=this.crewStep(a,this.actorHome(a),dt),ship=this.actorHome(a);this.bodies.resolve(a,before,this.point(a));if(intent)a.input=held;if(Number.isFinite(held.lookYaw)&&!a.stationId)a.facing=held.lookYaw;
   if(a.supportShipId&&!a.activeShipId){const support=this.ships.find(s=>s.id===a.supportShipId);if(this.permission(a,support)&&c.pvp===this.fleet.boat(support)?.pvp){a.activeShipId=support.id;a.team=support.team;this.fleet.boat(support).trial.boarded=true;a.local={...a.supportLocal};a.supportShipId=a.supportLocal=null;}}
   if(a.terrainSupport&&a.activeShipId){a.activeShipId=null;a.team=a.id;}
   if(ship!==this.frame&&this.permission(a,ship)){if(a.stationId==='helm'){controls.set(ship.id,{turn:input.turn,brake:input.forward<0});ship.throttle=Math.max(0,input.forward);if(Math.abs(input.forward)+Math.abs(input.turn)>.1)this.fleet.boat(ship).trial.helm=true;}
    if(a.stationId?.startsWith('rigging')){const sail=ship.sails.find(v=>v.id===a.stationId);if(sail){if(input.autoTrim){const p=localToWorld(ship,sail),wind=this.environment.sample(p).wind,desired=angleDelta(Math.atan2(wind.y-ship.vy,wind.x-ship.vx)-ship.heading-(sail.rotation??0)-Math.PI/2),trim=desired>Math.PI/2?desired-Math.PI:desired<-Math.PI/2?desired+Math.PI:desired;sail.trim=Math.max(-1.4,Math.min(1.4,sail.trim+Math.max(-dt,Math.min(dt,trim-sail.trim))));}else sail.trim=Math.max(-1.4,Math.min(1.4,sail.trim+input.trim*dt*.8));if(input.sails)setSailDeployment(sail,sail.deployment+input.sails*dt*.45);summarizeSails(ship);if(input.sails||input.trim||input.toggleSail)this.fleet.boat(ship).trial.sails=true;}}
   }
   const t=this.monsters.get(a.attackTarget)??this.crew.find(v=>v.id===a.attackTarget&&v!==a);if(t&&!this.protected(a)&&!(t.invisibleUntil>this.time)){const p=this.actorPoint(a),q=this.targetPoint(t),weapon=this.rpg.weapon(c);if(withinFloorReach(p,q)&&tileDistance(p,q)<=Math.floor(weapon.range??1.5)&&!this.land.ray({...p,z:p.z+.6},{...q,z:q.z+.6})&&(t.spawn||canHarm(c,this.character(t.id),{safe:this.safe(a)||this.safe(t)}))){const hit=this.rpg.attack(c,t.spawn?this.species.get(t.type):this.character(t.id),this.epoch(),tileDistance(p,q));if(hit){if(hit.shot)this.emit('rpg-projectile',{origin:p,...q,shot:hit.shot});a.weaponSwing={side:c.items.find(i=>['left','right'].includes(i.slot)&&i.type===weapon.id)?.slot??'right',start:this.time};if(hit.miss)this.emit('rpg-hit',{attackerId:a.id,targetId:t.id,amount:0,block:'miss',...q});else{
     if(hit.burst)this.emit('rpg-effect',{...q,effect:'explosionarea'});
     const targets=hit.burst?[t,...[...this.monsters.values(),...this.crew].filter(other=>{
      if(other===t||other===a||other.dead||other.hp<=0)return false;
      const pos=this.targetPoint(other);return withinFloorReach(q,pos)&&tileDistance(q,pos)<=1&&!this.land.ray({...q,z:q.z+.6},{...pos,z:pos.z+.6});
     })]:[t];
     for(const target of targets){const skill=target===t?hit.skill:undefined;
      if(target.spawn)this.hitMonster(a,target,hit.damage,hit.element,hit.checkShield,skill);
      else this.hurt(target,hit.damage,a,{physical:!hit.element,element:hit.element,checkShield:hit.checkShield,skill});
     }
     if(hit.secondary?.amount){if(t.spawn)this.hitMonster(a,t,hit.secondary.amount,hit.secondary.type);else this.hurt(t,hit.secondary.amount,a,{physical:false,element:hit.secondary.type});}
    }a.actionFacing={x:q.x-p.x,y:q.y-p.y,until:this.time+.35};}}}
   for(const h of this.hazards.get(Math.floor(this.point(a).x)+':'+Math.floor(this.point(a).y)+':'+actorFloor(a,this.point(a)))??[]){a.fieldExposure??={};if((a.fieldExposure[h.id]??0)<=this.time&&!this.protected(a)){const first=a.fieldExposure[h.id]===undefined;a.fieldExposure[h.id]=this.time+h.interval;this.hurt(a,first?h.initial:h.damage,null,{physical:false,element:h.type==='poisonfield'?'earth':h.type.replace('field',''),field:true});}}
   if(c.soulUntil>this.epoch()){c.soulRegen=(c.soulRegen??0)+dt;if(c.soulRegen>=120){c.soulRegen-=120;c.soul=Math.min(100,c.soul+1);}}
   c.journey??={activeSeconds:0,onlineSeconds:0,milestones:{}};if(a.connected!==false){c.journey.onlineSeconds+=dt;if(this.time-(a.lastAction??-100)<60)c.journey.activeSeconds+=dt;}for(const q of ['rapier','honey','chart'])if(c.quests[q]?.complete&&!c.journey.milestones[q])c.journey.milestones[q]={at:this.epoch(),activeSeconds:c.journey.activeSeconds};if(c.boat&&!c.journey.milestones.vessel)c.journey.milestones.vessel={at:this.epoch(),activeSeconds:c.journey.activeSeconds};if(c.home==='thais'&&!c.journey.milestones.mainland)c.journey.milestones.mainland={at:this.epoch(),activeSeconds:c.journey.activeSeconds};
   this.rpg.decayItems(c,this.epoch());
   if(c.food>0){c.food=Math.max(0,c.food-dt);c.regen=(c.regen??0)+dt;if(c.regen>=6){c.regen-=6;c.hp=Math.min(c.maxHp,c.hp+1);c.mana=Math.min(c.maxMana,c.mana+1);a.hp=c.hp;}}
   for(const condition of c.conditions){if(condition.kind==='poison'&&condition.until>this.epoch()&&(condition.next??0)<=this.epoch()){condition.next=this.epoch()+4;this.hurt(a,condition.damage??2,null,{physical:false,element:'earth'});}}
   c.conditions=c.conditions.filter(v=>v.until>this.epoch());a.nativeLooktype=c.conditions.find(v=>v.kind==='outfit')?.looktype;
   const baseSpeed=220+2*(c.level-1);a.locomotionMultiplier=Math.max(.1,(baseSpeed+c.conditions.filter(v=>['haste','slow'].includes(v.kind)).reduce((n,v)=>n+(v.amount??(.3*baseSpeed-24)),0))/baseSpeed);a.abilities.buffs=[];
   if(this.disconnected.has(a.id)&&c.combatUntil<=this.epoch())this.leave(a.id);
  }
  this.fleet.update(dt);this.ocean.update(dt,controls);if(this.ships.length)this.integrateFleet(dt,controls);this.ocean.syncCrew();this.nativeItems.maintain();
  if(this.time>=this.nextThink){this.nextThink=this.time+.2;this.fleet.activate();this.think(.2);creatureFields(this);}
  if(this.time>=this.nextSave){this.nextSave=this.time+5;for(const a of this.crew){this.flush(a.id);this.store.heartbeat(this.owner(a.id),this.epoch());}for(const ship of this.ships)this.fleet.capture(ship);this.store.pruneObjects('corpse',this.epoch());this.store.pruneObjects('trade',this.epoch()-120);}
 }
 spawnCandidates(left,bottom,floor,interest){
  const local=[],other=[],sx=Math.floor(left/32),sy=Math.floor(bottom/32);
  for(let x=sx-2;x<=sx+2;x++)for(let y=sy-2;y<=sy+2;y++){
   const sector=x+':'+y+':';
   for(const s of this.spawnIndex.get(sector+floor)??[])local.push(s);
   for(let f=0;f<=LAND_LAST_FLOOR;f++){
    if(f===floor)continue;
    for(const s of this.spawnIndex.get(sector+f)??[]){
     if(this.blockedSpawns.has(s.id))continue;
     const dx=Math.max(left-s.x,0,s.x-left-8),dy=Math.max(bottom-s.y,0,s.y-bottom-8);
     if(dx*dx+dy*dy<=actorSightRadius**2||interest.below(s,f)){
      other.push({spawn:s,point:s.z==null?{...s,z:landFloorHeight(f)}:s});
     }
    }
   }
  }
  return {local,other};
 }
 think(dt){
  const needed=new Map(),overlook=new Map(),crowd=new Map();
  const land=this.land,geometry=land.geometry;
  const revision=land.navigationRevision;
  if(this.spawnGeometry!==geometry||this.spawnRevision!==revision){
   this.spawnGeometry=geometry;this.spawnRevision=revision;this.blockedSpawns=new Set();
  }
  for(const a of this.crew){
   if(a.dead)continue;
   const p=this.point(a),floor=actorFloor(a,p);
   if(floor===7&&a.connected!==false)this.reefCrabs.nearby(this,p,needed);
   if(a.water)continue;
   const interest=this.presentationInterest(p,floor),left=Math.floor(p.x/8)*8,bottom=Math.floor(p.y/8)*8;
   const key=left+':'+bottom+':'+floor;
   let sites=crowd.get(key);
   if(!sites){sites=this.spawnCandidates(left,bottom,floor,interest);crowd.set(key,sites);}
   for(const s of sites.local)if(distance(p,s)<56)needed.set(s.id,s);
   for(const {spawn,point} of sites.other){
    if(!needed.has(spawn.id)&&!overlook.has(spawn.id)&&this.actorVisible(p,floor,point,interest))overlook.set(spawn.id,spawn);
   }
  }
  for(const [id,s] of overlook)needed.set(id,s);
  for(const [id,s]of needed){
   if(this.monsters.has(id)||this.blockedSpawns.has(id)||this.respawns.get(id)>this.epoch()||this.monsters.size>=512)continue;
   const def=this.species.get(s.type);
   if(!def)continue;
   const p=this.spawnPoint(s);
   if(s.type===reefCrab.id&&!reefCrabFooting(land,p,this.environment.effects.seaLevel))continue;
   let missing=false;
   const probe={query(...bounds){const rows=geometry.query(...bounds);missing||=rows.missing;return rows;}};
   let support=land.support(p,{rise:.25,drop:1},probe);
   const sea=this.environment.effects.seaLevel;
   if(p.floor===7&&geometry.oceanProfile&&(!support||support.shore&&!support.oceanBed&&support.z<sea)){
    const shelf=land.support({...p,z:sea},{rise:0,drop:1},probe);
    if(shelf?.oceanBed&&creatureCanStand(this,shelf)&&(!support||shelf.z>support.z))support=shelf;
   }
   if(!creatureCanStand(this,support)||support.floor!==s.floor||!land.clearance({...p,z:support.z},undefined,probe)){
    // Only a complete, pinned server export proves a spawn is blocked.
    if(geometry.readChunk&&!missing)this.blockedSpawns.add(id);
    continue;
   }
   this.monsters.set(id,{id,type:s.type,...(def.trainingDummy?{trainingDummy:true,lookItem:def.lookItem}:{}),spawn:s,floor:support.floor,x:p.x,y:p.y,z:support.z,hp:def.hp,maxHp:def.hp,lastActive:this.time,attacks:{},defenses:{},heading:0,moving:false});}
  this.bodies.monsters();
  for(const m of [...this.monsters.values()]){if(m.ocean)continue;if(m.summoned&&!this.monsters.has(m.summoned)){this.removeMonster(m.id);continue;}if(!needed.has(m.id)&&!m.summoned){if(this.time-m.lastActive>30){this.removeMonster(m.id);}continue;}m.lastActive=this.time;if(m.trainingDummy)continue;
   if(m.type===reefCrab.id){scuttle(this,m,dt);continue;}
   const def=this.species.get(m.type);creatureDefenses(this,m,def);const candidates=this.crew.filter(a=>{
    if(a.dead||a.water)return false;
    const p=this.actorPoint(a);
    return withinFloorReach(p,m)&&Math.abs(p.x-m.x)<=9&&Math.abs(p.y-m.y)<=9&&!this.protected(a,p);
   });const target=candidates.find(a=>a.id===m.target)??(def.hostile?candidates.sort((a,b)=>distance(this.point(a),m)-distance(this.point(b),m))[0]:null);
   if(m.target&&m.target!==target?.id){
    this.land.cancelRoute(m.id);m.route=null;m.path=null;m.target=null;
   }
   const bodyStart={x:m.x,y:m.y,z:m.z};
   m.moving=false;if(target){m.target=target.id;const p=this.actorPoint(target),d=distance(p,m),flee=m.hp<def.fleeAt;if(d>(def.range??1)||flee){let goal=flee?{x:m.x+(m.x-p.x)*2,y:m.y+(m.y-p.y)*2,z:m.z,floor:m.floor}:{...p,floor:actorFloor(target,p)};let direction={x:goal.x-m.x,y:goal.y-m.y};const length=Math.hypot(direction.x,direction.y)||1;direction={x:direction.x/length,y:direction.y/length};const moved=this.land.move(m,direction,dt,creatureSpeed(m,def,this.time));if(moved.support?.floor===pointFloor(m)&&creatureCanStand(this,moved.support)){m.moving=distance(m,moved.point)>.01;m.x=moved.point.x;m.y=moved.point.y;m.z=moved.point.z;m.floor=moved.support.floor;}
     if(!m.moving&&!flee){m.route??=this.land.requestRoute(m.id,m,goal,{limit:512});if(m.route.done){m.path=m.route.path;m.route=null;}const next=m.path?.[0];if(next){const n=distance(m,next)||1,step=this.land.move(m,{x:(next.x-m.x)/n,y:(next.y-m.y)/n},dt,creatureSpeed(m,def,this.time));if(step.support?.floor===pointFloor(m)&&creatureCanStand(this,step.support))Object.assign(m,step.point,{floor:step.support.floor});if(distance(m,next)<.15)m.path.shift();}}
    }
    this.bodies.resolve(m,bodyStart,{x:m.x,y:m.y,z:m.z});
    m.heading=Math.atan2(p.y-m.y,p.x-m.x);
    def.attacks.forEach((attack,index)=>{if((m.attacks[index]??0)>this.time||tileDistance(p,m)>Math.floor(attack.range)||!withinFloorReach(p,m)||this.land.ray({...m,z:m.z+.6},{...p,z:p.z+.6}))return;m.attacks[index]=this.time+attack.interval;if(this.random()*100>=attack.chance)return;
     creatureAttack(this,m,attack,creatureTargets(this,m,attack,target));
    });
   }
  }
 }
 // A crowd looking across the same solid floor can share the geometry of the crossing tile.
 // A partial slab, slope or opening always falls through to the full collision ray.
 blockedByStorey(p,q,upperFloor){
  if(q.z===p.z)return false;
  const plane=landFloorHeight(upperFloor)-(q.z>p.z?LAND_SLAB_THICKNESS:0);
  const along=(plane-p.z-actorEyeHeight)/(q.z-p.z);
  if(along<=0||along>=1)return false;
  const x=p.x+(q.x-p.x)*along,y=p.y+(q.y-p.y)*along,left=Math.floor(x),bottom=Math.floor(y);
  const key=upperFloor+':'+left+':'+bottom;
  if(!this.sightSlabs.has(key)){
   const height=landFloorHeight(upperFloor);
   const data=this.land.geometry.query(left,bottom,left+1,bottom+1,height-.001,height+.001);
   if(data.missing)return false;
   const slab=data.surfaces.find(({r})=>!r.triangle&&r[5]===0&&r[6]===0&&r[7]===0&&r[8]===0&&
    r[0]<=left&&r[1]<=bottom&&r[0]+r[2]>=left+1&&r[1]+r[3]>=bottom+1);
   if(this.sightSlabs.size>=2048)this.sightSlabs.clear();
   this.sightSlabs.set(key,slab?.r[4]);
  }
  const top=this.sightSlabs.get(key);
  if(top===undefined)return false;
  const t=(top-(q.z>p.z?LAND_SLAB_THICKNESS:0)-p.z-actorEyeHeight)/(q.z-p.z);
  const hitX=p.x+t*(q.x-p.x),hitY=p.y+t*(q.y-p.y);
  return t>=0&&t<=1&&hitX>=left&&hitX<=left+1&&hitY>=bottom&&hitY<=bottom+1;
 }
 actorVisible(p,floor,q,interest=this.presentationInterest(p,floor)){
  const targetFloor=pointFloor(q);
  if(floor===targetFloor&&Math.abs(p.z-q.z)<1.2)return interest.near(q);
  // A ramp reports its authored support floor across its entire slope. Test eye positions even when the labels match.
  if(Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z)>actorSightRadius&&!interest.below(q,targetFloor))return false;
  // Exterior shelves can descend through the native cave storeys. Only a real mouth connects the two volumes.
  if(Math.min(floor,targetFloor)===7&&Math.max(floor,targetFloor)>7){
   const outside=floor===7?p:q;
   const grade=landFloorHeight(7);
   if(outside.z<grade-.001||this.land.coveredOcean(outside)){
    const inside=floor===7?q:p,t=(grade-outside.z-actorEyeHeight)/(inside.z-outside.z);
    const x=outside.x+(inside.x-outside.x)*t,y=outside.y+(inside.y-outside.y)*t;
    const opening=worldOpenings(this,outside).some(([l,b,w,h])=>
     (outside.x>=l&&outside.x<l+w&&outside.y>=b&&outside.y<b+h)||
     (t>=0&&t<=1&&x>=l&&x<l+w&&y>=b&&y<b+h));
    if(!opening)return false;
   }
  }
  const land=this.land,geometry=land.geometry;
  const revision=[geometry.collisionRevision,land.doorRevision,geometry.placementEpoch,this.mechanisms.state.revision].join('/');
  if(this.sightGeometry!==geometry||this.sightRevision!==revision||this.sightItems!==geometry.itemCollisionState){
   this.sightGeometry=geometry;this.sightRevision=revision;this.sightItems=geometry.itemCollisionState;
   this.sightRays=new Map();this.sightSlabs=new Map();this.sightWalls=new Map();
  }
  if(this.blockedByStorey(p,q,Math.min(floor,targetFloor)))return false;
  const key=[floor,p.x,p.y,p.z,targetFloor,q.x,q.y,q.z].join('/');
  if(this.sightRays.has(key))return this.sightRays.get(key);
  const eye={x:p.x,y:p.y,z:p.z+actorEyeHeight,...(targetFloor===floor?{floor}:{})},target={x:q.x,y:q.y,z:q.z+actorEyeHeight};
  // Neighbours can use the same wall for different targets, but every eye segment must hit it.
  const viewFloor=groundQueryFloor(eye),walls=this.wallsNear(eye.x,eye.y,eye.z,viewFloor);
  if(walls.some(wall=>sweepSolid(eye,target,wall)))return false;
  // A wall in an intermediate cell can occlude the exact ray without materializing the whole rectangle.
  const dx=target.x-eye.x,dy=target.y-eye.y,dz=target.z-eye.z,steps=Math.ceil(Math.max(Math.abs(dx),Math.abs(dy))/8);
  let blocker;
  for(let i=1;i<steps&&!blocker;i++){
   const t=i/steps,local=this.wallsNear(eye.x+t*dx,eye.y+t*dy,eye.z+t*dz,viewFloor);
   if(local!==walls)blocker=local.find(wall=>sweepSolid(eye,target,wall));
  }
  const hit=blocker?null:land.ray(eye,target,{includeSolid:true}),visible=!blocker&&!hit;
  if(!blocker&&hit?.solid?.[6]===0)blocker=hit.solid;
  if(blocker){
   if(walls.length>=32)walls.pop();
   walls.unshift(blocker);
  }
  if(this.sightRays.size>=2048)this.sightRays.clear();
  this.sightRays.set(key,visible);
  return visible;
 }
 wallsNear(x,y,z,viewFloor){
  const left=Math.floor(x/8)*8,bottom=Math.floor(y/8)*8,key=[left,bottom,viewFloor].join('/');
  let walls=this.sightWalls.get(key);
  if(!walls){
   const local=this.land.geometry.query(left-1,bottom-1,left+9,bottom+9,z-1,z+1,viewFloor);
   walls=local.solids.filter(wall=>wall[6]===0).slice(0,32);
   if(this.sightWalls.size>=128)this.sightWalls.delete(this.sightWalls.keys().next().value);
   this.sightWalls.set(key,walls);
  }
  return walls;
 }
 presentationInterest(p,floor){
  const center={x:Math.floor(p.x/32)*32+16,y:Math.floor(p.y/32)*32+16,z:p.z,floor};
  const openings=floor<=7?worldOpenings(this,center):[];
  const last=floor<=7?(openings.length?9:7):Math.min(15,floor+2);
  const below=(q,f)=>f>floor&&f<=last&&distance(center,q)<48&&(floor>7||f<=7||openings.some(([x,y,w,h])=>q.x>=x-5&&q.x<=x+w+5&&q.y>=y-5&&q.y<=y+h+5));
  const near=q=>pointFloor(q)===floor&&Math.abs(center.z-q.z)<1.2?distance(center,q)<104:below(q,q.floor??floorAtHeight(q.z));
  return {center,last,near,below};
 }
 snapshot(id){
  const a=this.active(id),p=this.point(a),interest=this.presentationInterest(p,actorFloor(a,p));
  const shared=this.buildSnapshot(id,interest);
  return {...shared,...this.privateSnapshot(id,interest)};
 }
 lootRows(p,radius,height,now,owner=null){
  const key=[p.x,p.y,p.z,radius,height,owner].join('/');
  let rows=this.lootSectors.get(key);
  if(rows)return rows;
  rows=this.store.nearObjects('corpse',p,radius,height,now,{owner,limit:owner===null?1024:64})
   .filter(o=>o.kind!=='ground').map(o=>({id:o.id,owner:o.owner,name:o.name,position:o.position,expires:o.expires,
    art:this.store.catalogue.items.get(String(o.art??o.items[0]?.type))?.art,revision:o.revision??0}));
  // Keep bounded public summaries. Corpse inventories stay in the ledger.
  if(rows.length<=256){
   if(this.lootSectors.size>=128)this.lootSectors.delete(this.lootSectors.keys().next().value);
   this.lootSectors.set(key,rows);
  }
  return rows;
 }
 privateSnapshot(id,{near,center,last}){
  const a=this.active(id),now=this.epoch(),revision=this.store.snapshotRevision();
  if(revision===null||revision!==this.lootRevision||now<this.lootTime)this.lootSectors=new Map();
  this.lootRevision=revision;this.lootTime=now;
  const end=Math.min(last,center.floor+2),mid=(center.floor+end)/2;
  const nearby=[...this.lootRows({...center,z:landFloorHeight(mid)},104,2.1+landFloorHeight(center.floor)-landFloorHeight(mid),now)];
  for(let f=center.floor+3;f<=last;f+=3){
   const middle=Math.min(f+1,last);nearby.push(...this.lootRows({...center,z:landFloorHeight(middle)},48,2.1,now));
  }
  const owned=this.lootRows(center,104,1.2,now,id);
  const loot=[...new Map([...owned,...nearby].map(o=>[o.id,o])).values()].filter(o=>o.expires>now&&near(o.position))
   .sort((a,b)=>Number(b.owner===id)-Number(a.owner===id)).slice(0,256);
  return {chat:this.chat.snapshot(id),loot:loot.map(o=>({id:o.id,name:o.name,position:{...o.position},art:o.art,revision:o.revision})),trades:this.store.activeTrades(id,this.epoch()).map(t=>({id:t.id,confirmed:t.confirmed,expires:t.expires,parties:t.parties.map(v=>{const c=this.store.character(v.account,v.id),ids=new Set(v.items);for(let changed=true;changed;){changed=false;for(const i of c.items)if(ids.has(i.parent)&&!ids.has(i.uid)){ids.add(i.uid);changed=true;}}return {id:v.id,name:c.name,items:c.items.filter(i=>ids.has(i.uid)),roots:v.items,revision:v.revision};})})),self:{...this.character(id),boardingShipId:this.fleet.boardingShipId(a),controls:this.interactions.state(a),containers:this.items.panels(a),carriedWeight:this.store.weight(this.character(id)),account:undefined}};}
 // The wire encoder can reuse a list only when both viewers actually see the same actors.
 visibleActorRows(kind,actors,project){
  this.actorLists??={};
  const prior=this.actorLists[kind];
  if(prior?.time===this.time&&actors.length===prior.actors.length&&actors.every((a,i)=>a===prior.actors[i]))return prior.rows;
  const rows=actors.map(project);
  this.actorLists[kind]={time:this.time,actors,rows};
  return rows;
 }
 actorSnapshot(p,floor,interest){
  const near=q=>this.actorVisible(p,floor,q,interest);
  return {
   crew:this.visibleActorRows('crew',this.crew.filter(v=>near(this.actorPoint(v))),v=>snapshotMetadata(v,this.time,a=>{const character=this.character(a.id),hands=heldHands(character.items);return structuredClone({...publicActor(a),heldHands:hands,light:visibleLight(character,this.epoch(),hands)});})),
   npcs:this.visibleActorRows('npcs',this.content.npcs.filter(n=>near(n.point)),n=>({id:n.id,name:n.name,role:n.role,point:n.point,looktype:n.looktype})),
   monsters:this.visibleActorRows('monsters',[...this.monsters.values()].filter(m=>!(m.invisibleUntil>this.time)&&near(m)),m=>({id:m.id,type:m.type,name:this.species.get(m.type).name,hostile:this.species.get(m.type).hostile,looktype:m.looktype??this.species.get(m.type).looktype,...(m.lookItem?{lookItem:m.lookItem}:{}),...(m.feeding?{feeding:{actorId:m.feeding.actorId,phase:m.feeding.phase,age:m.feeding.age}}:{}),...(m.vessel?{vessel:m.vessel,aboard:m.aboard,station:{...m.local}}:{}),x:m.x,y:m.y,z:m.z,floor:m.floor,hp:m.hp,maxHp:m.maxHp,heading:m.heading,moving:m.moving}))
  };
 }
 buildSnapshot(id,interest){
  const a=this.active(id),point=this.point(a),floor=actorFloor(a,point);
  interest??=this.presentationInterest(point,floor);
  if(this.snapshotTime!==this.time){
   this.snapshotTime=this.time;this.snapshotSectors=new Map();
  }
  // Terrain and items share a sector snapshot. Actor sight originates at each viewer's eyes.
  const key=spatial(interest.center);
  let shared=this.snapshotSectors.get(key);
  if(!shared){shared=this.sectorSnapshot(interest);this.snapshotSectors.set(key,shared);}
  return {...shared,...this.actorSnapshot(point,floor,interest)};
 }
 sectorSnapshot({center:p,last,near}){
  const ships=this.ships.filter(s=>distance(s,p)<95).map(s=>snapshotMetadata(s,this.time,()=>compactShipSnapshot({...this.environment.sample(s),id:s.id,team:s.team,owner:s.owner,...(s.raider?{raider:true}:{}),name:s.name,x:s.x,y:s.y,heading:s.heading,vx:s.vx,vy:s.vy,turnRate:s.turnRate,phase:s.phase,hp:s.hp,maxHp:s.maxHp,classId:s.classId,mass:s.mass,centerOfMass:{...s.centerOfMass},sails:structuredClone(s.sails),oars:structuredClone(s.oars),sail:s.sail,sailTrim:s.sailTrim,rudderAngle:s.rudderAngle,layout:snapshotMetadata(s.layout,s.hardwareRevision,compactConstructionLayout),fittings:snapshotMetadata(s.fittings,s.hardwareRevision),hardwareRevision:s.hardwareRevision,damageRevision:s.damageRevision,deckRevision:s.deckRevision,components:snapshotMetadata(s.components,s.damageRevision,cs=>cs.map(c=>({id:c.id,hp:c.hp,maxHp:c.maxHp,destroyed:c.destroyed}))),cannons:structuredClone(s.cannons),harpoons:structuredClone(s.harpoons),mortars:[],deckHoles:structuredClone(s.deckHoles),cooldown:{...s.cooldown},aim:{...s.aim},supplies:0})));
  const frame=compactShipSnapshot({...this.environment.sample(p),id:'world-origin',x:0,y:0,heading:0,vx:0,vy:0,turnRate:0,team:'world-origin',name:'World',phase:'inactive',classId:this.frame.classId,layout:snapshotMetadata(this.frame.layout,0,compactConstructionLayout),sails:[],oars:[],cannons:[],harpoons:[],mortars:[],components:[],hp:1,maxHp:1});
  return {...this.nativeItems.snapshot(p,near,last),fixedLights:this.findLights(p,Math.max(0,p.floor-2),last),mode:'pirates-world',version:2,time:this.time,phase:'live',duration:null,map:snapshotMetadata(this.map),landDoors:this.land.doorState(),landPlacements:this.land.geometry.placementState(),mechanisms:this.mechanisms.snapshot(),oceanEffects:this.environment.effectsAt(),audio:this.audio.snapshot(this),heroEffects:[],bloodClouds:bloodSnapshot(this.bloodClouds.filter(c=>p.floor===7&&distance(p,c)<104)),score:{},ships,frame,objects:this.content.objects.filter(o=>near(o.point)&&!this.mechanisms.state.holes.includes(o.id)).map(o=>({id:o.id,name:o.name,kind:o.kind,point:o.point,...(['spellbook','chart','supply'].includes(o.kind)?{art:this.store.catalogue.items.get(String(o.type??1955))?.art}:{})})),fields:[...this.fields.values()].filter(near).map(({id,x,y,z,type,art})=>({id,x,y,z,type,art})),quests:QUESTS,events:this.events.filter(e=>e.position?near(e.position):!Number.isFinite(e.x)||near(e)).slice(-20),effects:this.effects,projectiles:this.projectiles.filter(shot=>!shot.raider||distance(shot,p)<100),anchors:this.anchors.states.map(a=>structuredClone(a)),tethers:this.tethers.filter(t=>ships.some(s=>s.id===t.team)).map(t=>structuredClone(t))};
 }
 close(){if(this.closed)return;for(const a of [...this.crew]){this.flush(a.id);this.store.release(this.owner(a.id),a.id);}this.fleet.close();this.bodies.index.clear();this.closed=true;}
}
