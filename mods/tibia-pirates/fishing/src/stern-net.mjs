import {localToWorld,worldToLocal,shipObjects,clamp} from '../../naval/src/naval-core.mjs';
import {shipClass} from '../../naval/src/ship-classes.mjs';
import {deckElevation} from '../../naval/src/deck-geometry.mjs';
import {canReachObject} from '../../naval/src/interaction.mjs';
import {createLoad,integrateLoad,addForceAtPoint} from '../../naval/src/rigid-body.mjs';
import {harpoonTerrainHit} from '../../naval/src/harpoon-tether.mjs';
import {captureGate,NETS} from './capture-rules.mjs';
import {makeCable,stepCable} from './cables.mjs';
import {catchValue} from './catalog.mjs';
import {catchRailDistance} from './capture-geometry.mjs';
import {krakenBodyExposed} from './kraken-encounter.mjs';

export const STERN_NET=Object.freeze({width:12,depth:12,deployed:12,min:2,max:18,haul:.5,recovery:8,mass:60});
const active=n=>n?.phase==='deployed';
const ships=w=>w.allShips??w.ships;
const endpoints=n=>[-1,1].map(side=>({...localToWorld(n,{x:0,y:side*6}),z:n.z??0}));
const available=c=>(!c.forcePrototype||c.breach?.phase!=='leaping')&&c.hp>0&&!c.summon&&c.escapeAt===undefined&&!['cargo','secured','lost','dead'].includes(c.state)&&krakenBodyExposed(c);
const capacity=s=>s.classId==='galleon'?3:2;
const occupied=(w,s)=>new Set(w.cables.filter(t=>t.shipId===s.id&&t.tow).map(t=>t.targetId)).size;

/** A swept capsule approximation, using the actual articulated path for serpents. */
export function netContact(net,c,previous=c,previousNet=net){
 const radius=Math.max(.2,(c.bodyWidth??c.width??1)/2),half=(c.bodyLength??c.length??1)/2;
 // Conservative relative swept bounds reject distant animals before allocating body samples.
 const extent=6+radius+half*(c.serpentine?2:1),ox=(previous.x??c.x)-previousNet.x,oy=(previous.y??c.y)-previousNet.y;
 const nx=c.x-net.x,ny=c.y-net.y,dxSweep=nx-ox,dySweep=ny-oy,denom=dxSweep*dxSweep+dySweep*dySweep;
 const closest=denom?clamp(-(ox*dxSweep+oy*dySweep)/denom,0,1):0;
 if(Math.hypot(ox+dxSweep*closest,oy+dySweep*closest)>extent)return null;
 const points=c.serpentine&&c.bodyPath?.length?c.bodyPath:[-half,0,half].map(x=>({...localToWorld(c,{x,y:0}),z:c.z??0}));
 const local=points.map(p=>({...worldToLocal(net,p),z:p.z??c.z??0}));
 const dx=(previous.x??c.x)-c.x,dy=(previous.y??c.y)-c.y,dz=(previous.z??c.z)-c.z;
 let best=null;
 for(let i=0;i<local.length;i++){
  const q=local[i],old={...worldToLocal(previousNet,{x:points[i].x+dx,y:points[i].y+dy}),z:q.z+dz};
  const candidates=[[old,q],...(i?[[local[i-1],q]]:[])];
  for(const [a,b]of candidates){
   const t=Math.abs(a.x-b.x)>1e-8?clamp(a.x/(a.x-b.x),0,1):0;
   const x=a.x+(b.x-a.x)*t,y=a.y+(b.y-a.y)*t,z=a.z+(b.z-a.z)*t;
   if(Math.abs(x)>radius||Math.abs(y)>6+radius||z-radius>(net.z??0)||z+radius<(net.z??0)-12)continue;
   const side=Math.abs(old.x)>1e-6?Math.sign(old.x):Math.sign(q.x)||1;
   const hit={side,y:clamp(y,-6,6),penetration:Math.max(0,radius-side*q.x),point:localToWorld(net,{x:0,y:clamp(y,-6,6)})};
   if(!best||hit.penetration>best.penetration)best=hit;
  }
 }
 return best;
}

