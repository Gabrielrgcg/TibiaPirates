import {SINKING} from './sinking.mjs';
import {ShipWarsMatch,createCaravelBlueprint,clamp,angleDelta,objectById} from './simulation.mjs';
import {bountyHull,SHIP_DESIGNS} from './bounty-ships.mjs';
import {arcadeWeather,voyageRoute,routeProgress,actGrade,BOSS_INTRO_SECONDS,BOSS_SPAWN_X,BOSS_DEFEAT,ARCADE_LIMIT_SECONDS} from './arcade-rules.mjs';
export {bountyHull} from './bounty-ships.mjs';
import {initializeComponents} from './component-damage.mjs';
import {enemyById} from './ghost-crew.mjs';
import {BOUNTY_ACTS,encounterQuote} from './bounty-rules.mjs';
import {generateBountyMap,terrainBody} from './bounty-map.mjs';
import {collisionSubsteps} from './ship-collision.mjs';
import {advanceTerrain,resolveTerrain,terrainSnapshot} from './floating-terrain.mjs';
import {starterBoat,boatLayout,checkBoat,boatStats,SHIPYARD_COMMAND_FIELDS,SHIPYARD_ACTIONS} from './campaign-shipyard.mjs';
import {snapshotMetadata} from './snapshot-metadata.mjs';
import {seaCourse} from './sea-navigation.mjs';
import {movingTerrain} from './terrain-index.mjs';
import {legacyCrew} from './campaign-crew.mjs';
import {heroById} from './heroes.mjs';
import {fittingItem} from './ship-classes.mjs';

