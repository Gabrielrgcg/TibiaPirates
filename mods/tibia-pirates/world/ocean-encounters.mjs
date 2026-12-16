import {actorFloor,pointFloor} from '../naval/src/actor-floors.mjs';
import {randomUUID} from 'node:crypto';
import {makeShip,localToWorld,angleDelta,createCaravelBlueprint,TUNING} from '../naval/src/naval-core.mjs';
import {starterBoat,boatLayout,boatStats} from '../naval/src/campaign-shipyard.mjs';
import {anchorShipView} from '../naval/src/ship-hardware.mjs';
import {initializeComponents,stationOperational} from '../naval/src/component-damage.mjs';
import {deckElevation} from '../naval/src/deck-geometry.mjs';
import {projectileLaunch,seaHeight} from '../naval/src/weapon-ballistics.mjs';
import {LAND_SURFACE_FLOOR} from '../naval/src/land-surfaces.mjs';
import {harpoonAnchor,harpoonMount,tetherEnd} from '../naval/src/harpoon-tether.mjs';
import {harpoonTension,HARPOON_FORCE_LIMIT} from '../naval/src/harpoon-load.mjs';
import {swimPathClear} from './water.mjs';
import {FEEDING,predatorMouth} from '../naval/src/crew-aftermath.mjs';
import {addForceAtPoint} from '../naval/src/rigid-body.mjs';
import {approachPoint,clearWater,waterRoute,distance,bearing,offset,landingSearch} from './ocean-navigation.mjs';

const shark='ocean-tiger-shark',pirate='ocean-raider';
const species=[
 {id:shark,name:'Tiger shark',hp:55,experience:20,corpse:3058,loot:[{type:2666,chance:45000,max:2}]},
 {id:pirate,name:'Coastal pirate',hp:65,experience:25,looktype:129,corpse:3058,loot:[{type:2148,chance:75000,max:8}]},
];
const rollSeconds=5,holdSeconds=3,escapeSeconds=3;
const biteHealthFraction=.18;
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const closest=(list,p,point,range)=>list.reduce((best,item)=>{
 const d=distance(point(item),p);
 return d<range&&(!best||d<distance(point(best),p))?item:best;
},null);

