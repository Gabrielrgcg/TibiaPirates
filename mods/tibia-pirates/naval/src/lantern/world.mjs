import {ShipWarsMatch,makeShip,createCaravelBlueprint,localToWorld} from '../simulation.mjs';
import {crewLife,sanitizeInput,shipObjects} from '../naval-core.mjs';
import {initializeComponents,componentCentre} from '../component-damage.mjs';
import {starterBoat,boatLayout,boatStats} from '../campaign-shipyard.mjs';
import {stepCrewJob} from '../crew-jobs.mjs';
import {bountyHull} from '../bounty-ships.mjs';
import {GHOST_CREW} from '../ghost-crew.mjs';
import {coastalWaterPoint} from '../coastal-map.mjs';
import {equippedUtility} from '../hero-loadout.mjs';
import {MORTAR} from '../weapon-profile.mjs';
import {DEFAULT_HERO_ID} from '../heroes.mjs';
import {eligibleHero} from '../hero-entitlements.mjs';
import {breakDeck} from '../deck-damage.mjs';
import {OBJECTIVES,PROJECTS,ACTIVITIES,CONTRACTS,WORLD_EVENTS,simpleBoat,availableObjectives} from './catalog.mjs';
import {mapFrame} from './coordinates.mjs';

export class LanternWorld extends ShipWarsMatch{
 constructor({store,atlas,now=Date.now}={}){
  super({coastalMap:atlas.profile,bots:false,duration:Number.MAX_SAFE_INTEGER,shipLoadouts:Object.fromEntries(['azure','coral'].map(team=>[team,{layout:boatLayout(simpleBoat(starterBoat(3))),revision:1}])),oceanEffects:{seaState:'rippled',windScale:.2,currentScale:.2,vortex:null,vortexSpawn:{chance:0,duration:0}}});
  this.store=store;this.atlas=atlas;this.sites=atlas.sites;this.now=now;this.owners=new Map();this.pending=new Map();this.teamOwners=new Map();this.saveAt=0;
  this.bots=true;
  this.heroRuntime.enemy=(actor,team)=>actor.team!==team&&(actor.hostile||team==='hostile')&&!actor.dead&&!actor.returned;
  this.creatures.length=0;this.marine.creatures=this.creatures;
  for(const [i,ship]of this.ships.entries())Object.assign(ship,{...atlas.berths[i],name:'The Wayfarer',throttle:0,vx:0,vy:0});
  const enemy=makeShip('hostile',false);Object.assign(enemy,{x:0,y:0,name:'Hidden land encounter',phase:'sailing'});initializeComponents(enemy,createCaravelBlueprint(enemy));this.hostileShip=enemy;
  const template=this.crew[0];
  this.guard={...structuredClone(template),id:'cave-raider',team:'hostile',role:'engineer',name:'Hideout raider',hostile:true,bot:true,heroId:'marauder',...crewLife('marauder'),hp:75,maxHp:75,input:sanitizeInput({}),local:{x:84,y:191}};
  this.crew.push(this.guard);this.ships.push(enemy);this.place(this.guard,this.sites.find(s=>s.id==='figurehead'));
 }
 syncBotEnemies(){}
 friendly(a,b){return a!=='hostile'&&b!=='hostile';}
 opponentForShip(ship){
  if(ship.team!=='hostile')return this.ghostActive?this.hostileShip:{x:ship.x,y:ship.y,phase:'inactive'};
  return this.ships.filter(s=>s.team!=='hostile'&&this.crew.some(a=>!a.bot&&a.team===s.team)).sort((a,b)=>Math.hypot(a.x-ship.x,a.y-ship.y)-Math.hypot(b.x-ship.x,b.y-ship.y))[0]??this.ships[0];
 }
 point(actor){return this.heroRuntime.point(actor);}
 place(actor,point){
  const support=this.land.support({...point,z:point.z+.2});
  if(!support)throw Error('No walkable ground at this destination.');
  this.releaseActor(actor);Object.assign(actor,{...crewLife(actor.heroId),flight:null,terrainSupport:support.id,worldPosition:{...point,z:point.z},groundSurface:support,supportShipId:null,supportLocal:null,stationId:null,input:sanitizeInput({}),inputTime:this.time,landPath:[],landDestination:null,path:[],destination:null});
  this.heroRuntime.sync(actor,point);
 }
 join(id,options={}){
  if(!this.store)return super.join(id,options);
  const identity=options.profileId;if(typeof identity!=='string'||!identity)return null;
  const existing=this.crew.find(a=>a.playerId===id);if(existing)return existing;
  const progress=this.store.reframePosition(identity,mapFrame(this.atlas.layout));if(progress.activity)return null;
  const ownTeam=[...this.teamOwners].find(([,owner])=>owner===identity)?.[0];
  const crewOwner=typeof options.crew==='string'?this.owners.get(options.crew):null;
  const crewTeam=crewOwner?[...this.teamOwners].find(([,owner])=>owner===crewOwner)?.[0]:null;
  const team=ownTeam??crewTeam??['azure','coral'].find(t=>!this.teamOwners.has(t));if(!team)return null;
  const savedHero=eligibleHero(progress.heroId,options.heroUnlocks)?progress.heroId:DEFAULT_HERO_ID;
  const actor=super.join(id,{...options,team,heroId:options.heroId??savedHero});if(!actor)return null;
  this.owners.set(id,identity);actor.profileId=identity;
  if(!crewTeam&&!ownTeam){this.teamOwners.set(team,identity);this.restoreShip(team,progress);}
  const city=this.atlas.cities.find(c=>c.id===progress.location)??this.atlas.cities[0];
  const spawn=progress.position&&this.land.support(progress.position)&&this.land.clearance(progress.position)?progress.position:city.id==='rookgaard'?city.spawn:city.point;
  this.place(actor,spawn);
  if(progress.recruits.length||progress.completed.includes('fit-harpoon'))this.assignHelpers(team);
  this.heroLocked=false;return actor;
 }
 leave(id){
  const actor=this.crew.find(a=>a.playerId===id),team=actor?.team;if(actor)this.saveActor(actor);
  this.owners.delete(id);this.pending.delete(id);super.leave(id);
  if(team&&!this.crew.some(a=>!a.bot&&a.team===team))this.teamOwners.delete(team);
 }
 restoreShip(team,p){
  const old=this.ships.find(s=>s.team===team),boat=this.visibleBoat(p),ship=makeShip(team,false,{layout:boatLayout(boat),revision:p.revision+1}),city=this.atlas.cities.find(c=>c.id===p.location)??this.atlas.cities[0];
  Object.assign(ship,boatStats(boat),{...city.berth??this.atlas.cities[0].berth,name:'The Wayfarer',campaignBoat:true,throttle:0});ship.hp=ship.maxHp;initializeComponents(ship,createCaravelBlueprint(ship));
  if(city.id==='rookgaard')Object.assign(ship,this.atlas.berths[team==='coral'?1:0]);
  for(const c of ship.components.filter(c=>c.role==='hull')){const x=componentCentre(ship,c).x,section=x>1?'hull-1':x< -1?'hull-3':'hull-2';if(!p.completed.includes(section))c.hp=Math.max(1,c.maxHp*.25);}
  Object.assign(old,ship);
 }
 visibleBoat(p){
  const boat=structuredClone(p.boat??simpleBoat(starterBoat(3)));
  if(!p.completed.includes('raise-sail'))boat.items=boat.items.filter(i=>i.kind!=='sail');
  if(!p.completed.includes('fit-iron'))boat.items=boat.items.filter(i=>!['cannon','rudder'].includes(i.kind));
  return boat;
 }
 assignHelpers(team){for(const a of this.crew.filter(a=>a.bot&&a.team===team)){a.crewJob=a.role==='rigger'?'sails':'repair';a.name=a.role==='rigger'?'Ivo':'Deckhand';}}
 near(actor,site,radius=3){
  if(!actor||actor.dead||actor.knockdown||actor.water||actor.flight||!site)return false;
  const ship=this.ships.find(s=>s.team===actor.team),point=site.ship?localToWorld(ship,{x:0,y:0}):site,p=this.point(actor);
  return Math.hypot(p.x-point.x,p.y-point.y)<=radius&&(site.sea||site.ship||Math.abs(p.z-site.z)<.85)&&(!actor.terrainSupport||!this.land.ray({...p,z:p.z+.8},{...point,z:(site.sea?p.z:point.z??p.z)+.8}));
 }
 active(id){const identity=this.owners.get(id),actor=this.crew.find(a=>a.playerId===id);if(!identity||!actor)throw Error('Rejoin with your verified captain.');return {identity,actor,p:this.store.load(identity),ship:this.ships.find(s=>s.team===actor.team)};}
 publicEvent(identity){const cycle=Math.floor(this.now()/900000),event=WORLD_EVENTS[cycle%WORLD_EVENTS.length];return this.store.eventClaimed(identity,event.id,cycle)?null:{...this.sites.find(s=>s.id===event.site),...event,cycle};}
 command(id,command){
  try{
   const {identity,actor,p,ship}=this.active(id);
   if(!command||typeof command!=='object'||Array.isArray(command))throw Error('Invalid world command.');
   if(command.action==='interact'){
    const site=this.sites.find(s=>s.id===command.site);if(!this.near(actor,site,site?.sea?18:3))throw Error('Walk to this landmark on the same floor first.');
    const contract=CONTRACTS.find(c=>c.id===p.contract?.id);
    if(contract&&site.id===(p.contract.collected?contract.destination:contract.source)){
     if(contract.sea&&!this.onOwnShip(actor)&&!p.contract.collected)throw Error('Sail to the survivor aboard your ship.');
     this.store.contractVisit(identity,site.id);return {ok:true,message:p.contract.collected?'Contract delivered. Your salvage is stored safely.':'Cargo aboard. Return to the named contact; defeat will lose this delivery.'};
    }
    const objective=availableObjectives(p).find(o=>o.site===site.id&&!['ship-repair','encounter'].includes(o.kind));
    if(!objective)throw Error('There is no unfinished adventure here yet.');
    if(objective.guard&&!this.guard.dead)throw Error('Defeat the hideout raider before recovering its cache.');
    if(objective.kind==='repair'&&equippedUtility(actor)!=='hammer')throw Error('Equip the repair hammer at port before starting this project.');
    if(objective.kind==='sail'&&!this.onOwnShip(actor))throw Error('Sail here aboard your ship.');
    if(objective.kind==='dock'&&Math.hypot(ship.vx,ship.vy)>.8)throw Error('Slow the ship before docking.');
    if(!objective.seconds)this.credit(actor,objective);else this.pending.set(id,{objective:objective.id,site:site.id,at:this.time});
    return {ok:true,message:objective.kind==='repair'?'Press 3 to select your hammer and click once while staying beside the project.':objective.seconds?'Keep close while you '+objective.title.toLowerCase()+'.':objective.text??objective.title};
   }
   if(command.action==='depart'){
    if(!p.completed.includes('fit-harpoon'))throw Error('Finish your own ship projects before taking the helm.');
    const site=this.sites.find(s=>s.id==='rook-dock');if(!this.near(actor,site,20))throw Error('Return to the landing first.');
    this.board(actor);return {ok:true};
   }
   if(command.action==='contract'){
    const city=this.atlas.cities.find(c=>c.id===p.location);if(!this.near(actor,city?.point,4))throw Error('Speak to your city’s contact first.');
    this.store.acceptContract(identity,command.id);return {ok:true,message:'Contract accepted. Follow the journal marker.'};
   }
   if(command.action==='public-event'){
    const event=this.publicEvent(identity);if(!event||!this.onOwnShip(actor)||!this.near(actor,event,10)||Math.hypot(ship.vx,ship.vy)>1)throw Error('Sail close to the salvage and slow to recover it.');
    for(const member of this.crew.filter(a=>!a.bot&&a.team===actor.team&&this.near(a,event,10))){const owner=this.owners.get(member.playerId);if(this.store.load(owner).completed.includes('thais-arrival')&&!this.store.eventClaimed(owner,event.id,event.cycle))this.store.claimEvent(owner,event.id,event.cycle);}
    return {ok:true,message:'Your crew recovered its salvage shares. Other captains can still recover theirs.'};
   }
   if(command.action==='board'){
    if(!p.completed.includes('fit-harpoon'))throw Error('Finish your own ship projects before boarding.');
    if(Math.hypot(this.point(actor).x-ship.x,this.point(actor).y-ship.y)>10)throw Error('Walk to your own ship’s berth first.');this.board(actor);return {ok:true};
   }
   if(command.action==='travel'){
    const city=this.atlas.cities.find(c=>c.id===command.city);if(!city||!p.ports.includes(city.id))throw Error('Discover this city before buying passage.');
    const current=this.atlas.cities.find(c=>c.id===p.location);if(!current||!this.near(actor,{...current.point},12))throw Error('Speak to your harbor contact first.');
    this.store.discover(identity,city.id);this.store.mutate(identity,state=>{state.position=null;});this.place(actor,city.point);
    if(this.teamOwners.get(actor.team)===identity)this.restoreShip(actor.team,{...p,location:city.id});return {ok:true};
   }
   if(command.action==='activity'){
    const activity=ACTIVITIES[command.activity],city=this.atlas.cities.find(c=>c.id===activity?.city);if(!city||!this.near(actor,city.point,4))throw Error('Speak to the activity NPC in person first.');
    if(!p.ports.includes(city.id))throw Error('Register at this city first.');
    const reservation=this.store.reserve(identity,command.activity);return {ok:true,reservation,activity:command.activity};
   }
   if(command.action==='register'){
    const city=this.atlas.cities.find(c=>c.id===command.city);if(!city||!this.near(actor,city.point,4))throw Error('Reach this city’s contact first.');
    if(city.id!=='rookgaard'&&!p.completed.includes('thais-arrival'))throw Error('Complete the first crossing and register in Thais first.');
    this.store.discover(identity,city.id);return {ok:true,message:'Registered at '+city.name+'.'};
   }
   if(command.action==='refit'){
    if(this.teamOwners.get(actor.team)!==identity)throw Error('Only the captain can refit this ship. Board your own ship to change it.');
    const city=this.atlas.cities.find(c=>c.id===p.location);if(!p.boat||!this.near(actor,city?.point,10))throw Error('Refit your owned ship at a discovered port.');
    this.store.refit(identity,command.revision,command.operations);
    this.restoreShip(actor.team,this.store.load(identity));return {ok:true};
   }
   if(command.action==='recover'){this.recover(actor);return {ok:true,message:'Rescued to your last safe harbor. Unsecured cargo was lost.'};}
   if(command.action==='cancel'){this.pending.delete(id);return {ok:true};}
   throw Error('Unknown world action.');
  }catch(error){return {ok:false,error:error.message};}
 }
 onOwnShip(actor){return !actor.terrainSupport&&!actor.flight&&!actor.water&&!actor.dead;}
 board(actor){this.releaseActor(actor);Object.assign(actor,{...crewLife(actor.heroId),z:.85,terrainSupport:null,worldPosition:null,flight:null,groundSurface:null,supportShipId:null,supportLocal:null,local:{x:-1,y:.65},input:sanitizeInput({}),inputTime:this.time});
  const p=this.store.load(this.owners.get(actor.playerId));if(p.completed.includes('crossing-light')&&!p.completed.includes('crossing-repair'))this.crossingDamage(actor);
 }
 crossingDamage(actor){const ship=this.ships.find(s=>s.team===actor.team),part=ship.components.find(c=>c.objectId==='rigging');if(part){part.hp=Math.max(1,part.maxHp*.5);ship.damageRevision++;actor.crossingDamage={part:part.id,hp:part.hp};}}
 credit(actor,o){
  const eligible=this.crew.filter(a=>!a.bot&&a.team===actor.team&&this.owners.has(a.playerId)&&this.near(a,this.sites.find(s=>s.id===o.site),o.radius??8));
  if(!eligible.includes(actor))eligible.push(actor);
  for(const member of eligible){const identity=this.owners.get(member.playerId),p=this.store.load(identity);if(p.completed.includes(o.id)||!o.needs.every(need=>p.completed.includes(need)))continue;
   this.store.complete(identity,o.id);if(o.recruit)this.assignHelpers(member.team);
   if(o.id==='fit-harpoon')this.assignHelpers(member.team);
   if(['hull-3','fit-iron','raise-sail','fit-harpoon'].includes(o.id)&&this.teamOwners.get(member.team)===identity)this.restoreShip(member.team,this.store.load(identity));
   if(o.id==='crossing-light'){
    this.crossingDamage(member);
   }
  }
  this.emit('lantern-objective',{actorId:actor.id,objective:o.id});
  if(o.id==='ghost-signal')this.startGhost();
 }
 input(id,value,sequence){
  const result=super.input(id,value,sequence),actor=this.crew.find(a=>a.playerId===id);
  if(actor&&value?.hammer===true&&actor.itemSlot===3&&equippedUtility(actor)==='hammer'&&this.heroRuntime.canAct(actor))actor.lanternHammerAt=this.time;
  return result;
 }
 startGhost(){
  if(this.ghostActive)return;this.ghostActive=true;
  const signal=this.sites.find(s=>s.id==='ghost-signal'),old=this.hostileShip,ship=makeShip('hostile',true,{layout:bountyHull(5),revision:1});
  Object.assign(ship,{...coastalWaterPoint(this.atlas.profile,{x:signal.x-42,y:signal.y},24),heading:0,name:'The Lightless Watch',hp:1800,maxHp:1800,throttle:0});initializeComponents(ship,createCaravelBlueprint(ship));Object.assign(old,ship);
  const template=this.crew.find(a=>a.bot&&!a.hostile)??this.guard;
  for(const [i,ghost]of GHOST_CREW.entries())this.crew.push({...structuredClone(template),id:'lantern-ghost:'+ghost.id,team:'hostile',role:ghost.role,bot:true,playerId:null,hostile:true,ghost:true,enemyType:ghost.id,heroId:['corsair','buccaneer','cutthroat','marauder','quartermaster'][i],name:ghost.name,...crewLife('corsair'),hp:100,maxHp:100,worldPosition:null,terrainSupport:null,groundSurface:null,flight:null,water:null,local:{x:-3+i,y:.6},stationId:null,input:sanitizeInput({}),inputTime:this.time,path:[],destination:null,crewJob:null});
  this.emit('lantern-ghost-arrived',{x:old.x,y:old.y});
 }
 killActor(actor,...args){super.killActor(actor,...args);if(actor.hostile)actor.respawnAt=Infinity;}
 damageActor(actor,amount,team=null){if(!actor.hostile&&team&&team!=='hostile')return false;
  return super.damageActor(actor,amount,team);
 }
 damageComponent(ship,id,amount,team,...rest){if(team&&this.friendly(ship.team,team))return false;return super.damageComponent(ship,id,amount,team,...rest);}
 cannonExplosion(point,team,...rest){
  const crew=this.crew;this.crew=crew.filter(actor=>!this.friendly(actor.team,team));
  try{return super.cannonExplosion(point,team,...rest);}finally{this.crew=crew;}
 }
 mortarExplosion(point,team,direction,creature){this.cannonExplosion(point,team,direction,MORTAR,creature);for(const ship of this.ships)if(!this.friendly(ship.team,team))breakDeck(this,ship,point,team);}
 attachHarpoon(shell,target,point,kind='ship'){if(kind==='ship'&&this.friendly(shell.team,target.team))return false;return super.attachHarpoon(shell,target,point,kind);}
 damageHulls(hits){return super.damageHulls(hits.filter(h=>!h.attackingTeam||!this.friendly(h.ship.team,h.attackingTeam)));}
 finish(){/* A shared world has no match timer or sink-count victory. */}
 crewStep(actor,ship,dt){
  if(actor.hostile){if(actor.ghost)return super.crewStep(actor,ship,dt);actor.stationId=null;return sanitizeInput({});}
  if(actor.bot){if(actor.crewJob){stepCrewJob(this,actor,ship,dt,shipObjects(ship));return sanitizeInput({});}return sanitizeInput({});}
  const p=this.store?.load(this.owners.get(actor.playerId));
  if(p&&!p.completed.includes('fit-harpoon')&&!actor.terrainSupport&&!actor.flight&&!actor.water){this.place(actor,this.atlas.cities[0].point);return sanitizeInput({});}
  return super.crewStep(actor,ship,dt);
 }
 recover(actor){
  const identity=this.owners.get(actor.playerId);if(!identity)return;const p=this.store.recover(identity),city=this.atlas.cities.find(c=>c.id===p.home)??this.atlas.cities[0];
  this.pending.delete(actor.playerId);this.place(actor,city.point);if(this.teamOwners.get(actor.team)===identity)this.restoreShip(actor.team,p);
 }
 saveActor(actor){const identity=this.owners.get(actor.playerId);if(!identity||actor.dead||actor.water)return;
  const point=this.point(actor);this.store.mutate(identity,p=>{p.position=actor.terrainSupport?point:null;p.positionFrame=mapFrame(this.atlas.layout);p.heroId=actor.heroId;});
 }
 step(dt){
  if(!this.store)return;this.duration=Number.MAX_SAFE_INTEGER;
  super.step(dt);
  for(const actor of this.crew.filter(a=>!a.bot)){
   const identity=this.owners.get(actor.playerId);if(!identity)continue;
   if(actor.dead){this.recover(actor);continue;}
   const p=this.store.load(identity),pending=this.pending.get(actor.playerId);
   if(pending){const o=OBJECTIVES.find(o=>o.id===pending.objective),site=this.sites.find(s=>s.id===pending.site);if(!this.near(actor,site,3)){this.pending.delete(actor.playerId);}else if(this.time-pending.at>=o.seconds&&(o.kind!=='repair'||actor.lanternHammerAt>=pending.at&&this.time-actor.lanternHammerAt>=.65)){this.credit(actor,o);this.pending.delete(actor.playerId);}}
   for(const o of availableObjectives(p).filter(o=>['sail','dock'].includes(o.kind)))if(this.onOwnShip(actor)&&this.near(actor,this.sites.find(s=>s.id===o.site),o.radius??14)&&!(o.kind==='dock'&&Math.hypot(...[this.ships.find(s=>s.team===actor.team).vx,this.ships.find(s=>s.team===actor.team).vy])>.8))this.credit(actor,o);
   if(p.completed.includes('crossing-light')&&!p.completed.includes('crossing-repair')&&actor.crossingDamage){const ship=this.ships.find(s=>s.team===actor.team),part=ship.components.find(c=>c.id===actor.crossingDamage.part);if(part&&part.hp>actor.crossingDamage.hp+.1)this.store.complete(identity,'crossing-repair');}
   if(p.completed.includes('ghost-signal')&&!p.completed.includes('ghost-victory')&&this.near(actor,this.sites.find(s=>s.id==='ghost-signal'),120))this.startGhost();
   if(this.ghostActive&&!p.completed.includes('ghost-victory')&&p.completed.includes('ghost-signal')&&(this.hostileShip.hp<=0||this.crew.filter(a=>a.ghost).every(a=>a.dead)))this.store.complete(identity,'ghost-victory');
  }
  if(this.guard.dead)this.guard.respawnAt=Infinity;
  else{
   const target=this.crew.find(a=>!a.bot&&!a.dead&&Math.hypot(this.point(a).x-this.guard.worldPosition.x,this.point(a).y-this.guard.worldPosition.y)<6&&Math.abs(this.point(a).z-this.guard.worldPosition.z)<1);
   if(target&&this.time>=(this.guard.attackAt??0)){this.guard.attackAt=this.time+1.5;this.damageActor(target,8,'hostile');this.effect('impact',target.worldPosition.x,target.worldPosition.y,'hostile',.25);}
  }
  for(const ship of this.ships.filter(s=>s.team!=='hostile')){
   const owner=this.teamOwners.get(ship.team),p=owner&&this.store.load(owner);if(p&&!p.completed.includes('fit-harpoon'))Object.assign(ship,{...this.atlas.berths[ship.team==='coral'?1:0],vx:0,vy:0,turnRate:0,throttle:0});
   if(ship.phase==='sinking'){for(const a of this.crew.filter(a=>!a.bot&&a.team===ship.team))this.recover(a);}
  }
  if(this.time>=this.saveAt){this.saveAt=this.time+15;for(const actor of this.crew.filter(a=>!a.bot))this.saveActor(actor);}
 }
 journal(id){
  const {identity,actor,p,ship}=this.active(id),pending=this.pending.get(id),point=this.point(actor);
  const contract=CONTRACTS.find(c=>c.id===p.contract?.id),objectives=availableObjectives(p),event=p.completed.includes('thais-arrival')?this.publicEvent(identity):null;
  if(contract)objectives.unshift({id:'contract:'+contract.id,title:(p.contract.collected?'Deliver: ':'Recover: ')+contract.title,site:p.contract.collected?contract.destination:contract.source,chapter:'contract',kind:'contract'});
  if(event)objectives.push({id:'event:'+event.id,title:event.title,site:event.site,chapter:'event',kind:'event'});
  return {progress:p,projects:PROJECTS,objectives,event,contracts:CONTRACTS.filter(c=>c.city===p.location),sites:this.sites,cities:this.atlas.cities,nearby:this.sites.filter(s=>this.near(actor,s,s.sea?18:4)).map(s=>s.id),pending:pending?{...pending,elapsed:this.time-pending.at}:null,position:point,ship:{x:ship.x,y:ship.y,hp:ship.hp,maxHp:ship.maxHp},crewCode:[...this.owners].find(([,owner])=>owner===this.teamOwners.get(actor.team))?.[0]};
 }
 snapshot(options){const s=super.snapshot(options);s.mode='lantern-sea';s.heroLocked=false;
  const hostile=s.ships.find(ship=>ship.team==='hostile');s.ships=s.ships.filter(ship=>ship.team!=='hostile'&&this.teamOwners.has(ship.team));
  // NPCs are presentation actors, never candidates for combat or stored creature pointers.
  const sample=s.crew.find(a=>a.team==='azure');
  const humans=this.crew.filter(a=>!a.bot).map(a=>this.point(a));
  s.crew=s.crew.filter(a=>a.hostile?!a.dead:!a.bot||a.crewJob&&this.teamOwners.has(a.team)).concat(this.atlas?.sites.filter(site=>site.npc&&humans.some(p=>Math.hypot(p.x-site.x,p.y-site.y)<150)).map((site,i)=>({...sample,id:'npc:'+site.id,name:site.name.split(' · ')[0],bot:true,npc:true,role:'visitor',heroId:['quartermaster','corsair','buccaneer'][i%3],character:null,team:s.ships[0]?.team??'azure',terrainSupport:this.land.support(site)?.id??'npc',worldPosition:{x:site.x,y:site.y,z:site.z},local:{x:0,y:0},stationId:null,hp:100,maxHp:100,dead:false,moving:false,walking:true,flight:null,water:null,abilities:null,acknowledgedInput:null}))??[]);
  // Land enemies use a visible ship only for renderer ownership; their actual faction stays authoritative.
  if(this.ghostActive)s.ships.push(hostile);
  else for(const actor of s.crew.filter(a=>a.hostile))actor.team=s.ships[0]?.team??'azure';
  return s;
 }
}
