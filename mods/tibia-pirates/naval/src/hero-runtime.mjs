import {heroKit,equippedCard,equippedUtility,initializeHero} from './hero-loadout.mjs';
import {JUMP,advanceFlight,slideFlight} from './airborne.mjs';
import {normalizeStroke} from './slash-gesture.mjs';
import {deckContains,deckElevation} from './deck-geometry.mjs';
import {constructionDeck,stairContains,stairHeight} from './ship-construction.mjs';
import {walkingSpeed,locomotionFacing} from './crew-movement.mjs';
import {sweepSphere} from './ballistics.mjs';
import {shipProjectileHit} from './projectile-contact.mjs';
import {deckProjectileHit} from './projectile-contact.mjs';
import {shipTraversalHit} from './ship-traversal.mjs';
import {crewBody} from './ghost-crew.mjs';
import {harpoonTerrainHit} from './harpoon-tether.mjs';
import {seaHeight,waterHeight} from './weapon-ballistics.mjs';
import {speciesById} from './marine-species.mjs';
import {marineBodyHit} from './marine-life.mjs';
import {beginRagdoll} from './crew-aftermath.mjs';
import {stepHandheld} from './handheld-combat.mjs';
import {hasBuff,heroSpeed} from './hero-buffs.mjs';
import {followHeadPath} from '../../fishing/src/leviathan.mjs';
import {NET,advanceNet,heroProjectileAim} from './net-trajectory.mjs';
import {LAND_BODY} from './land-world.mjs';
import {startKnockdown,recoverKnockdown} from './knockdown.mjs';

const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const local=(s,p)=>{const x=p.x-s.x,y=p.y-s.y,c=Math.cos(s.heading),n=Math.sin(s.heading);return {x:x*c+y*n,y:-x*n+y*c};};
const global=(s,p)=>({x:s.x+p.x*Math.cos(s.heading)-p.y*Math.sin(s.heading),y:s.y+p.x*Math.sin(s.heading)+p.y*Math.cos(s.heading)});
const alive=c=>c.hp>0&&!c.summon&&c.escapeAt===undefined&&!['cargo','secured','lost','dead'].includes(c.state);

/** Every actor keeps local coordinates relative to its home ship for legacy consumers.
 * supportLocal is the independent attachment to a boarded ship; flight is world space. */