export class OceanEncounters{
 constructor(world){
  this.world=world;this.nextRoll=rollSeconds;this.sharks=new Set();this.raiders=new Map();
  for(const def of species)world.species.set(def.id,{...def,hostile:true,armor:2,defense:2,race:'blood',attacks:[]});
 }
 swimmer(a){return !a.dead&&a.water?.swimming&&a.water.floor===LAND_SURFACE_FLOOR&&!this.world.safe(a);}
 eligible(ship){
  const w=this.world;
  return ship?.phase==='sailing'&&!ship.raider&&(ship.reachedMainland||w.character(ship.owner)?.journey?.milestones?.mainland)
   &&!w.safePoint({x:ship.x,y:ship.y,z:.85})&&w.fleet.occupants(ship).some(a=>!a.dead);
 }
 monster(type,p,extra={}){
  const w=this.world,def=w.species.get(type),id=type+':'+randomUUID();
  const m={id,type,floor:LAND_SURFACE_FLOOR,...p,...extra,ocean:true,spawn:{id},hp:def.hp,maxHp:def.hp,lastActive:w.time,heading:0,moving:false,nextAttack:w.time+1};
  if(type===shark)Object.assign(m,{speciesId:'sea-tiger-shark',bodyLength:2.8,floor:LAND_SURFACE_FLOOR});
  w.monsters.set(id,m);return m;
 }
 roll(){
  const w=this.world,groups=[];
  for(const a of w.crew){
   if(!this.swimmer(a)||a.connected===false)continue;
   const p=w.point(a);
   if(groups.some(q=>distance(p,q)<55))continue;
   groups.push(p);
   if(w.monsters.size>=512||this.sharks.size>=8)continue;
   const scented=w.bloodClouds.some(cloud=>distance(p,cloud)<30);
   const local=[...this.sharks].filter(m=>m.hp>0&&distance(p,m)<60).length;
   const packLimit=scented?3:1,chance=scented ? .5 : rollSeconds/60;
   if(local>=packLimit||w.random()>=chance)continue;
   const entry=approachPoint(w,p,18,.4);
   if(entry){const m=this.monster(shark,{...entry,z:p.z-.2});this.sharks.add(m);}
  }
  const waters=[];
  for(const s of w.ships){
   if(!this.eligible(s)||waters.some(q=>distance(q,s)<100))continue;
   waters.push(s);
   if(w.monsters.size>509||this.raiders.size>=4||[...this.raiders.values()].some(r=>distance(s,r.ship)<110)||w.random()>=rollSeconds/750)continue;
   const entry=approachPoint(w,s,48,3);
   if(entry)this.launch(entry);
  }
 }
 launch(entry){
  const w=this.world,boat=starterBoat(5),mount=boat.items.find(p=>p.id==='starboard-0');
  Object.assign(mount,{id:'harpoon-port',kind:'harpoon',model:'harpoon-small',placement:{x:-1,y:-1.75,rotation:-90}});
  const id='raider:'+randomUUID(),ship=makeShip(id,false,{layout:boatLayout(boat)});
  Object.assign(ship,boatStats(boat),entry,{id,team:id,name:'Coastal raiders',raider:true,distance:0,throttle:0});
  initializeComponents(ship,createCaravelBlueprint(ship));
  w.ships.push(ship);w.anchorFleet.set(id,anchorShipView(ship));
  const crew=[{x:-2,y:0},ship.cannons[0],ship.harpoons[0]].map((station,index)=>{
   const local={x:station.x,y:station.y+(index ? .6 : 0)};
   local.z=deckElevation(local,ship);
   return this.monster(pirate,this.deck(ship,local),{vessel:id,local,aboard:true,role:['helm','cannon','harpoon'][index]});
  });
  const raid={ship,crew,mode:'sailing',nextLanding:w.time+12,nextCourse:0,course:entry.heading};
  this.raiders.set(id,raid);return ship;
 }
 deck(ship,local){return {...localToWorld(ship,local),z:deckElevation(local,ship)+seaHeight(this.world,ship)};}
 strike(m,a,damage){
  const w=this.world;
  if(w.time<m.nextAttack||actorFloor(a,w.point(a))!==pointFloor(m)||w.safe(a)||w.land.ray({...m,z:m.z+.5},{...w.point(a),z:w.point(a).z+.5}))return;
  m.nextAttack=w.time+2;w.hurt(a,damage,null,{physical:true,checkShield:true,source:w.species.get(m.type).name});
 }
 moveShark(m,heading,step){
  const w=this.world,next=offset(m,step,heading);
  next.z=m.z;
  m.heading=heading;m.moving=step>0&&clearWater(w,next,.4)
   &&(m.z>=w.environment.effects.seaLevel-.7||swimPathClear(w,m,next))
   &&!w.land.ray(m,{...next,z:m.z})&&!w.ships.some(s=>s.phase==='sailing'&&distance(next,s)<3);
  if(m.moving)Object.assign(m,next);
  return m.moving;
 }
 retreat(m,from){
  const w=this.world,victim=m.feeding&&w.crew.find(a=>a.id===m.feeding.actorId);
  if(victim?.water?.carrierId===m.id){
   delete victim.water.carrierId;
   victim.sharkGraceUntil=w.time+escapeSeconds;
   from=w.point(victim);
  }
  m.feeding=null;m.retreatUntil=w.time+escapeSeconds;
  m.heading=from?bearing(from,m):angleDelta(m.heading+Math.PI);
 }
 carry(m,a,dt){
  const w=this.world,f=m.feeding;
  if(!a||!this.swimmer(a)||a.water.carrierId!==m.id||f.age+dt>=holdSeconds-.000001){
   this.retreat(m);return;
  }
  // Check the jaw's path as well as the shark's centre before dragging a swimmer.
  const ahead=offset(predatorMouth(m),dt*1.6,m.heading);
  if((!a.water.diving||swimPathClear(w,a.water,{...ahead,z:a.water.z}))&&clearWater(w,ahead,.4)&&!w.land.ray(a.water,{...ahead,z:a.water.z})&&!w.ships.some(s=>s.phase==='sailing'&&distance(ahead,s)<3))
   this.moveShark(m,m.heading,dt*1.6);
  const jaw=predatorMouth(m);
  Object.assign(a.water,jaw,{surfaceZ:seaHeight(w,jaw),vx:0,vy:0});
  w.heroRuntime.sync(a,a.water);m.lastActive=w.time;f.age+=dt;
  if(f.age+.000001>=f.biteAt){
   f.biteAt+=1;w.aftermath.blood(jaw,w.serial);
   w.hurt(a,Math.max(18,Math.ceil(a.maxHp*biteHealthFraction)),null,{physical:true,checkShield:false,source:'Tiger shark'});
   if(a.dead)this.retreat(m);
  }
 }
 swim(m,dt,swimmers){
  const w=this.world;
  if(m.feeding){this.carry(m,w.crew.find(a=>a.id===m.feeding.actorId),dt);return;}
  const a=closest(swimmers,m,v=>w.point(v),48),p=a&&w.point(a);
  const surface=seaHeight(w,m)-.2;
  const targetZ=a?.water?.diving&&!(m.retreatUntil>w.time)?Math.min(surface,p.z):surface;
  const z=m.z+clamp(targetZ-m.z,-2.2*dt,2.2*dt);
  if(Math.min(z,m.z)>=surface-.5||swimPathClear(w,m,{...m,z}))m.z=z;
  if(m.retreatUntil>w.time){
   const heading=m.heading;
   for(const turn of [0,Math.PI/3,-Math.PI/3])if(this.moveShark(m,heading+turn,4*dt))break;
   return;
  }
  const scent=!p&&closest(w.bloodClouds,m,v=>v,180);
  if(!p&&!scent){
   if(!this.moveShark(m,m.heading,2.5*dt))m.heading=angleDelta(m.heading+Math.PI*.5);
   if(w.time-m.lastActive>20)w.removeMonster(m.id);return;
  }
  m.lastActive=w.time;
  if(a?.sharkGraceUntil>w.time&&distance(m,p)<5){this.moveShark(m,bearing(p,m),3*dt);return;}
  const goal=p||scent,d=distance(goal,m);
  this.moveShark(m,bearing(m,goal),Math.max(0,Math.min(d-1,4.6*dt)));
  if(!a?.water||a.dead||a.water.carrierId||a.sharkGraceUntil>w.time||m.nextAttack>w.time)return;
  const jaw=predatorMouth(m);
  if(distance(jaw,p)>FEEDING.biteReach||Math.abs(jaw.z-p.z)>.85||!clearWater(w,jaw,.4)
   ||w.ships.some(s=>s.phase==='sailing'&&distance(jaw,s)<3)||w.land.ray(m,p)
   ||(a.water.diving&&!swimPathClear(w,a.water,jaw)))return;
  m.feeding={actorId:a.id,phase:'carry',age:0,biteAt:0};
  a.water.carrierId=m.id;this.carry(m,a,0);
 }
 eligibleShot(ship,target){return ship?.raider&&ship.phase==='sailing'&&!this.world.safePoint({x:ship.x,y:ship.y,z:.85})&&this.eligible(target);}
 impact(p,target,point,hit){
  const w=this.world,source=this.raiders.get(p.team)?.ship;
  if(!this.eligibleShot(source,target))return;
  if(p.kind==='harpoon'){
   const mount=harpoonMount(source,p.weaponId);
   if(!mount||w.tethers.some(t=>t.team===source.id))return;
   w.tethers.push({id:'line:'+randomUUID(),team:source.id,weaponId:p.weaponId,targetId:target.id,targetKind:'ship',material:'rope',
    anchor:harpoonAnchor(target,point),length:distance(mount,point),breakForce:120,reeling:true});
  }else{
   w.effect('explosion',point.x,point.y,source.team,1);
   w.fleet.damageHull(target,45,hit,point,p);
  }
 }
 tethers(dt,loads){
  const w=this.world;
  w.tethers=w.tethers.filter(t=>{
   const ship=this.raiders.get(t.team)?.ship,target=w.ships.find(s=>s.id===t.targetId);
   if(!this.eligibleShot(ship,target)||!stationOperational(ship,t.weaponId,'harpoon'))return false;
   const mount=harpoonMount(ship,t.weaponId),end=tetherEnd(target,t),d=distance(mount,end);
   t.length=Math.max(2,t.length-dt*.8);const tension=harpoonTension(d,t.length);
   if(d>TUNING.harpoonRange||tension>t.breakForce)return false;
   t.tension=Math.min(HARPOON_FORCE_LIMIT,tension);t.breakingForce=t.breakForce;
   if(d>.01){const f={x:(end.x-mount.x)*t.tension/d,y:(end.y-mount.y)*t.tension/d};
    addForceAtPoint(loads.get(ship.id),ship,f,mount);addForceAtPoint(loads.get(target.id),target,{x:-f.x,y:-f.y},end);}
   return true;
  });
 }
 gun(ship,gunner,target,dt){
  const w=this.world,kind=gunner.role,weapon=kind==='cannon'?ship.cannons[0]:ship.harpoons[0];
  if(!stationOperational(ship,weapon.id,kind))return;
  weapon.cooldown=Math.max(0,weapon.cooldown-dt);weapon.loaded=weapon.cooldown===0;
  if(!target||!weapon.loaded||w.projectiles.length>=120||kind==='harpoon'&&w.tethers.some(t=>t.team===ship.id))return;
  const mount=this.deck(ship,weapon),angle=bearing(mount,target),d=distance(mount,target);
  if(d>(kind==='cannon'?42:32)||Math.abs(angleDelta(angle-ship.heading-weapon.rotation))>(kind==='cannon'?.6:1)
    ||w.land.ray({...mount,z:mount.z+.4},{...target,z:1}))return;
  const launch=projectileLaunch(w,ship,weapon,kind,{aimX:target.x,aimY:target.y,aimZ:.7});
  weapon.loaded=false;weapon.cooldown=kind==='cannon'?TUNING.cannonCooldown:TUNING.harpoonReload;
  w.projectiles.push({id:'raider-shot:'+randomUUID(),kind,weaponId:weapon.id,team:ship.id,raider:true,damage:kind==='cannon'?90:0,...launch});
  w.effect('muzzle',launch.x,launch.y,ship.id,.5);
 }
 steer(raid,direction,drive,controls){
  const s=raid.ship,delta=angleDelta(direction-s.heading);
  s.throttle=drive&&Math.abs(delta)<.85?1:0;
  controls.set(s.id,{turn:clamp(delta*2,-1,1),brake:!s.throttle});
 }
 movePirate(m,goal,dt,land){
  const w=this.world,d=distance(m,goal);
  if(d<.001){m.moving=false;return true;}
  m.heading=bearing(m,goal);const step=Math.min(2.2*dt,d);
  if(land){
   const dir={x:Math.cos(m.heading),y:Math.sin(m.heading)};
   const move=w.land.move(m,dir,dt,step/dt);
   if(!move.support||move.loading||w.safePoint(move.point)){m.moving=false;return false;}
   Object.assign(m,move.point);
  }else{
   const next={...offset(m,step,m.heading),z:m.z+(goal.z-m.z)*step/d};
   if(w.land.ray({...m,z:m.z+.65},{...next,z:next.z+.65})){m.moving=false;return false;}
   Object.assign(m,next);
  }
  m.moving=true;return distance(m,goal)<.001;
 }
 patrol(raid,m,dt){
  const w=this.world,{shore,inland}=raid.landing.lanes[m.role==='harpoon'?1:0],ship=raid.ship;
  if(m.aboard){if(w.time<m.disembarkAt)return;m.aboard=false;m.crossing='out';}
  if(m.crossing==='out'){if(this.movePirate(m,shore,dt,false))m.crossing=null;return;}
  const returning=raid.mode==='returning';
  if(m.crossing==='in'){
   if(this.movePirate(m,this.deck(ship,m.local),dt,false)){m.aboard=true;m.crossing=null;}
   return;
  }
  const visitor=closest(w.crew.filter(a=>!a.dead&&a.terrainSupport&&actorFloor(a,w.point(a))===pointFloor(m)&&!w.safe(a)&&distance(w.point(a),shore)<8&&Math.abs(w.point(a).z-m.z)<1),m,a=>w.point(a),7);
  if(visitor&&distance(w.point(visitor),m)<1.5){
   this.strike(m,visitor,10);
   if(!returning){m.moving=false;m.heading=bearing(m,w.point(visitor));return;}
  }
  const goal=returning?shore:visitor?w.point(visitor):m.outbound===false?shore:inland;
  if(returning&&m.path?.length){
   const start={x:m.x,y:m.y};
   if(this.movePirate(m,m.path[0],dt,true))m.path.shift();
   else if(distance(start,m)<.01)m.path=null;
   return;
  }
  const start={x:m.x,y:m.y};
  if(this.movePirate(m,goal,dt,true)){
   if(returning)m.crossing='in';else m.outbound=goal===shore;
  }else if(returning&&distance(start,m)<.01&&w.time>(m.retryAt??0)){
   // A changed obstacle may block the original shore path. Use the terrain route queue.
   m.retryAt=w.time+1;
   if(m.route?.done){m.path=m.route.path;m.route=null;}
   if(!m.route&&!m.path?.length)m.route=w.land.requestRoute(m.id,m,shore,{limit:512});
  }

 }
 sail(raid,dt,controls){
  const w=this.world,s=raid.ship,living=raid.crew.filter(m=>w.monsters.has(m.id));
  if(s.phase!=='sailing')return;
  if(raid.mode==='raising'){
   s.throttle=0;controls.set(s.id,{brake:true});
   if(!w.anchors.get(raid.anchor)){raid.mode='sailing';raid.nextCourse=0;}
   return;
  }
  const crewAshore=raid.mode==='patrol'||raid.mode==='returning';
  if(crewAshore){
   s.throttle=0;controls.set(s.id,{brake:true});
   if(w.time>=raid.leaveAt)raid.mode='returning';
   for(const m of living)if(m!==raid.guard&&!(raid.mode==='returning'&&m.aboard))this.patrol(raid,m,dt);
   if(raid.mode==='returning'&&living.every(m=>m.aboard)){
    const anchor=w.anchors.get(raid.anchor);
    if(anchor?.phase==='broken')w.anchors.replace(raid.anchor);
    else if(anchor)w.anchors.activate(raid.anchor);
    raid.mode=w.anchors.get(raid.anchor)?'raising':'sailing';raid.nextLanding=w.time+60;raid.landing=null;raid.nextCourse=0;
   }
   return;
  }
  let target=closest(w.ships.filter(v=>this.eligibleShot(s,v)),s,v=>v,72);
  if(target&&w.time>=(raid.breakUntil??0)){
   raid.engagedAt??=w.time;
   if(w.time-raid.engagedAt>65){raid.breakUntil=w.time+75;raid.nextLanding=w.time;raid.engagedAt=null;}
  }else raid.engagedAt=null;
  if(w.time<(raid.breakUntil??0))target=null;
  for(const m of living)if(m.role!=='helm')this.gun(s,m,target,dt);
  if(!living.length){s.throttle=0;return;}
  if(target){
   raid.search=null;raid.landing=null;raid.mode='sailing';
   const d=distance(s,target),direction=bearing(s,target);
   if(d>28&&w.time>=raid.nextCourse){
    raid.nextCourse=w.time+1;
    raid.course=[0,.6,-.6,1.2,-1.2,Math.PI].map(offsetAngle=>direction+offsetAngle)
     .find(angle=>waterRoute(w,s,offset(s,7,angle),3));
   }
   this.steer(raid,d>28?(raid.course??s.heading):direction+Math.PI/2,d>28&&raid.course!=null,controls);
   return;
  }
  if(!raid.landing&&w.time>=raid.nextLanding){
   raid.search??=landingSearch(w,s);
   s.throttle=0;controls.set(s.id,{brake:true});
   // A fruitless shoreline search can cover 368 samples. Share that cost across ticks.
   for(let probe=0;probe<4;probe++){
    const next=raid.search.next();if(!next.done)continue;
    raid.search=null;raid.nextLanding=w.time+12;raid.landing=next.value;
    if(raid.landing){raid.mode='approaching';raid.approachUntil=w.time+65;}
    break;
   }
   if(raid.search)return;
  }
  if(raid.landing){
   const {berth}=raid.landing;
   if(w.time>raid.approachUntil){raid.landing=null;raid.mode='sailing';return;}
   const d=distance(s,berth);this.steer(raid,bearing(s,berth),d>.75,controls);
   if(d<=1&&Math.hypot(s.vx,s.vy)<.5){
    raid.anchor={shipId:s.id,partId:s.fittings.anchors[0].id};
    if(!stationOperational(s,raid.anchor.partId,'anchor')||!w.anchors.activate(raid.anchor)){raid.landing=null;raid.mode='sailing';return;}
    raid.guard=living[0];raid.mode='patrol';raid.leaveAt=w.time+45;
    for(const [i,m] of living.entries())m.disembarkAt=w.time+i*1.1;
   }
   return;
  }
  if(w.time>=raid.nextCourse||raid.course==null){raid.nextCourse=w.time+4;raid.course=s.heading;
   for(let i=0;i<8;i++){const dir=s.heading+i*Math.PI/4;if(waterRoute(w,s,offset(s,9,dir),3)){raid.course=dir;break;}}
  }
  this.steer(raid,raid.course,true,controls);
 }
 syncCrew(){
  for(const {ship,crew} of this.raiders.values())for(const m of crew)if(m.aboard){
   Object.assign(m,this.deck(ship,m.local),{heading:ship.heading,moving:false});
  }
 }
 sink(ship){
  if(ship.phase!=='sailing')return;
  ship.phase='sinking';ship.sinking=0;ship.hp=ship.throttle=0;
  const raid=this.raiders.get(ship.id);
  for(const m of raid.crew)if(m.aboard||m.crossing)this.world.removeMonster(m.id);
  this.world.tethers=this.world.tethers.filter(t=>t.team!==ship.id);
 }
 cleanup(raid){
  const w=this.world,{ship}=raid;
  for(const m of raid.crew)w.removeMonster(m.id);
  w.projectiles=w.projectiles.filter(p=>p.team!==ship.id);
  w.ships=w.ships.filter(s=>s!==ship);w.anchorFleet.delete(ship.id);
  w.anchors.states=w.anchors.states.filter(a=>a.shipId!==ship.id);
  w.tethers=w.tethers.filter(t=>t.team!==ship.id);this.raiders.delete(ship.id);
 }
 update(dt,controls){
  const w=this.world;
  if(w.time>=this.nextRoll){this.nextRoll=w.time+rollSeconds;this.roll();}
  const swimmers=this.sharks.size?w.crew.filter(a=>this.swimmer(a)):[];
  for(const m of this.sharks){if(!w.monsters.has(m.id)){this.sharks.delete(m);continue;}this.swim(m,dt,swimmers);}
  for(const raid of this.raiders.values()){
   const s=raid.ship,near=w.crew.some(a=>distance(w.point(a),s)<115);
   if(!near){raid.emptySince??=w.time;if(w.time-raid.emptySince>25){this.cleanup(raid);continue;}}
   else raid.emptySince=null;
   if(s.phase==='inactive'&&raid.crew.every(m=>!w.monsters.has(m.id))){this.cleanup(raid);continue;}
   if(s.phase!=='sailing'){
    for(const m of raid.crew)if(w.monsters.has(m.id))this.patrol({...raid,mode:'patrol'},m,dt);
   }else this.sail(raid,dt,controls);
  }
 }
}
