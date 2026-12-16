import {speciesById} from './marine-species.mjs';
import {initialDepth,stepVertical} from './marine-depth.mjs';
import {swimmingCourse,applySwimmingForces} from './marine-swimming.mjs';
import {integrateLoad} from './rigid-body.mjs';
import {sweepSphere,sweepCapsule3D} from './ballistics.mjs';
import {leviathanRadius} from '../../fishing/src/leviathan.mjs';

export function marineBodyHit(a,b,c){
 if(c.serpentine){let hit=Infinity;for(let i=1;i<c.bodyPath.length;i++){const t=sweepCapsule3D(a,b,c.bodyPath[i-1],c.bodyPath[i],leviathanRadius(c,i-1));if(t!==null)hit=Math.min(hit,t);}return Number.isFinite(hit)?hit:null;}
 const s=speciesById(c.speciesId),rx=(c.bodyLength??s.length)/2,ry=Math.max(.4,(c.bodyWidth??s.width)/2),rz=Math.max(.3,ry*.6),r=Math.max(rx,ry);
 // The rotated ellipsoid fits inside this world-space box. Reject only clear misses.
 if(Math.max(a.x,b.x)<c.x-r||Math.min(a.x,b.x)>c.x+r||Math.max(a.y,b.y)<c.y-r||Math.min(a.y,b.y)>c.y+r||Math.max(a.z,b.z)<c.z-rz||Math.min(a.z,b.z)>c.z+rz)return null;
 const cos=Math.cos(c.heading),sin=Math.sin(c.heading);
 const at=p=>({x:((p.x-c.x)*cos+(p.y-c.y)*sin)/rx,y:(-(p.x-c.x)*sin+(p.y-c.y)*cos)/ry,z:(p.z-c.z)/rz});
 return sweepSphere(at(a),at(b),{x:0,y:0,z:0},1);
}
const inhabitants=['ocean-sunfish','bluefin-tuna','bottlenose-dolphin','manta-ray','whale-shark','humpback-whale','blue-whale','bluefin-tuna','ocean-sunfish','hammerhead-shark','tiger-shark','great-white-shark'];
export class BattleMarineLife {
 constructor(world,seed){
  this.world=world;let state=seed>>>0;const random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
  const centre={x:world.ships.reduce((n,s)=>n+s.x,0)/world.ships.length,y:world.ships.reduce((n,s)=>n+s.y,0)/world.ships.length};
  this.creatures=inhabitants.map((id,i)=>{const s=speciesById('sea-'+id),a=random()*Math.PI*2,r=45+random()*40;
   return {...s,speciesId:s.id,id:'marine-'+i,x:centre.x+Math.cos(a)*r,y:centre.y+Math.sin(a)*r,z:initialDepth(s),vz:0,vx:0,vy:0,heading:random()*Math.PI*2,turnRate:0,inertia:s.mass*s.length*s.length/12,centerOfMass:{x:0,y:0},swimSeed:random(),swimPhase:0,hp:s.maxHp,stamina:s.maxStamina,state:'roaming',predator:i>=9,attackAt:null,nextAttack:8+random()*8,targetId:null};
  }).filter((_,i)=>i%2===(seed>>>0)%2);
  if(world.coast)for(const c of this.creatures)Object.assign(c,world.coast.waterPoint(c,Math.max(4,c.length/2)));
 }
 alive(){return this.creatures.filter(c=>c.hp>0);}
 forces(dt,loads){
  const w=this.world;
  for(const c of this.alive()){
   if(c.summon){w.natureCall.forces(c,dt,loads.get(c.id));continue;}
   const feeding=w.aftermath.course(c);
   const s=speciesById(c.speciesId);if(feeding){applySwimmingForces(c,s,feeding.heading,w.environment.sample(c).current,1,true,true,loads.get(c.id),dt);continue;}
   const ship=w.ships.filter(s=>s.phase==='sailing').sort((a,b)=>Math.hypot(a.x-c.x,a.y-c.y)-Math.hypot(b.x-c.x,b.y-c.y)||a.id.localeCompare(b.id))[0];if(!ship)continue;
   const distance=Math.hypot(ship.x-c.x,ship.y-c.y);let desired=swimmingCourse(c,s,w.time,w.map,ship,false);
   if(!c.predator&&distance<25)desired=Math.atan2(c.y-ship.y,c.x-ship.x);
   if(c.predator&&distance<18&&w.time>=c.nextAttack&&c.attackAt===null){c.attackAt=w.time+s.attack.telegraph;c.targetId=ship.id;c.attackPoint={x:ship.x,y:ship.y};w.emit('predator-warning',{creatureId:c.id,shipId:ship.id});}
   if(c.attackAt!==null){desired=Math.atan2(c.attackPoint.y-c.y,c.attackPoint.x-c.x);
    if(w.time>=c.attackAt){const target=w.ships.find(s=>s.id===c.targetId);if(target?.phase==='sailing'&&Math.hypot(target.x-c.x,target.y-c.y)<s.attack.range){w.damage(target,s.attack.damage,undefined,{x:c.x,y:c.y});w.effect('splash',c.x,c.y,target.team,1.6);}
     c.attackAt=null;c.nextAttack=w.time+s.attack.cooldown;c.targetId=null;
    }
   }
   applySwimmingForces(c,s,desired,w.environment.sample(c).current,1,c.attackAt!==null,false,loads.get(c.id),dt);
  }
 }
 integrate(dt,loads){for(const c of this.alive()){if(c.serpentine&&c.breach)continue;integrateLoad(c,loads.get(c.id),dt);c.x=Math.max(10,Math.min(this.world.map.width-10,c.x+c.vx*dt));c.y=Math.max(10,Math.min(this.world.map.height-10,c.y+c.vy*dt));c.heading=Math.atan2(Math.sin(c.heading+c.turnRate*dt),Math.cos(c.heading+c.turnRate*dt));if(!c.summon){if(!this.world.aftermath.depth(c,dt))stepVertical(c,speciesById(c.speciesId),this.world.time,dt);this.world.aftermath.carry(c,dt);}}}
 hit(c,damage){if(c.hp<=0)return;this.world.aftermath.blood(c,c.swimSeed);this.world.audio.add(this.world,'impact.flesh',c,{sourceId:c.id});c.hp=Math.max(0,c.hp-damage);if(!c.hp){c.state='dead';c.attackAt=null;c.targetId=null;this.world.emit('marine-killed',{creatureId:c.id});}}
}