export class HeroRuntime{
 constructor(world){this.world=world;this.projectiles=[];this.barrages=[];this.summons=[];this.gales=[];}
 ships(){return this.world.allShips??this.world.ships;}
 home(a){return this.world.actorHome?.(a)??this.ships().find(s=>s.team===a.team);}
 support(a){return this.ships().find(s=>s.id===a.supportShipId)??this.home(a);}
 point(a){const s=this.home(a),p=a.flight??a.water??(a.terrainSupport?a.worldPosition:a.supportLocal?global(this.support(a),a.supportLocal):global(s,a.local));return {...p,z:a.flight?.z??a.water?.z??(a.terrainSupport?a.worldPosition.z:seaHeight(this.world,this.support(a))+deckElevation(a.supportLocal??a.local,this.support(a))+(a.lift??0))};}
 enterWater(a,point,level,cause){
  const w=this.world;
  w.overboard(a,this.home(a),cause);
  if(!a.water)return;
  a.water.z=a.water.surfaceZ=level;
  const plane=w.land?.waterPlane?.({...point,z:level});
  if(plane&&Math.abs(plane[4]-level)<.02)a.water.floor=plane[5];
 }
 sync(a,p){const home=this.home(a);a.local=a.supportLocal&&a.supportShipId===home.id?{...a.supportLocal}:{...local(home,p),...(a.local.z===undefined?{}:{z:a.local.z})};a.worldPosition={x:p.x,y:p.y,z:p.z};a.z=p.z-seaHeight(this.world,home);}
 receive(a,input){
  if(!a||a.bot)return;initializeHero(a);a.heroEvents??=[];
  if(input.gestureCancel){a.heroEvents=[];a.gesture=null;a.held_jump=input.jump===true;a.held_jumpTap=input.jumpTap===true;a.held_gestureStart=false;a.held_stroke=false;return;}
  if(input.jumpTap&&!a.held_jumpTap&&!a.held_jump&&!input.jump)a.heroEvents.push({key:'jump',value:true,at:this.world.time,input});
  a.held_jumpTap=input.jumpTap===true;
  for(const key of ['jump','innate','card','utility','gestureStart','gestureCancel']){
   if(input[key]!==a['held_'+key]){if(input[key])a.heroEvents.push({key,value:true,at:this.world.time,input:{...input}});a['held_'+key]=input[key];}
  }
  if(input.stroke&&!a.held_stroke){a.heroEvents.push({key:'stroke',input:{...input}});a.held_stroke=true;}else if(!input.stroke)a.held_stroke=false;
  if(a.heroEvents.length>12)a.heroEvents=a.heroEvents.slice(-12);
 }
 canAct(a){const w=this.world;return w.phase==='live'&&!a.dead&&!a.knockdown&&!a.restrained&&!a.water&&!a.krakenGrab&&!a.krakenMotion&&(a.terrainSupport||a.flight||this.home(a)?.phase==='sailing'&&!this.home(a)?.refit);}
 aim(a,input){const aim=heroProjectileAim(this.point(a),{x:input.aimX,y:input.aimY,z:input.aimZ},a.facing);a.actionFacing={x:aim.direction.x,y:aim.direction.y,until:this.world.time+.25};return aim;}
 release(a){this.world.releaseActor(a);}
 damageCreature(c,amount,team){if(!alive(c)||c.claimedBy&&c.claimedBy!==team)return;const w=this.world;c.hp=Math.max(0,c.hp-amount);w.aftermath.blood(c,c.swimSeed);if(!c.hp)c.state='dead';}
 enemy(a,team){return a.team!==team&&!a.returned&&!a.dead&&(!this.world.allShips||this.world.campaign);}
 trace(start,end,team,{crew=true,creatures=true}={}){
  const w=this.world;let first=null;const add=(t,data)=>{if(t!==null&&t>=0&&t<=1&&(!first||t<first.t))first={t,...data};};
  for(const s of this.ships()){const h=shipProjectileHit(w,s,start,end);if(h)add(h.entry,{ship:s,hit:h});}
  const terrain=harpoonTerrainHit(w.map,start,end);if(terrain)add(terrain.entry,{terrain:true});
  if(crew)for(const a of w.crew)if(this.enemy(a,team)){const p=this.point(a);p.z+=.5;add(sweepSphere(start,end,p,.5),{actor:a});}
  if(creatures)for(const c of w.creatures??[])if(alive(c)&&(!c.claimedBy||c.claimedBy===team))add(marineBodyHit(start,end,c),{creature:c});
  return first;
 }
 impact(hit,team,damage,structure=damage,point=null){
  const w=this.world;if(hit.actor)w.damageActor(hit.actor,damage,team);else if(hit.creature)this.damageCreature(hit.creature,damage,team);
  else if(hit.ship?.team!==team&&hit.ship&&!w.allShips){if(hit.hit.component&&w.damageComponent)w.damageComponent(hit.ship,hit.hit.component.id,structure,team,point??hit.ship,{x:1,y:0});else w.damage?.(hit.ship,structure,team,point??hit.ship);}
 }
 stepActor(a,home,dt){
  const w=this.world,stats=initializeHero(a),fresh=w.time-a.inputTime<.65,input=fresh?a.input:{};
  if(w.land&&w.land.routeTime!==w.time){w.land.routeTime=w.time;w.land.advanceRoutes(12);}
  stats.buffs=stats.buffs.filter(b=>b.until>w.time);
  if(!fresh&&a.terrainSupport){w.land?.cancelRoute(a.id);a.landRouteJob=null;a.landRouting=false;a.landDestination=null;a.landPath=[];a.pendingInteraction=null;}
  if(a.restrained){if(w.time<a.restrained.until){a.heroEvents=[];a.gesture=null;if(a.flight)this.fly(a,{},dt);else if(a.terrainSupport)this.walkLand(a,{},dt);else{const support=this.support(a);if(a.supportLocal)a.local={...a.supportLocal};w.stepKnockback(a,support,dt);if(a.supportLocal&&!a.water){a.supportLocal={...a.local};this.sync(a,{...global(support,a.local),z:seaHeight(w,support)+deckElevation(a.local,support)+(a.lift??0)});}}return true;}a.restrained=null;a.netImmuneUntil=w.time+3;a.ragdoll=null;}
  if(!fresh||a.dead||a.knockdown||a.krakenMotion||a.krakenGrab){a.gesture=null;a.heroEvents=[];}
  if(a.dead)return false;
  if(a.water?.swimming&&w.swimActor){a.heroEvents=[];w.swimActor(a,input,dt);return true;}
  if(a.water&&a.sharkForm){this.swim(a,input,dt);return true;}
  for(const e of a.heroEvents??[]){
   if(e.key==='gestureCancel'){a.gesture=null;continue;}
   if(!this.canAct(a))continue;
   if(e.key==='innate'||e.key==='gestureStart'){a.hammerEnabled=false;a.hammer=null;a.itemSlot=1;}
   if(e.key==='jump'){
    if(a.flight){if(stats.extraJump&&hasBuff(a,'second-wind',w.time)){stats.extraJump=false;a.flight.vz=Math.sqrt(2*JUMP.gravity*JUMP.height);}}else if(!a.lookout)this.launch(a,JUMP.height);
   }else if(e.key==='gestureStart'&&heroKit(a.heroId).skill==='slash'&&w.time>=stats.innateAt){this.release(a);a.gesture={...this.aim(a,e.input),at:w.time};}
   else if(e.key==='stroke'&&a.gesture&&w.time-a.gesture.at<=1.1&&w.time>=stats.innateAt){const g=a.gesture;a.gesture=null;stats.innateAt=w.time+heroKit(a.heroId).cooldown;this.slash(a,g,normalizeStroke(e.input.stroke));}
   else if(e.key==='innate')this.innate(a,e.input);
   else if(e.key==='card')this.card(a,e.input);
   else if(e.key==='utility')this.utility(a,e.input);
  }a.heroEvents=[];
  if(a.gesture&&w.time-a.gesture.at>1.1)a.gesture=null;
  if(a.supportLocal&&!a.flight){const s=this.support(a);if(s.phase!=='sailing'){w.overboard(a,home,'ship-sunk');return true;}this.sync(a,{...global(s,a.supportLocal),z:seaHeight(w,s)+deckElevation(a.supportLocal,s)});}
  if(a.flight){w.stepHammer(a,home,{},dt);this.fly(a,a.knockdown||w.phase!=='live'?{}:input,dt);if(!a.flight&&a.knockdown&&Math.hypot(a.knockback.x,a.knockback.y)<2){a.knockdown=a.ragdoll=null;}if(this.canAct(a))stepHandheld(w,a,home,input);return true;}
  if(a.terrainSupport){this.walkLand(a,input,dt);w.stepHammer(a,home,{...input,hammer:equippedUtility(a)==='hammer'&&(a.hammerEnabled||input.hammer||Boolean(a.pendingHammer))},dt);if(this.canAct(a))stepHandheld(w,a,home,input);return true;}
  return false;
 }
 continueLand(a,p,path,revision){if(!path?.continuation||revision!==this.world.land.navigationRevision||!path.nextStart||Math.hypot(p.x-path.nextStart.x,p.y-path.nextStart.y)>.6||Math.abs(p.z-path.nextStart.z)>.3)return false;a.landPath=path.continuation;a.landRouteJob=null;a.landRouting=false;a.landDoorRevision=revision;return true;}
 landPoint(a,p=this.point(a)){return a.terrainSupport&&!a.flight&&!a.water&&a.groundSurface?.floor!=null?{...p,floor:a.groundSurface.floor}:p;}
 routeLand(a,p){a.landPath=[];a.landRouteJob=this.world.land.requestRoute(a.id,this.landPoint(a,p),a.landDestination);a.landDoorRevision=this.world.land.navigationRevision;a.landRouting=true;}
 walkLand(a,input,dt){
  const w=this.world,p=this.point(a),before={...p},sourceFloor=a.groundSurface?.floor;
  const disabled=w.phase!=='live'||a.dead||a.knockdown||a.restrained||a.krakenMotion||a.krakenGrab;
  const active=disabled?{}:input;
  let direction={x:active.moveX??0,y:active.moveY??0};
  const speed=walkingSpeed(active.run,a.heroId)*heroSpeed(a,w.time)*(hasBuff(a,'slow',w.time)?.6:1);
  if(Math.hypot(direction.x,direction.y)>.01||active.fire||active.jump||active.cancelWalk){a.landDestination=null;a.landPath=[];a.landRouteJob=null;a.landRouting=false;w.land?.cancelRoute(a.id);}
  if(w.land&&a.landDestination&&!disabled){
   if(a.landDoorRevision!==w.land.navigationRevision)this.routeLand(a,p);
   if(a.landRouteJob?.done){a.landPath=a.landRouteJob.path;a.landRouteJob=null;a.landRouting=false;if(!a.landPath.length&&!a.landPath.waitingDoor&&!a.landPath.waitingPassage){a.landDestination=null;a.landNotice='No walkable route to that floor.';a.landNoticeAt=w.time;}}
   while(a.landPath?.length&&Math.hypot(a.landPath[0].x-p.x,a.landPath[0].y-p.y)<.001&&Math.abs(a.landPath[0].z-p.z)<.025)a.landPath.shift();
   if(a.landDestination&&!a.landRouteJob&&!a.landPath?.length&&!a.landPath?.waitingDoor&&!a.landPath?.waitingPassage&&Math.hypot(a.landDestination.x-p.x,a.landDestination.y-p.y)>.15)this.routeLand(a,p);
   const goal=a.landPath?.[0];if(goal){const distance=Math.max(Math.hypot(goal.x-p.x,goal.y-p.y),speed*dt,.001);direction={x:(goal.x-p.x)/distance,y:(goal.y-p.y)/distance};}else if(a.landRouteJob){a.landRouting=true;}else if(a.landPath?.waitingDoor||a.landPath?.waitingPassage){a.landNotice=a.landPath.waitingPassage?'Use the passage with E to continue.':'Open the door with E to continue.';a.landNoticeAt=w.time;}else a.landDestination=null;
  }
  let support=true,result;
  if(w.land){
   startKnockdown(w,a);
   const impulse=a.knockback??{x:0,y:0},c=Math.cos(this.home(a).heading),s=Math.sin(this.home(a).heading),n=Math.hypot(impulse.x,impulse.y);
   if(n>.02&&w.phase==='live'){
    const decay=Math.exp(-6*dt),travel=(1-decay)/6,shift=w.land.move(p,{x:(impulse.x*c-impulse.y*s)/n,y:(impulse.x*s+impulse.y*c)/n},1,n*travel);
    Object.assign(p,shift.point);impulse.x*=decay;impulse.y*=decay;if(shift.blockedIds.length){impulse.x*=.4;impulse.y*=.4;}
   }
   a.lift=0;recoverKnockdown(w,a);
   result=w.land.move({...p,...(a.groundSurface?.floor===undefined?{}:{floor:a.groundSurface.floor})},direction,dt,speed,{climbFrom:a.terrainSupport});Object.assign(p,result.point);support=result.support;if(support)a.terrainSupport=support.id;a.landLoading=result.loading;a.blockedIds=result.blockedIds;a.groundSurface=support?{id:support.id,floor:support.floor}:null;
  }
  else{const n=Math.max(1,Math.hypot(direction.x,direction.y));p.x+=direction.x/n*speed*dt;p.y+=direction.y/n*speed*dt;const top=harpoonTerrainHit(w.map,{...p,z:p.z+.25},{...p,z:p.z-.8});support=top;if(top)p.z+=.25-1.05*top.entry;}
  const travel=Math.hypot(p.x-before.x,p.y-before.y,String(support?.id).startsWith('ladder:')?p.z-before.z:0);
  a.moveVelocity=dt?{x:(p.x-before.x)/dt,y:(p.y-before.y)/dt}:{x:0,y:0};a.walking=true;a.stationId=null;a.moving=!disabled&&travel>.0002;a.running=a.moving&&Boolean(active.run);a.moveSpeed=dt?travel/dt:0;
  if(!disabled)a.facing=locomotionFacing(a,p,direction,active,w.time);
  this.sync(a,p);
  if(w.checkWaterFooting){
   if(!a.landLoading&&w.checkWaterFooting(a,p,support,sourceFloor))return;
  }else if(support?.shore||w.coast?.profile.shoreline?.profile?.seaLevel){const level=waterHeight(w,p);if(p.z<level-.02){this.enterWater(a,p,level,'shore');if(a.water)a.terrainSupport=null;return;}}
  if(!support&&!a.landLoading){
   for(const ship of this.ships())if(ship.phase==='sailing'&&(w.canTraverseShip?.(a,ship)??true)){const q=local(ship,p),z=seaHeight(w,ship)+deckElevation(q,ship);if(Math.abs(z-p.z)<=LAND_BODY.step&&deckContains(q,ship)){this.landOnShip(a,ship,{...q,z:deckElevation(q,ship)});return;}}
   const n=Math.max(1,Math.hypot(direction.x,direction.y));a.terrainSupport=null;a.flight={...p,vx:direction.x/n*speed,vy:direction.y/n*speed,vz:0,baseVx:0,baseVy:0};
  }
  if(w.land&&!disabled&&a.pendingInteraction){const previous=a.landPath,revision=a.landDoorRevision,target=w.land.interaction(p,a.pendingInteraction.targetId),occupants=w.crew.filter(c=>c!==a&&!c.dead).map(c=>this.point(c)),use=target&&(target.kind==='door'?w.land.useDoor(target.id,p,[p,...occupants],w.time):w.land.usePassage(target.id,p,occupants));a.landNotice=use?.message??(w.land.boundary(p)?'This passage is blocked.':'No reachable door or passage here.');a.landNoticeAt=w.time;a.pendingInteraction=null;if(use?.point){this.sync(a,use.point);a.terrainSupport=use.support.id;a.groundSurface={id:use.support.id,floor:use.support.floor};a.moveVelocity={x:0,y:0};a.moving=a.running=false;a.supportLocal=a.supportShipId=null;if(a.landDestination&&!this.continueLand(a,use.point,previous,revision))this.routeLand(a,use.point);}}
  a.nearbyDoor=w.land?.interaction(this.point(a))?.id??null;a.nearbyBoundary=Boolean(w.land?.boundary(p));
 }
 launch(a,height){const p=this.point(a),s=this.support(a),dx=p.x-s.x,dy=p.y-s.y,baseVx=a.terrainSupport?0:s.vx-(s.turnRate??0)*dy,baseVy=a.terrainSupport?0:s.vy+(s.turnRate??0)*dx,moveVx=a.terrainSupport?a.moveVelocity?.x??0:0,moveVy=a.terrainSupport?a.moveVelocity?.y??0:0;
  this.release(a);a.terrainSupport=null;a.supportLocal=null;a.supportShipId=null;a.flight={...p,vx:baseVx+moveVx,vy:baseVy+moveVy,vz:Math.sqrt(2*JUMP.gravity*height),baseVx,baseVy};a.jump={at:this.world.time,height,active:true,worldHeight:true,id:++this.world.serial};this.world.emit('hero-jump',{actorId:a.id,team:a.team,...p,height});
 }
 landOnShip(a,ship,feet){
  a.groundSurface=a.landDestination=a.nearbyDoor=null;a.landPath=[];a.landLoading=false;
  a.flight=a.terrainSupport=null;a.jump={...a.jump,active:false};a.lift=0;
  if(ship.id===this.home(a).id){
   a.local={...feet};a.supportShipId=a.supportLocal=a.worldPosition=null;delete a.z;
  }else{
   a.supportShipId=ship.id;a.supportLocal={...feet};this.sync(a,{...global(ship,feet),z:seaHeight(this.world,ship)+deckElevation(feet,ship)});
  }
 }
 fly(a,input,dt){
  const w=this.world,from=a.flight,speed=walkingSpeed(input.run,a.heroId)*heroSpeed(a,w.time),n=Math.max(1,Math.hypot(input.moveX??0,input.moveY??0));
  const next=advanceFlight(from,{x:(input.moveX??0)/n*speed,y:(input.moveY??0)/n*speed},dt),body=crewBody(a);
  if(!a.knockdown&&!a.restrained)a.facing=locomotionFacing(a,from,{x:input.moveX??0,y:input.moveY??0},input,w.time);
  const ships=this.ships().filter(s=>s.phase==='sailing').map(ship=>({ship,level:seaHeight(w,ship),mayBoard:w.canTraverseShip?.(a,ship)??true,stairs:constructionDeck(ship)?.stairs??[],decks:[...new Set(ship.layout?.structures?.filter(d=>d.kind==='deck').map(d=>d.z)??[deckElevation(a.local,ship)])].sort((x,y)=>y-x)}));
  const end=slideFlight(from,next,(start,target,velocity)=>{
   let first=null;const at=t=>({x:start.x+(target.x-start.x)*t,y:start.y+(target.y-start.y)*t,z:start.z+(target.z-start.z)*t});
   const accept=hit=>{if(hit&&hit.t>=0&&hit.t<=1&&(!first||hit.t<first.t-1e-7))first=hit;};
   for(const {ship,level,mayBoard,stairs,decks}of ships){
    if(mayBoard&&velocity.vz<=0){
     for(const stair of stairs){
      const before=start.z-level-stairHeight(local(ship,start),stair),after=target.z-level-stairHeight(local(ship,target),stair);
      if(before<-.02||after>0)continue;
      let lo=0,hi=1;for(let i=0;i<20;i++){const t=(lo+hi)/2,p=at(t);if(p.z-level>stairHeight(local(ship,p),stair))lo=t;else hi=t;}
      const t=(lo+hi)/2,q=local(ship,at(t));if(stairContains(q,stair,.08))accept({t,kind:'ship-floor',stop:true,ship,feet:{...q,z:stairHeight(q,stair),rampId:stair.id}});
     }
     for(const z of decks)if(start.z>=level+z-.02&&target.z<=level+z&&start.z>target.z){const t=Math.max(0,(start.z-level-z)/(start.z-target.z)),q=local(ship,at(t));if(deckContains({...q,z},ship))accept({t,kind:'ship-floor',stop:true,ship,feet:{...q,z}});}
    }
    accept(shipTraversalHit(w,ship,start,target,body));
    const ceiling=deckProjectileHit(ship,{...start,z:start.z+body.height},{...target,z:target.z+body.height},level);
    if(ceiling?.entry>1e-6)accept({t:ceiling.entry,normal:{x:0,y:0,z:-1}});
   }
   const land=w.land?.sweep({...start,floor:a.groundSurface?.floor},target);if(land)accept({...land,stop:land.kind==='loading'||land.kind==='floor'&&velocity.vz<0});
   const terrain=w.land?null:harpoonTerrainHit(w.map,start,target);if(terrain)accept({t:terrain.entry,kind:velocity.vz<0?'terrain-floor':'ceiling',stop:velocity.vz<0,normal:{x:0,y:0,z:-1},terrain});
   const contact=w.waterContact?.(start,a.groundSurface?.floor);
   const water=w.waterContact?(contact?.surfaceZ??-Infinity):waterHeight(w,start);
   if((start.z>=water-1e-6||contact&&velocity.vz<0)&&target.z<=water)accept({t:start.z<=water?0:(start.z-water)/(start.z-target.z),kind:'water',stop:true,water:contact});
   return first;
  },LAND_BODY.skin);
  const hit=end.contact;delete end.contact;
  if(hit?.kind==='ship-floor'){this.landOnShip(a,hit.ship,hit.feet);return;}
  if(hit?.kind==='water'&&hit.water){w.enterWater(a,end,hit.water);return;}
  if(hit?.kind==='water'){this.sync(a,end);a.flight=null;this.enterWater(a,end,end.z);if(a.water){a.water.vx=end.vx;a.water.vy=end.vy;}return;}
  if(hit?.kind==='floor'||hit?.kind==='terrain-floor'){
   const support=hit.kind==='floor'?w.land.support(end):null;a.flight=null;a.terrainSupport=hit.id??hit.terrain.terrain.id;a.groundSurface=support?{id:support.id,floor:support.floor}:null;a.landLoading=false;a.jump={...a.jump,active:false};a.landDestination=null;this.sync(a,end);a.landedAt=w.time;w.emit('hero-land',{actorId:a.id,team:a.team,...this.point(a)});return;
  }
  end.x=clamp(end.x,10,w.map.width-10);end.y=clamp(end.y,10,w.map.height-10);a.flight=end;this.sync(a,end);
 }
 swim(a,input,dt){const w=this.world,p=a.water,n=Math.max(1,Math.hypot(input.moveX??0,input.moveY??0));p.x+=(input.moveX??0)/n*4*dt;p.y+=(input.moveY??0)/n*4*dt;p.z=waterHeight(w,p);if(!Number.isFinite(p.z)){p.z=a.water.surfaceZ??0;}
  p.x=clamp(p.x,10,w.map.width-10);p.y=clamp(p.y,10,w.map.height-10);
  if(input.interact)for(const s of this.ships())if(s.phase==='sailing'){
   const q=local(s,p);for(let angle=0;angle<Math.PI*2;angle+=Math.PI/8){const goal={x:q.x+Math.cos(angle)*1.2,y:q.y+Math.sin(angle)*1.2,z:.85};if(deckContains(goal,s)&&Math.hypot(q.x-goal.x,q.y-goal.y)<=1.3){a.water=null;a.sharkForm=false;a.supportShipId=s.id;a.supportLocal=goal;a.abilities.cardAt=w.time+120;this.sync(a,{...global(s,goal),z:seaHeight(w,s)+.85});return;}}
  }
 }
 innate(a,input){const w=this.world,kit=heroKit(a.heroId),stats=initializeHero(a);if(w.time<stats.innateAt||kit.skill==='slash')return false;
  const aim=this.aim(a,input);this.release(a);stats.innateAt=w.time+kit.cooldown;
  if(kit.skill==='bullet-rain'){const distance=Math.min(60,Math.hypot((input.aimX??aim.start.x)-aim.start.x,(input.aimY??aim.start.y)-aim.start.y)),n=Math.hypot(aim.direction.x,aim.direction.y)||1;const target={x:aim.start.x+aim.direction.x/n*distance,y:aim.start.y+aim.direction.y/n*distance,z:input.aimZ??0};
   this.barrages.push({id:'rain-'+ ++w.serial,team:a.team,actorId:a.id,seed:w.map.seed^w.serial,at:w.time+.6,point:target,fired:0,crew:{},creatures:{},ships:{},knocked:[]});
   w.emit('bullet-rain-warning',{...target,team:a.team,radius:8});
  }else if(kit.skill==='rush'){
   if(a.terrainSupport&&w.land){const p=this.point(a),result=w.land.move(p,{x:aim.direction.x,y:aim.direction.y},1,6),end={...result.point,z:result.point.z+.7},hit=this.trace(aim.start,end,a.team);this.impact(hit??{},a.team,35,45,end);this.sync(a,result.point);if(!result.support){a.terrainSupport=null;a.flight={...result.point,vx:0,vy:0,vz:0,baseVx:0,baseVy:0};}return true;}
   const end={...aim.start,x:aim.start.x+aim.direction.x*6,y:aim.start.y+aim.direction.y*6},hit=this.trace(aim.start,end,a.team);this.impact(hit??{},a.team,35,45,end);const t=hit?Math.max(0,hit.t-.1):1,p={x:aim.start.x+(end.x-aim.start.x)*t,y:aim.start.y+(end.y-aim.start.y)*t,z:aim.start.z-.7};if(a.flight){a.flight.x=p.x;a.flight.y=p.y;}else{const s=this.support(a),q=local(s,p);if(deckContains(q,s)){a.supportLocal={...q,z:deckElevation(q,s)};}else{this.launch(a,JUMP.height);a.flight.x=p.x;a.flight.y=p.y;}}this.sync(a,p);
  }else this.area(a,aim.start,8,30,60,12,aim.direction);
  return true;
 }
 slash(a,g,stroke){const w=this.world,d=g.direction,n=Math.hypot(d.x,d.y)||1,right={x:-d.y/n,y:d.x/n,z:0},up={x:-d.z*d.x/n,y:-d.z*d.y/n,z:n};const start=this.point(a);start.z+=.7;
  this.projectiles.push({id:'slash-'+ ++w.serial,kind:'slash',team:a.team,actorId:a.id,...start,direction:d,right,up,stroke,distance:0});
 }
 area(a,p,radius,damage,structural,impulse,direction=null){const w=this.world;
  for(const target of w.crew)if(this.enemy(target,a.team)){const q=this.point(target),dx=q.x-p.x,dy=q.y-p.y,n=Math.hypot(dx,dy)||1;if(Math.hypot(dx,dy,q.z-p.z)>radius||direction&&(dx*direction.x+dy*direction.y)/n<.5)continue;w.damageActor(target,damage,a.team);w.knockbackActor(target,{x:dx/n*impulse,y:dy/n*impulse},.4);}
  for(const c of w.creatures??[])if(alive(c)&&Math.hypot(c.x-p.x,c.y-p.y,c.z-p.z)<=radius)this.damageCreature(c,damage,a.team);
  if(!w.allShips)for(const s of this.ships())if(s.team!==a.team&&Math.hypot(s.x-p.x,s.y-p.y)<radius+3)w.damage?.(s,structural,a.team,p);
  w.effect('splash',p.x,p.y,a.team,.5);w.effects.at(-1).z=p.z;
 }
 utility(a,input){const w=this.world;if(w.forcePrototype&&a.stationId)return false;const item=equippedUtility(a);if(item==='hammer'){if(!a.flight&&!a.water){this.release(a);a.hammerEnabled=true;a.itemSlot=3;}return true;}
  if(item!=='net'||a.abilities.netCharges<=0||this.projectiles.length>=80)return false;
  const {start,direction}=this.aim(a,input);this.release(a);a.gesture=null;a.abilities.netCharges--;this.projectiles.push({id:'net-'+ ++w.serial,kind:'net',team:a.team,actorId:a.id,...start,direction,age:0,distance:0});return true;
 }
 card(a,input){const w=this.world,c=equippedCard(a),s=initializeHero(a);if(!c||c.passive||w.time<s.cardAt)return false;
  const aim=this.aim(a,input);let success=true;
  const allies=w.crew.filter(t=>!t.dead&&t.team===a.team&&Math.hypot(this.point(t).x-aim.start.x,this.point(t).y-aim.start.y)<=12);
  const buff=(actor,type,seconds)=>{initializeHero(actor).buffs.push({type,until:w.time+seconds});};
  if(c.effect==='summon')success=this.summon(a,c.speciesId);
  else if(['wave-companion','ink','song','tide'].includes(c.effect))for(const t of allies){buff(t,c.effect,c.duration);if(c.effect==='song'||c.effect==='tide')t.abilities.shield={hp:c.effect==='song'?25:40,until:w.time+c.duration};}
  else if(c.effect==='gale'){this.gales.push({team:a.team,point:aim.start,direction:aim.direction,until:w.time+3});this.area(a,aim.start,14,0,0,12,aim.direction);}
  else if(c.effect==='impact')this.area(a,aim.start,8,30,50,12);
  else if(c.effect==='jet'){if(!a.flight)this.launch(a,JUMP.height);a.flight.vx+=aim.direction.x*10;a.flight.vy+=aim.direction.y*10;}
  else if(c.effect==='tusk')this.projectiles.push({id:'tusk-'+ ++w.serial,kind:'tusk',team:a.team,actorId:a.id,...aim.start,direction:aim.direction,distance:0});
  else {buff(a,c.effect,c.duration);if(c.effect==='second-wind')s.extraJump=true;}
  if(success){this.release(a);s.cardAt=w.time+c.cooldown;}return success;
 }
 summon(a,speciesId){const w=this.world;if(w.natureCall)return w.natureCall.cast(a,speciesId);
  const target=(w.creatures??[]).filter(c=>alive(c)&&(!c.claimedBy||c.claimedBy===a.team)&&speciesById(c.speciesId)?.attack).sort((c,d)=>Math.hypot(c.x-this.point(a).x,c.y-this.point(a).y)-Math.hypot(d.x-this.point(a).x,d.y-this.point(a).y))[0];
  if(!target||this.summons.some(c=>c.summon.ownerId===a.id))return false;
  const c=w.spawnCreature(speciesById(speciesId));c.x=target.x+12;c.y=target.y;c.z=-15;c.state='summoned';c.summon={ownerId:a.id,team:a.team,form:speciesId,phase:'rising',activeAt:w.time+2,expiresAt:w.time+17};c.nextAttack=w.time+2;this.summons.push(c);return true;
 }
 rainImpact(b,hit,point){
  if(!b)return;const w=this.world;
  if(hit.actor&&!this.enemy(hit.actor,b.team))return;
  if(hit.actor){const a=hit.actor,amount=Math.max(0,Math.min(12,40-(b.crew[a.id]??0)));w.damageActor(a,amount,b.team);b.crew[a.id]=(b.crew[a.id]??0)+amount;if(!b.knocked.includes(a.id)){const q=this.point(a),n=Math.hypot(q.x-b.point.x,q.y-b.point.y)||1;w.knockbackActor(a,{x:(q.x-b.point.x)/n*12,y:(q.y-b.point.y)/n*12},.4);b.knocked.push(a.id);}}
  else if(hit.creature){const c=hit.creature,damage=Math.max(0,Math.min(20,80-(b.creatures[c.id]??0)));this.damageCreature(c,damage,b.team);b.creatures[c.id]=(b.creatures[c.id]??0)+damage;}
  else if(hit.ship?.team!==b.team&&hit.ship){const s=hit.ship,damage=Math.max(0,Math.min(20,100-(b.ships[s.id]??0)));this.impact(hit,b.team,0,damage,point);b.ships[s.id]=(b.ships[s.id]??0)+damage;}
 }
 step(dt){const w=this.world;if(w.phase!=='live'){this.projectiles=[];this.barrages=[];this.gales=[];return;}
  w.stepCaptureEscapes?.(dt);
  this.projectiles=this.projectiles.filter(p=>{
   const speed=['slash','rain-drop'].includes(p.kind)?60:p.kind==='net'?NET.speed:30,from={x:p.x,y:p.y,z:p.z},end=p.kind==='net'?advanceNet(p,dt):{x:p.x+p.direction.x*speed*dt,y:p.y+p.direction.y*speed*dt,z:p.z+p.direction.z*speed*dt};
   let hit=null;
   for(const offset of p.kind==='slash'?p.stroke:[{x:0,y:0}]){const shift=p.kind==='slash'?{x:p.right.x*offset.x+p.up.x*offset.y,y:p.right.y*offset.x+p.up.y*offset.y,z:p.right.z*offset.x+p.up.z*offset.y}:{x:0,y:0,z:0};const h=this.trace({x:from.x+shift.x,y:from.y+shift.y,z:from.z+shift.z},{x:end.x+shift.x,y:end.y+shift.y,z:end.z+shift.z},p.team);if(h&&(!hit||h.t<hit.t))hit=h;}
   Object.assign(p,end);p.distance+=speed*dt;
   if(hit){const actor=w.crew.find(a=>a.id===p.actorId);
    if(p.kind==='rain-drop')this.rainImpact(this.barrages.find(b=>b.id===p.rain),hit,end);
    else if(p.kind==='net'){if(hit.actor&&w.time>=(hit.actor.netImmuneUntil??0)&&!hit.actor.restrained){w.releaseActor(hit.actor);hit.actor.restrained={until:w.time+3*(equippedCard(hit.actor)?.effect==='breath'?.8:1)};beginRagdoll(w,hit.actor);}else if(hit.creature&&actor)w.captureWithNet?.(actor,hit.creature);}
    else{this.impact(hit,p.team,p.kind==='slash'?45:25,p.kind==='slash'?60:30,end);if(p.kind==='tusk'&&hit.actor)initializeHero(hit.actor).buffs.push({type:'slow',until:w.time+3});}
    w.effect('splash',end.x,end.y,p.team,.4);w.effects.at(-1).z=end.z;return false;
   }return p.distance<(p.kind==='slash'?150:p.kind==='rain-drop'?100:p.kind==='net'?NET.range:40)&&end.z>waterHeight(w,end)-2;
  });
  for(const b of this.barrages)while(b.fired<12&&w.time>=b.at+b.fired/12){const i=b.fired++,angle=i*2.3999632297+(b.seed%628)/100,r=8*Math.sqrt((i+.5)/12);if(this.projectiles.length>=160)continue;this.projectiles.push({id:'rain-bullet-'+ ++w.serial,kind:'rain-drop',rain:b.id,team:b.team,actorId:b.actorId,x:b.point.x+Math.cos(angle)*r,y:b.point.y+Math.sin(angle)*r,z:Math.max(b.point.z+18,20),direction:{x:0,y:0,z:-1},distance:0});}
  this.barrages=this.barrages.filter(b=>b.fired<12||this.projectiles.some(p=>p.rain===b.id));
  this.gales=this.gales.filter(g=>g.until>w.time);for(const g of this.gales)for(const s of this.ships())if((!w.allShips||s.team===g.team)&&Math.hypot(s.x-g.point.x,s.y-g.point.y)<25){const sails=s.sails.reduce((n,x)=>n+x.deployment*x.maxArea,0);s.vx+=g.direction.x*sails*.05*dt;s.vy+=g.direction.y*sails*.05*dt;}
  this.summons=this.summons.filter(c=>{const owner=w.crew.find(a=>a.id===c.summon.ownerId);if(!owner||owner.dead||c.hp<=0||w.time>=c.summon.expiresAt){c.summon.phase='diving';c.z-=8*dt;if(w.time>c.summon.expiresAt+2||c.hp<=0){w.creatures=w.creatures.filter(x=>x!==c);w.krakens.delete(c.id);return false;}return true;}
   c.z=Math.min(-.5,c.z+8*dt);if(w.time<c.summon.activeAt)return true;c.summon.phase='active';const target=(w.creatures??[]).filter(x=>alive(x)&&(!x.claimedBy||x.claimedBy===owner.team)&&speciesById(x.speciesId)?.attack).sort((a,b)=>Math.hypot(a.x-c.x,a.y-c.y)-Math.hypot(b.x-c.x,b.y-c.y))[0];if(!target)return true;const d=Math.hypot(target.x-c.x,target.y-c.y)||1;c.x+=(target.x-c.x)/d*3*dt;c.y+=(target.y-c.y)/d*3*dt;c.heading=Math.atan2(target.y-c.y,target.x-c.x);if(c.serpentine)followHeadPath(c,w.leviathans.get(c.id).trail);if(w.time>=c.nextAttack&&d<20){this.damageCreature(target,speciesById(c.speciesId).attack.damage,owner.team);c.nextAttack=w.time+4;}return true;});
 }
 snapshot(){return {projectiles:structuredClone(this.projectiles),barrages:this.barrages.map(b=>({id:b.id,team:b.team,point:{...b.point},at:b.at})),gales:structuredClone(this.gales)};}
}