export {netGeometry,netStationGeometry} from './stern-net-visuals.mjs';

export class SternNets{
 constructor(world){this.world=world;this.previous=new Map();this.stationMetadata=new WeakMap();}
 snapshot(ships,{immutableMetadata=false}={}){for(const s of ships){
  s.sternNet=structuredClone(s.sternNet);
  const source=s.netStations;
  if(immutableMetadata){let cached=this.stationMetadata.get(source);if(!cached){cached=structuredClone(source);this.stationMetadata.set(source,cached);}s.netStations=cached;}
  else s.netStations=structuredClone(source);
  if(s.forcePrototype){s.rigStock={...s.rigStock};s.rigCapacity={...s.rigCapacity};s.extraction=structuredClone(s.extraction);s.forceLoadout=structuredClone(s.forceLoadout);}
 }return ships;}

 initialize(ship){
  const cls=shipClass(ship),stern=cls.length/2,beam=Math.max(.6,cls.beam/2-.65);
  ship.netStations=['port','starboard'].map((side,i)=>{const x=-stern+1,y=(i?1:-1)*beam,z=deckElevation({x,y},ship);return {id:'net-'+side,kind:'stern-net',label:(i?'Starboard':'Port')+' net rope',x,y,z,stand:{x:x+.45,y},radius:.3,solid:.25,interactionRadius:.8};});
  const p=localToWorld(ship,{x:-stern-12,y:0});
  ship.sternNet={id:'stern-net-'+ship.id,shipId:ship.id,phase:'stowed',stern,distance:12,recovery:0,targetId:null,targetAnchor:null,quality:'basic',x:p.x,y:p.y,z:0,heading:ship.heading,vx:0,vy:0,turnRate:0,mass:STERN_NET.mass,inertia:STERN_NET.mass*12,centerOfMass:{x:0,y:0},ropes:[]};
  this.resetRopes(ship);
 }
 resetRopes(ship){const n=ship.sternNet;const material=n.material??'rope';n.ropes=ship.netStations.filter(o=>o.kind==='stern-net').map((o,i)=>{const mount={x:-n.stern,y:o.y,z:o.z+.4},end=endpoints(n)[i];return {...makeCable(n.id+'-'+i,ship,n,mount,end,material,'net-'+(i?'starboard':'port')),broken:false};});}
 freeze(){const w=this.world;for(const s of ships(w)){if(!s.sternNet)this.initialize(s);const n=s.sternNet;n.material=w.loadout?.port==='reinforced-rope'||w.loadout?.starboard==='reinforced-rope'||s.reinforcedNetRope?'reinforced-rope':'rope';const a=w.crew.find(a=>a.team===s.team&&a.playerId);n.quality=a?.netQuality??'basic';this.resetRopes(s);}}
 operators(s){const w=this.world;return w.crew.filter(a=>a.team===s.team&&a.stationId?.startsWith('net-')&&!a.disconnected&&w.time-a.inputTime<.65&&canReachObject(a,shipObjects(s).find(o=>o.id===a.stationId),s)&&!a.flight&&!a.restrained&&!a.terrainSupport);}
 deploy(s){const n=s.sternNet,p=localToWorld(s,{x:-n.stern-12,y:0});Object.assign(n,p,{heading:s.heading,vx:s.vx,vy:s.vy,turnRate:s.turnRate,z:0,distance:12,phase:'deployed',targetId:null,recovery:0});this.resetRopes(s);if(!this.clear(s,n)){n.phase='stowed';return false;}return true;}
 clear(s,n,old=n){
  const ends=endpoints(n),before=endpoints(old);
  if(ends.some(p=>p.x<1||p.y<1||p.x>this.world.map.width-1||p.y>this.world.map.height-1))return false;
  for(let i=0;i<2;i++)if(harpoonTerrainHit(this.world.map,{...localToWorld(s,n.ropes[i].mount),z:0},ends[i])||harpoonTerrainHit(this.world.map,before[i],ends[i]))return false;
  for(const depth of [0,-6,-12])if(harpoonTerrainHit(this.world.map,{...ends[0],z:depth},{...ends[1],z:depth}))return false;
  for(const p of [...ends,n])if(harpoonTerrainHit(this.world.map,{...p,z:0},{...p,z:-12}))return false;
  return true;
 }
 control(dt){const w=this.world;for(const s of ships(w)){
  const n=s.sternNet;if(!n)continue;
  if(w.phase!=='live'||s.phase!=='sailing'){this.close(s);continue;}
  const ops=this.operators(s),reload=ops.filter(a=>a.input.reload),edge=reload.some(a=>!a.netReloadHeld);
  for(const a of w.crew.filter(a=>a.team===s.team))a.netReloadHeld=ops.includes(a)&&a.input.reload===true;
  if(n.phase==='broken'){n.recovery=reload.length?n.recovery+dt:0;if(n.recovery>=8){n.recovery=0;n.phase='stowed';this.resetRopes(s);}continue;}
  if(edge&&!n.targetId){if(n.phase==='stowed')this.deploy(s);else n.phase='stowed';}
  if(!active(n))continue;
  for(const a of ops)if(a.input.cut){const i=a.stationId==='net-port'?0:1;n.ropes[i].broken=true;this.break(s);break;}
  if(!active(n))continue;
  const load=Math.max(...n.ropes.map(r=>r.tension/r.breakingForce)),haul=ops.filter(a=>a.input.reel).length;
  if(ops.some(a=>a.input.payOut))n.distance=Math.min(18,n.distance+dt*2);
  else{const force=haul*500*((s.forceLoadout??w.loadout)?.winch==='strong-winch'?2:1),resistance=n.ropes.reduce((sum,r)=>sum+r.tension,0);n.distance=Math.max(2,n.distance-dt*.5*haul*Math.max(0,1-(w.forcePrototype?resistance/(force||1):load/((s.forceLoadout??w.loadout)?.winch==='strong-winch'?2:1))));}
  for(const [i,r]of n.ropes.entries()){const span=(i?6:-6)-r.mount.y;r.length=Math.hypot(n.distance,span,w.forcePrototype?(r.mount.z??0)+(s.heave??0)-(n.z??0):0);}
 }}
 break(s){const w=this.world,n=s.sternNet;n.phase='broken';n.recovery=0;
  const c=w.creatures.find(c=>c.id===n.targetId);if(c){w.cables=w.cables.filter(t=>t.targetId!==c.id);w.escapeCapture(c);c.claimedBy=null;}
  n.targetId=null;n.targetAnchor=null;w.emit('stern-net-broken',{shipId:s.id});
 }
 close(s){const n=s.sternNet;if(!n)return;if(n.targetId)this.break(s);n.phase='stowed';n.targetId=null;n.recovery=0;}
 forces(dt,loads){const w=this.world;for(const c of w.creatures)this.previous.set(c.id,{x:c.x,y:c.y,z:c.z});for(const s of ships(w)){
  const n=s.sternNet;if(!active(n)||s.phase!=='sailing')continue;
  loads.set(n.id,createLoad());this.previous.set(n.id,{...n});
  const flow=w.environment.sample(n).current,load=loads.get(n.id);
  load.x+=(flow.x-n.vx)*n.mass*.7;load.y+=(flow.y-n.vy)*n.mass*.7;load.torque-=n.turnRate*n.inertia*2;
  for(const r of n.ropes){if(!stepCable(r,s,n,{},dt,loads)){r.broken=true;this.break(s);break;}}
  if(!active(n))continue;
  const c=w.creatures.find(c=>c.id===n.targetId);
  if(c&&available(c)&&loads.has(c.id)){
   const p=localToWorld(n,n.targetAnchor),dx=p.x-c.x,dy=p.y-c.y;
   const force={x:dx*180+(n.vx-c.vx)*90,y:dy*180+(n.vy-c.vy)*90};
   addForceAtPoint(loads.get(c.id),c,force);addForceAtPoint(load,n,{x:-force.x,y:-force.y},p);
  }
 }}
 integrate(dt,loads){const w=this.world;for(const s of ships(w)){
  const n=s.sternNet;if(!active(n)||!loads.has(n.id))continue;
  const old=this.previous.get(n.id)??n;integrateLoad(n,loads.get(n.id),dt);n.x+=n.vx*dt;n.y+=n.vy*dt;n.heading+=n.turnRate*dt;
  if(!this.clear(s,n,old)){Object.assign(n,{x:old.x,y:old.y,heading:old.heading,vx:0,vy:0,turnRate:0});this.break(s);continue;}
  for(const c of w.creatures){
   if(!available(c)||c.id===n.targetId||c.claimedBy&&c.claimedBy!==s.team||!loads.has(c.id))continue;
   const hit=netContact(n,c,this.previous.get(c.id)??c,old);if(!hit)continue;
   const nx=Math.cos(n.heading)*hit.side,ny=Math.sin(n.heading)*hit.side,rel=(c.vx-n.vx)*nx+(c.vy-n.vy)*ny;
   // A net gives under impact; a substep-sized stopping impulse would snap even at walking speed.
   const inv=1/c.mass+1/n.mass,contactForce=Math.max(0,-rel/inv/.2+Math.min(2,hit.penetration)*180),impulse=contactForce*dt;
   c.vx+=nx*impulse/c.mass;c.vy+=ny*impulse/c.mass;n.vx-=nx*impulse/n.mass;n.vy-=ny*impulse/n.mass;
   for(const r of n.ropes){r.tension=Math.max(r.tension,contactForce/2);if(r.tension>r.breakingForce*(w.forcePrototype?1.5:1)){r.broken=true;this.break(s);break;}}
   if(!active(n))break;
   c.x+=nx*hit.penetration;c.y+=ny*hit.penetration;
   if(!n.targetId&&c.length>5&&!captureGate(c)&&occupied(w,s)<capacity(s)&&w.cables.some(t=>t.shipId===s.id&&t.targetId===c.id&&!t.tow)){
    n.targetId=c.id;n.targetAnchor={x:0,y:clamp(hit.y,-1,1)};c.claimedBy=s.team;c.state='trapped';w.emit('stern-net-trapped',{shipId:s.id,creatureId:c.id});
   }
  }
 }}
 land(){const w=this.world;for(const s of ships(w)){
  const n=s.sternNet;if(!active(n)||!n.targetId)continue;
  const c=w.creatures.find(c=>c.id===n.targetId);
  if(!c||!available(c)){n.targetId=null;n.targetAnchor=null;continue;}
  c.state='trapped';
  if(n.distance>2.01||(!w.forcePrototype&&captureGate(c))||occupied(w,s)>=capacity(s)||Math.hypot(s.vx-c.vx,s.vy-c.vy)>=1.5)continue;
  if(catchRailDistance(s,c,{x:-n.stern,y:0})>3)continue;
  w.prototype?.recover(c,s);w.cables=w.cables.filter(t=>t.targetId!==c.id);
  const slot=[0,1,2].find(i=>!w.cables.some(t=>t.shipId===s.id&&t.tow&&t.slot===i));
  for(let i=0;i<2;i++){const mount={x:-n.stern,y:(i?1:-1)*1.2};const t=makeCable('net-tow-'+ ++w.serial,s,c,mount,c,n.material??'rope',null);Object.assign(t,{tow:true,slot,netQuality:n.quality,netPower:NETS[n.quality].power,length:t.length+.5});w.cables.push(t);}
  c.state='secured';c.attackAt=null;c.securedAt=w.time;n.targetId=null;n.targetAnchor=null;
  w.emit('secured',{creatureId:c.id,speciesId:c.speciesId,name:c.name,hp:c.hp,value:catchValue(c),length:c.length});
 }}
}
