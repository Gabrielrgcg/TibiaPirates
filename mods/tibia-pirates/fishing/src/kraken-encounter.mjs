import {hullGeometry} from '../../naval/src/ship-collision.mjs';
import {transformPolygon} from '../../naval/src/convex-geometry.mjs';
import {sweepCapsule3D} from '../../naval/src/ballistics.mjs';
import {tentacleSkeleton,tentacleRadius,TENTACLE_CLIPS,TENTACLE_VARIANTS,TENTACLE_LENGTH} from './tentacle-animation.mjs';
import {KRAKEN_ENCOUNTER as K} from './kraken-config.mjs';
import {LINKED_KRAKEN,createLinkedArms,advanceLinked,advanceTentacleGrabs,idleTentacleTip,releaseLinkedArm,linkedProjectileHit,applyLinkedHolds} from './linked-kraken.mjs';
export {K as KRAKEN_ENCOUNTER};
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const terminal=c=>!c||c.hp<=0||['secured','cargo','lost','dead'].includes(c.state);
export {krakenBodyExposed} from '../../naval/src/marine-species.mjs';
const strikeSkeleton=tentacleSkeleton('spiral','attack',TENTACLE_CLIPS.attack.impact);
export function strikePath(arm,heading=arm.attack?.heading??arm.heading){
  const scale=K.reach/TENTACLE_LENGTH,cos=Math.cos(heading),sin=Math.sin(heading);
  return strikeSkeleton.map((p,i)=>({x:arm.x+(p.x*cos-p.y*sin)*scale,y:arm.y+(p.x*sin+p.y*cos)*scale,
    radius:Math.max(.12,tentacleRadius(i/(strikeSkeleton.length-1))*scale)}));
}
function pointDistanceSquared(p,a,b){
  const dx=b.x-a.x,dy=b.y-a.y,t=clamp(((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1),0,1);
  return (p.x-a.x-t*dx)**2+(p.y-a.y-t*dy)**2;
}
function cross(a,b,p){return (b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x);}
function contains(points,p){return points.every((a,i)=>cross(a,points[(i+1)%points.length],p)>=-1e-8);}
function capsulePolygon(a,b,radius,polygon){
  if(contains(polygon,a)||contains(polygon,b))return true;
  for(let i=0;i<polygon.length;i++){
    const p=polygon[i],q=polygon[(i+1)%polygon.length];
    const x=cross(a,b,p),y=cross(a,b,q),u=cross(p,q,a),v=cross(p,q,b);
    if(x*y<0&&u*v<0)return true;
    if(Math.min(pointDistanceSquared(a,p,q),pointDistanceSquared(b,p,q),pointDistanceSquared(p,a,b),pointDistanceSquared(q,a,b))<=radius*radius)return true;
  }
  return false;
}
export function strikeHitsShip(arm,ship,heading=arm.attack?.heading??arm.heading){
  if(distance(arm,ship)>K.reach+hullGeometry(ship).radius+1)return false;
  const path=transformPolygon(strikePath(arm,heading).map(p=>({x:p.x-ship.x,y:p.y-ship.y})),{x:0,y:0,heading:-ship.heading});
  const radii=strikePath(arm,heading);
  return hullGeometry(ship).polygons.some(polygon=>path.some((p,i)=>i&&capsulePolygon(path[i-1],p,Math.max(radii[i-1].radius,radii[i].radius),polygon)));
}
function validRoot(root,ships,map,arms){
  if(root.x<2||root.x>map.width-2||root.y<2||root.y>map.height-2||arms.some(a=>distance(a,root)<3))return false;
  return ships.every(ship=>{
    const hull=hullGeometry(ship);if(distance(root,ship)>hull.radius+1.4)return true;
    const p=transformPolygon([{x:root.x-ship.x,y:root.y-ship.y}],{x:0,y:0,heading:-ship.heading})[0];
    return !hull.polygons.some(polygon=>capsulePolygon(p,p,1.4,polygon));
  });
}
export function armAnimation(arm,time){
  const attack=arm.attack;
  if(attack&&time>=attack.impactAt-TENTACLE_CLIPS.attack.impact&&time<=attack.impactAt+(TENTACLE_CLIPS.attack.duration-TENTACLE_CLIPS.attack.impact)){
    return {clip:'attack',time:clamp(time-attack.impactAt+TENTACLE_CLIPS.attack.impact,0,TENTACLE_CLIPS.attack.duration),heading:attack.heading};
  }
  return {clip:'idle',time:Math.max(0,time-arm.bornAt),heading:attack?.heading??arm.heading};
}
export function animatedArmPose(arm,now){
 const animation=armAnimation(arm,now),duration=TENTACLE_CLIPS[animation.clip].duration;
 let time=Math.floor((animation.clip==='idle'?animation.time%duration:animation.time)*12)/12;
 if(animation.clip==='attack'&&animation.time>=TENTACLE_CLIPS.attack.impact)time=Math.max(time,TENTACLE_CLIPS.attack.impact);
 const rise=clamp((now-arm.bornAt)/K.rise,0,1),retract=arm.retractedAt==null?0:clamp((now-arm.retractedAt)/K.retract,0,1),offset=-(1-rise)*8-retract*8,scale=(arm.reach??K.reach)/TENTACLE_LENGTH;
 return {clip:animation.clip,time,heading:animation.heading,offset,opacity:1-retract,waterline:Math.round(-offset/scale/2)*2,scale};
}
const projectilePoses=new WeakMap();
export function animatedArmPoints(arm,time,surface=0){
 const pose=animatedArmPose(arm,time),key=[arm.variant,pose.clip,pose.time,pose.heading,pose.offset,pose.scale,arm.x,arm.y,surface].join(':');
 let stored=projectilePoses.get(arm);if(stored?.key!==key){
  const c=Math.cos(pose.heading),s=Math.sin(pose.heading);stored={key,points:tentacleSkeleton(arm.variant,pose.clip,pose.time).map(p=>({x:arm.x+(p.x*c-p.y*s)*pose.scale,y:arm.y+(p.x*s+p.y*c)*pose.scale,z:surface+pose.offset+p.z*pose.scale}))};projectilePoses.set(arm,stored);
 }return stored.points;
}
export class KrakenEncounters extends Map{
  constructor({linked=false}={}){super();this.linked=linked;this.time=0;}
  add(creature){
    if(creature.speciesId!=='sea-kraken'||this.has(creature.id))return;
    creature.encounterPhase='hidden';creature.krakenRevealed=false;
    this.set(creature.id,{id:'abyss-'+creature.id,creatureId:creature.id,phase:'hidden',phaseAt:0,anchor:{x:creature.x,y:creature.y},
      x:creature.x,y:creature.y,heading:creature.heading,length:creature.length,seed:creature.swimSeed??0,arms:[],waterStrength:0,triggerShipId:null});
    if(this.linked){const e=this.get(creature.id);Object.assign(creature,{krakenRevealed:true,encounterPhase:'revealed',riggedKraken:true,bodyLength:LINKED_KRAKEN.headLength,bodyWidth:LINKED_KRAKEN.headWidth});Object.assign(e,{rigged:true,phase:'revealed',z:creature.z,waterStrength:1});e.arms=createLinkedArms(e,this.time);}
  }
  exposedArms(){return [...this.values()].filter(e=>e.phase==='tentacles'||e.rigged&&e.phase==='revealed').flatMap(e=>e.arms.filter(a=>a.hp>0));}
  arm(id){return this.exposedArms().find(a=>a.id===id);}
  heldPlayer(id,time){for(const e of this.values())if(e.rigged&&e.phase==='revealed'||e.phase==='tentacles')for(const arm of e.arms)if(['carrying','whipping'].includes(arm.state)&&arm.holdUntil>time&&arm.target?.actorId===id)return arm;return null;}
  applyHolds(ships,loads,time){applyLinkedHolds(this.values(),ships,loads,time);}
  hit(id,time,damage=K.harpoonDamage){
    const arm=this.arm(id);if(!arm)return false;
    arm.hp=Math.max(0,arm.hp-damage);
    const e=this.get(arm.creatureId);
    if(e.rigged){if(!arm.hp)releaseLinkedArm(arm,time);return true;}
    if(!arm.hp){releaseLinkedArm(arm,time);arm.retractedAt=time;arm.attack=null;}
    if(e.arms.every(a=>!a.hp)){e.phase='emerging';e.phaseAt=time;for(const a of e.arms)a.attack=null;}
    return true;
  }
  projectileHit(start,end,surface=()=>0,canHit=()=>true){
    let found=null;
    for(const arm of this.exposedArms()){
      if(!canHit(arm))continue;
      if(arm.rigged||arm.target||this.time<(arm.returnUntil??0)){const t=linkedProjectileHit(this.get(arm.creatureId),arm,start,end,this.time);if(Number.isFinite(t)&&(!found||t<found.t))found={arm,t};continue;}
      const points=animatedArmPoints(arm,this.time,surface(arm)),scale=(arm.reach??K.reach)/TENTACLE_LENGTH;
      for(let i=1;i<points.length;i++){const t=sweepCapsule3D(start,end,points[i-1],points[i],tentacleRadius((i-1)/(points.length-1))*scale);if(t!==null&&(!found||t<found.t))found={arm,t};}
    }
    return found;
  }
  close(time){for(const e of this.values())this.end(e,time);}
  end(e,time){if(e.phase==='ended')return;e.phase='ended';e.phaseAt=time;for(const a of e.arms){a.attack=null;releaseLinkedArm(a,time,'encounter-ended');a.state='retracting';a.retractedAt=time;}}
  resume(c,time){const e=this.get(c.id);if(e?.phase==='ended'&&c.krakenRevealed&&!terminal(c)){e.phase='revealed';e.phaseAt=time;e.waterStrength=1;c.encounterPhase='revealed';if(e.rigged)e.arms=createLinkedArms(e,time);}}
  advance({time,dt,phase,ships,creatures,map,damage,emit,crew=[],carryPlayer,prepareThrow,refreshThrow,throwPlayer,canTarget=()=>true}){
    this.time=time;
    const byId=new Map(creatures.map(c=>[c.id,c]));
    const sailing=ships.filter(s=>s.phase==='sailing');
    for(const e of this.values()){
      const c=byId.get(e.creatureId);
      if(c){e.x=c.x;e.y=c.y;e.z=c.z;e.vz=c.vz;e.heading=c.heading;e.length=c.length;}
      if(phase!=='harbor'&&(phase!=='live'||terminal(c)))this.end(e,time);
      if(e.phase==='ended'){e.waterStrength=Math.max(0,e.waterStrength-dt/K.fade);continue;}
      if(phase!=='live')continue;
      if(e.rigged){advanceLinked(e,{time,dt,ships:ships.filter(ship=>canTarget(c,ship)),crew,emit,carryPlayer,prepareThrow,refreshThrow,throwPlayer});continue;}
      if(e.phase==='hidden'){
        const target=sailing.filter(s=>distance(s,c)<=K.triggerDistance).sort((a,b)=>distance(a,c)-distance(b,c)||a.id.localeCompare(b.id))[0];
        if(!target)continue;
        e.phase='darkening';e.phaseAt=time;e.anchor={x:target.x,y:target.y};e.triggerShipId=target.id;e.entryHeading=target.heading;
        emit('abyss-warning',{encounterId:e.id,x:e.anchor.x,y:e.anchor.y});
      }
      if(e.phase==='darkening'){
        e.waterStrength=clamp((time-e.phaseAt)/K.darkening,0,1);
        if(time-e.phaseAt>=K.darkening){
          e.phase='tentacles';e.phaseAt=time;
          for(const [i,v] of TENTACLE_VARIANTS.entries()){
            let root;
            for(const radius of [K.rootRadius,16,20]){
              for(let j=0;j<24;j++){
                const a=e.entryHeading+i*Math.PI*2/3+j*Math.PI/12;
                const p={x:e.anchor.x+Math.cos(a)*radius,y:e.anchor.y+Math.sin(a)*radius};
                if(validRoot(p,sailing,map,e.arms)){root=p;break;}
              }
              if(root)break;
            }
            if(!root)throw Error('No clear water for Kraken tentacle.');
            const arm={id:e.id+'-arm-'+i,creatureId:c.id,kind:'tentacle',name:'Rising tentacle '+(i+1),variant:v.id,...root,
              hp:K.armHp,maxHp:K.armHp,heading:Math.atan2(e.anchor.y-root.y,e.anchor.x-root.x),bornAt:time,
              nextWarningAt:time+K.rise+i*K.stagger,retractedAt:null,attack:null,attackSerial:0,index:i,reach:K.reach,z:-7*K.reach/TENTACLE_LENGTH,home:{...root},state:'roaming',target:null,holdUntil:0,grabSerial:0,grabTurn:false,nextGrabAt:Infinity};
            arm.tip=idleTentacleTip(e,arm,time);e.arms.push(arm);
          }
          emit('tentacles-rise',{encounterId:e.id});
        }
      }
      if(e.phase==='tentacles'){
        for(const arm of e.arms)if(arm.hp>0&&!arm.attack){const t=time-arm.bornAt,i=arm.index,p={x:arm.home.x+.7*(Math.sin(t*.55+i)-Math.sin(i)),y:arm.home.y+.7*(Math.cos(t*.47+i)-Math.cos(i))};if(validRoot(p,sailing,map,e.arms.filter(a=>a!==arm))){arm.x=p.x;arm.y=p.y;}}
        advanceTentacleGrabs(e,{time,dt,ships,crew,emit,carryPlayer,prepareThrow,refreshThrow,throwPlayer});
      }
      if(e.phase==='tentacles')for(const arm of e.arms){
        if(e.phase!=='tentacles')break;
        if(!arm.hp||arm.target||time<(arm.returnUntil??0))continue;
        if(arm.attack){
          const a=arm.attack;
          if(!a.applied&&time>=a.impactAt){
            a.applied=true;
            for(const ship of sailing){if(e.phase!=='tentacles')break;if(ship.phase==='sailing'&&strikeHitsShip(arm,ship,a.heading))damage(ship,K.damage);}
            emit('tentacle-impact',{encounterId:e.id,armId:arm.id,x:a.point.x,y:a.point.y});
          }
          if(e.phase!=='tentacles')break;
          if(time>=a.impactAt+TENTACLE_CLIPS.attack.duration-TENTACLE_CLIPS.attack.impact){arm.attack=null;arm.grabTurn=true;arm.nextGrabAt=time+1.2;}
        }
        if(!arm.attack&&!arm.grabTurn&&time>=arm.nextWarningAt){
          const target=sailing.filter(s=>s.phase==='sailing'&&distance(s,e.anchor)<=K.waterRadius&&distance(s,arm)<=K.reach+hullGeometry(s).radius)
            .sort((a,b)=>distance(a,arm)-distance(b,arm)||a.id.localeCompare(b.id))[0];
          if(target){
            arm.heading=Math.atan2(target.y-arm.y,target.x-arm.x);
            arm.attack={id:arm.id+':'+ ++arm.attackSerial,warningAt:time,impactAt:time+K.warning,heading:arm.heading,
              point:{x:target.x,y:target.y},targetShipId:target.id,applied:false};
            arm.nextWarningAt=time+K.cadence;
            emit('tentacle-warning',{encounterId:e.id,armId:arm.id});
          }
        }
      }
      if(e.phase==='emerging'&&time-e.phaseAt>=K.emergence){
        e.phase='revealed';e.phaseAt=time;c.krakenRevealed=true;c.nextAttack=time;emit('kraken-emerged',{creatureId:c.id});
      }
      c.encounterPhase=e.phase;
    }
  }
  snapshot(){return structuredClone([...this.values()].map(e=>({...e,arms:e.arms.map(({attackSerial,...a})=>a)})));}
}