export class BountyCampaign extends ShipWarsMatch{
  constructor({store,index=0,difficulty='standard',seed=860,profile=null}={}){
    const map=generateBountyMap({index,difficulty,seed});
    const boat=profile?.boat??starterBoat(),checked=checkBoat(boat);
    super({seed,map,bots:true,duration:ARCADE_LIMIT_SECONDS,oceanEffects:arcadeWeather(0,index),shipLoadouts:{azure:{layout:checked.layout??boatLayout(boat),revision:profile?`${profile.id}:${profile.revision}`:'starter'},coral:{layout:bountyHull(index),revision:index+1}}});
    this.terrain=map.islands.map(terrainBody);
    this.store=store;this.actIndex=index;this.difficulty=difficulty;this.quote=encounterQuote(index,difficulty);
    this.defeatCutscene=null;this.victoryStats=null;this.pendingBossImpact=null;
    this.campaignPhase='intro';this.identity=null;this.receipt=null;this.profile=profile??{gold:0,unlocked:0,achievements:[]};this.saves=[];this.voyageId=crypto.randomUUID();
    this.route=voyageRoute(index);this.routeIndex=1;this.sailingProgress=0;this.weather=arcadeWeather(0,index);this.cutsceneElapsed=0;this.combatStarted=0;
    const own=this.ships[0],boss=this.ships[1];
    Object.assign(own,boatStats(boat));own.hp=own.maxHp;own.inertia=own.mass*(boat.length**2+boat.width**2)/12;
    own.campaignBoat=true;
    for(const sail of own.sails)sail.maxArea=fittingItem(boat.items.find(i=>i.id===sail.id)?.model)?.sailArea??4;
    for(const weapon of own.harpoons)weapon.material=boat.items.find(i=>i.id===weapon.id)?.chain?'chain':'rope';
    initializeComponents(own,createCaravelBlueprint(own));
    const previousCentre={x:(own.x+boss.x)/2,y:(own.y+boss.y)/2};
    Object.assign(own,{x:this.route[0].x,y:map.height/2,heading:0,name:'The Peregrine'});
    Object.assign(boss,{x:BOSS_SPAWN_X,y:map.height/2+12,heading:Math.PI,name:this.act.ship,hp:this.quote.hullHp,maxHp:this.quote.hullHp});
    for(const c of this.creatures){c.x=clamp(c.x+(own.x+boss.x)/2-previousCentre.x,10,map.width-10);c.y=clamp(c.y+(own.y+boss.y)/2-previousCentre.y,10,map.height-10);}
    initializeComponents(boss,createCaravelBlueprint(boss));
    const enemies=this.crew.filter(a=>a.team==='coral');
    const hires=profile?.crew??legacyCrew(),friendly=this.crew.filter(a=>a.team==='azure'),human=friendly.find(a=>a.role==='port');
    const available=friendly.filter(a=>a!==human);
    const hired=hires.map((hire,i)=>Object.assign(available[i],{heroId:hire.heroId,name:heroById(hire.heroId).name,crewJob:hire.job,hp:heroById(hire.heroId).hp,maxHp:heroById(hire.heroId).hp,stationId:null}));
    this.crew=[human,...hired].concat(this.act.villains.map((id,i)=>{
      const definition=enemyById(id),a=enemies[i],hp=Math.round(this.quote.crewHp/this.act.villains.length);
      Object.assign(a,{role:this.actIndex===5?definition.role:'helm',enemyType:id,name:definition.name,hp,maxHp:hp});
      const station=this.actIndex<5||definition.role==='helm'?'helm':definition.role==='port'?'port-0':definition.role==='starboard'?'mortar':definition.role==='rigger'?'rigging':null;
      a.local={...(objectById(station,boss)?.stand??{x:-1,y:1})};return a;
    }));
    this.waypoint=this.route[this.routeIndex];
  }
  get act(){return BOUNTY_ACTS[this.actIndex];}
  syncBotEnemies(){/* Encounter identities are fixed even when a solo boss changes station. */}
  botMayCallNature(actor){return actor.team==='coral'&&this.time>=this.combatStarted+4+3*this.act.villains.indexOf(actor.enemyType);}
  join(playerId,options={}){
    if(this.crew.some(a=>!a.bot&&a.playerId!==playerId))return null;
    if(typeof options.profileId!=='string'||!options.profileId)return null;
    this.identity=options.profileId;
    this.saves=this.store.listCampaigns(this.identity);
    return super.join(playerId,{...options,heroUnlocks:this.store.heroUnlocks(this.identity),team:'azure',role:'port'});
  }
  switchSeat(playerId){return this.crew.find(a=>a.playerId===playerId)??null;}
  input(playerId,value,sequence){return ['approach','combat'].includes(this.campaignPhase)?super.input(playerId,value,sequence):false;}
  refitCommand(){return {ok:false,error:'Use the Shipyard at port to change your campaign boat.'};}
  restoreCampaign(profile){
    const humans=this.crew.filter(a=>!a.bot).map(a=>({id:a.playerId,name:a.name,heroId:a.heroId,character:a.character,profileId:this.identity,cardUnlocks:a.cardUnlocks,heroLoadout:a.heroLoadout}));
    const fresh=new BountyCampaign({store:this.store,index:Math.min(this.actIndex,profile.unlocked),difficulty:this.difficulty,seed:this.map.seed,profile});
    Object.assign(this,fresh);this.heroRuntime.world=this;this.aftermath.world=this;this.marine.world=this;this.natureCall.world=this;this.krakenPlayers.world=this;
    for(const human of humans)this.join(human.id,human);
  }
  campaignCommand(playerId,command){
    if(!this.crew.some(a=>!a.bot&&a.playerId===playerId))return {ok:false,error:'Not aboard this expedition.'};
    const fields={list:[],create:['slot','replaceId','width'],load:[],hire:['heroId'],assign:['heroId','job'],...SHIPYARD_COMMAND_FIELDS,'shipyard-save':['operations'],sail:['act','difficulty','seed'],pause:[],resume:[],harbor:[],'skip-intro':[],engage:[],'defeat-camera-ready':['sceneId']};
    if(!command||!Object.hasOwn(fields,command.action)||Object.keys(command).some(k=>!['action','campaignId','revision',...fields[command.action]].includes(k)))return {ok:false,error:'Invalid campaign command.'};
    if(command.action==='harbor'&&command.campaignId&&command.campaignId!==this.profile.id)return {ok:false,error:'Campaign changed. Reload before returning to port.'};
    const inPort=['intro','reward','defeat','complete'].includes(this.campaignPhase);
    if(['list','create','load',...SHIPYARD_ACTIONS,'shipyard-save','hire','assign'].includes(command.action)){
      if(!inPort)return {ok:false,error:'Return to port before changing the campaign.'};
      try{
        if(command.action==='list'){this.saves=this.store.listCampaigns(this.identity);return {ok:true};}
        let save;
        if(command.action==='create')save=this.store.createCampaign(this.identity,command.slot,{replaceId:command.replaceId,width:command.width});
        else if(command.action==='load')save=this.store.loadCampaign(this.identity,command.campaignId);
        else{
          if(command.campaignId!==this.profile.id)return {ok:false,error:'Campaign changed. Reload before editing.'};
          save=['hire','assign'].includes(command.action)?this.store.editCrew(this.identity,command):this.store.editCampaign(this.identity,command);
        }
        this.restoreCampaign(save);return {ok:true};
      }catch(error){return {ok:false,error:error.message};}
    }
    if(command.action==='defeat-camera-ready'&&this.campaignPhase==='boss-defeat'){
      const scene=this.defeatCutscene;
      if(scene.stage!=='framing'||command.sceneId!==scene.id||scene.elapsed<BOSS_DEFEAT.travelSeconds-1e-7)return {ok:false,error:'The defeat camera is not ready.'};
      super.sinkShip(this.ships[1],this.pendingBossImpact);scene.stage='sinking';scene.elapsed=0;
      this.emit('boss-defeat-sinking',{sceneId:scene.id});return {ok:true};
    }
    if(command.action==='pause'&&['approach','combat'].includes(this.campaignPhase)){this.pausedPhase=this.campaignPhase;this.campaignPhase='paused';return {ok:true};}
    if(command.action==='resume'&&this.campaignPhase==='paused'){this.campaignPhase=this.pausedPhase;return {ok:true};}
    if(command.action==='harbor'&&this.profile.id){
      try{this.restoreCampaign(this.store.loadCampaign(this.identity,this.profile.id));return {ok:true};}
      catch(error){return {ok:false,error:error.message};}
    }
    if(command.action==='skip-intro'&&['cinematic','bounty'].includes(this.campaignPhase)){this.weather=arcadeWeather(1,this.actIndex);this.environment.effects=this.weather;this.campaignPhase='bounty';return {ok:true};}
    if(command.action==='engage'&&this.campaignPhase==='bounty'){
      this.campaignPhase='combat';this.combatStarted=this.time;this.emit('bounty-engaged',{actId:this.act.id});return {ok:true};
    }
    if(command.action==='sail'&&['intro','reward','defeat','complete'].includes(this.campaignPhase)){
      const index=command.act??(this.campaignPhase==='reward'?Math.min(5,this.actIndex+1):this.actIndex);
      let profile;
      try{profile=this.store.loadCampaign(this.identity,command.campaignId);}catch(error){return {ok:false,error:error.message};}
      if(profile.id!==this.profile.id||profile.revision!==command.revision)return {ok:false,error:'Campaign changed. Reload before sailing.'};
      if(profile.boat.version!==3)return {ok:false,error:'Preview and convert your boat in the Shipyard before sailing.'};
      const checked=checkBoat(profile.boat);if(!checked.ready)return {ok:false,error:checked.error??checked.reason};
      if(!Number.isInteger(index)||index<0||index>profile.unlocked)return {ok:false,error:'That act is locked.'};
      let fresh;
      const seed=command.seed??this.map.seed;
      if(!Number.isSafeInteger(seed)||seed<0||seed>4294967295)return {ok:false,error:'Map seed must be a whole number from 0 to 4294967295.'};
      try{fresh=new BountyCampaign({store:this.store,index,difficulty:command.difficulty??this.difficulty,seed,profile});}
      catch{return {ok:false,error:'Choose a valid difficulty.'};}
      const humans=this.crew.filter(a=>!a.bot).map(a=>({id:a.playerId,name:a.name,heroId:a.heroId,character:a.character,profileId:this.identity,cardUnlocks:a.cardUnlocks,heroLoadout:a.heroLoadout}));
      Object.assign(this,fresh);this.heroRuntime.world=this;this.aftermath.world=this;this.marine.world=this;this.natureCall.world=this;this.krakenPlayers.world=this;
      for(const human of humans)this.join(human.id,human);
      this.campaignPhase='approach';return {ok:true};
    }
    return {ok:false,error:'That action is unavailable in this phase.'};
  }
  crewStep(actor,ship,dt){
    if(actor.team==='coral'&&this.campaignPhase!=='combat')return {};
    if(actor.team==='coral'&&this.actIndex<5&&!actor.dead){
      const own=this.ships[0],distance=Math.hypot(own.x-ship.x,own.y-ship.y);
      const broadside=Math.abs(angleDelta(Math.atan2(own.y-ship.y,own.x-ship.x)-ship.heading+Math.PI/2));
      const role=distance>42||broadside>.65?'helm':this.act.id==='brakka'?'starboard':'port';
      if(actor.role!==role){this.releaseActor(actor);actor.role=role;}
    }
    return super.crewStep(actor,ship,dt);
  }
  integrateFleet(dt,controls){
    this.terrainCurrents=new Map(movingTerrain(this.terrain).map(o=>[o.id,this.environment.sample(o).current]));
    const own=this.ships[0],boss=this.ships[1],helm=this.crew.find(a=>a.team==='azure'&&a.stationId==='helm');
    if(this.campaignPhase==='approach'){
      if(helm?.bot){own.throttle=.9;controls.set(own.id,seaCourse(own,this.waypoint,this.terrain,this.map));}
      boss.throttle=0;controls.set(boss.id,{turn:0,brake:true});
    }else if(this.campaignPhase==='combat'&&helm?.bot){
      const distance=Math.hypot(boss.x-own.x,boss.y-own.y),player=this.crew.find(a=>a.team==='azure'&&!a.bot),station=objectById(player?.stationId,own);
      const bearing=Math.atan2(boss.y-own.y,boss.x-own.x)+(distance<=48?(station?.side==='starboard'?-1:1)*Math.PI/2:0);
      own.throttle=distance>48?.9:distance<22?.12:.3;
      controls.set(own.id,{turn:clamp(angleDelta(bearing-own.heading)*1.5,-1,1),brake:distance<16});
    }
    super.integrateFleet(dt,controls);
  }
  collisionSubsteps(dt){return collisionSubsteps([...this.ships,...movingTerrain(this.terrain)],dt);}
  integrateAdditionalBodies(dt,loads){super.integrateAdditionalBodies(dt,loads);advanceTerrain(this.terrain,dt,this.map,o=>this.terrainCurrents.get(o.id));}
  resolveShipCollision(){
    super.resolveShipCollision();
    if(this.phase!=='live')return;
    resolveTerrain(this.ships,this.terrain,(ship,island,hit)=>{
      this.emit('terrain-collision',{shipId:ship.id,islandId:island.id,x:hit.point.x,y:hit.point.y,energyLost:hit.energyLost,damage:hit.damageA,kind:island.kind});
      this.damage(ship,hit.damageA,null,hit.point);
    });
  }
  reloadWeapon(ship,weapon,actor,dt,held){return super.reloadWeapon(ship,weapon,actor,dt*(actor?.team==='coral'?this.quote.reloadRate:1),held);}
  damageHulls(hits){return super.damageHulls(hits.filter(hit=>hit.ship.team!=='coral'||this.campaignPhase==='combat'));}
  damageActor(actor,amount,team){return actor.team==='coral'&&this.campaignPhase!=='combat'?false:super.damageActor(actor,amount,team);}
  damageComponent(ship,...args){return ship.team==='coral'&&this.campaignPhase!=='combat'?false:super.damageComponent(ship,...args);}
  respawnActor(actor){if(actor.team!=='coral')super.respawnActor(actor);}
  sinkShip(ship,impact=null){
    if(ship.team==='coral'&&this.campaignPhase==='boss-defeat'&&this.defeatCutscene.stage==='framing')return;
    if(ship.team==='coral'&&this.campaignPhase==='combat'){
      ship.hp=0;ship.phase='defeated';ship.sinking=0;this.pendingBossImpact=impact??ship.lastImpact;return;
    }
    return super.sinkShip(ship,impact);
  }
  stepSinking(ship,dt){if(ship.phase==='sinking')return super.stepSinking(ship,dt,false);}
  finish(){/* Campaign victory is settled from actual hull/crew defeat below, not the 5v5 score. */}
  settle(){
    if(!['approach','combat'].includes(this.campaignPhase))return;
    const own=this.ships[0],boss=this.ships[1];
    // Simultaneous destruction is a defeat: never mint a bounty for a lost expedition.
    if(own.hp<=0||own.phase==='sinking'){this.campaignPhase='ship-defeat';this.beginSinkingAftermath();return;}
    if(this.time>=this.duration){this.campaignPhase='defeat';this.projectiles=[];this.natureCall.clear();return;}
    if(this.campaignPhase!=='combat')return;
    if(boss.hp>0&&this.crew.some(a=>a.team==='coral'&&!a.dead))return;
    boss.hp=0;boss.phase='defeated';boss.sinking=0;
    this.victoryStats={seconds:this.time,integrity:own.hp/own.maxHp};
    this.defeatCutscene={id:crypto.randomUUID(),stage:'framing',elapsed:0,travelSeconds:BOSS_DEFEAT.travelSeconds,sinkSeconds:SINKING.duration,holdSeconds:BOSS_DEFEAT.holdSeconds};
    this.campaignPhase='boss-defeat';this.projectiles=[];this.tethers=[];this.effects=[];this.natureCall.clear();
    for(const actor of this.crew){actor.input={};actor.inputTime=-Infinity;actor.path=[];actor.destination=null;}
    this.emit('boss-defeated',{actId:this.act.id,sceneId:this.defeatCutscene.id});
  }
  completeBossDefeat(){
    if(this.campaignPhase!=='boss-defeat'||this.defeatCutscene.stage!=='sinking')return;
    this.receipt=this.store.clearCampaign(this.identity,this.profile.id,this.actIndex,this.difficulty,this.voyageId);
    this.receipt={...this.receipt,grade:actGrade(this.victoryStats),seconds:Math.round(this.victoryStats.seconds),integrity:Math.round(this.victoryStats.integrity*100)};
    this.profile=this.receipt.profile;this.saves=this.store.listCampaigns(this.identity);
    for(const actor of this.crew.filter(a=>!a.bot))actor.heroUnlocks=this.store.heroUnlocks(this.identity);
    this.campaignPhase='reward';this.projectiles=[];this.tethers=[];this.natureCall.clear();
    this.emit('bounty-cleared',{actId:this.act.id,paid:this.receipt.paid,achievement:this.act.achievement});
  }
  step(dt){
    if(!Number.isFinite(dt)||dt<=0)return;
    if(this.campaignPhase==='ship-defeat'){if(this.stepSinkingAftermath(Math.min(dt,.1)))this.campaignPhase='defeat';return;}
    if(this.campaignPhase==='boss-defeat'){
      const delta=Math.min(dt,.1),scene=this.defeatCutscene;
      if(this.ships[0].hp<=0){this.campaignPhase='defeat';return;}
      this.time+=delta;this.environment.advance(delta);
      for(const effect of this.effects)effect.age+=delta;this.effects=this.effects.filter(e=>e.age<e.life);
      if(scene.stage==='framing'){scene.elapsed=Math.min(scene.travelSeconds,scene.elapsed+delta);return;}
      super.stepSinking(this.ships[1],delta,false);scene.elapsed+=delta;
      if(scene.elapsed>=scene.sinkSeconds+scene.holdSeconds-1e-7)this.completeBossDefeat();return;
    }
    if(this.campaignPhase==='cinematic'){
      this.time+=Math.min(dt,.1);this.environment.advance(Math.min(dt,.1));
      this.cutsceneElapsed=Math.min(BOSS_INTRO_SECONDS,this.cutsceneElapsed+Math.min(dt,.1));
      this.weather=arcadeWeather(.85+.15*this.cutsceneElapsed/BOSS_INTRO_SECONDS,this.actIndex);this.environment.effects=this.weather;
      if(this.cutsceneElapsed>=BOSS_INTRO_SECONDS)this.campaignPhase='bounty';return;
    }
    if(!['approach','combat'].includes(this.campaignPhase))return;
    this.sailingProgress=Math.max(this.sailingProgress,routeProgress(this.route,this.routeIndex,this.ships[0]));
    const weatherProgress=this.campaignPhase==='combat'?.85+.15*Math.min(1,(this.time-this.combatStarted)/30):.85*Math.max(this.sailingProgress,Math.min(1,this.time/210));
    this.weather=arcadeWeather(Math.max(this.weather.progress,weatherProgress),this.actIndex);this.environment.effects=this.weather;
    super.step(dt);
    while(this.campaignPhase==='approach'&&this.ships[0].x>=this.waypoint.x){
      if(this.routeIndex<this.route.length-1){this.routeIndex++;this.waypoint=this.route[this.routeIndex];this.emit('beacon-reached',{checkpoint:this.routeIndex-1});}
      else{this.sailingProgress=1;this.campaignPhase='cinematic';this.ships[0].throttle=0;this.projectiles=[];this.tethers=[];this.cutsceneElapsed=0;this.emit('bounty-sighted',{actId:this.act.id});}
    }
    this.settle();
  }
  snapshot({immutableMetadata=false}={}){
    const metadata=(value,revision)=>immutableMetadata?snapshotMetadata(value,revision):structuredClone(value);
    return {...super.snapshot({immutableMetadata}),map:metadata(this.map),icebergs:terrainSnapshot(this.terrain),campaign:{phase:this.campaignPhase,index:this.actIndex,difficulty:this.difficulty,quote:this.quote,
      act:this.act,seed:this.map.seed,waypoint:this.waypoint,route:this.route,checkpoint:this.routeIndex,progress:this.sailingProgress,weather:this.weather,
      cutscene:{elapsed:this.cutsceneElapsed,duration:BOSS_INTRO_SECONDS},defeatCutscene:this.defeatCutscene?{...this.defeatCutscene}:null,shipDesign:SHIP_DESIGNS[this.actIndex],profile:metadata(this.profile,this.profile.revision),saves:metadata(this.saves),receipt:this.receipt}};
  }
}
