import {ShipWarsMatch} from '../src/simulation.mjs';
import {performanceMatchOptions,createPerformanceScenario} from './performance-scenarios.mjs';
import {SEA_STATES,OCEAN_EFFECTS} from '../src/ocean-effects.mjs';
import {arcadeWeather} from '../src/arcade-rules.mjs';
import {waterSplash} from '../src/water-splash.mjs';
import {FishingExpedition,ZONES} from '../../fishing/src/simulation.mjs';
import {krakenReviewExpedition} from '../../fishing/scripts/preview-kraken-encounter.mjs';
import {leviathanReviewExpedition} from '../../fishing/scripts/preview-leviathan.mjs';
import {setupLeviathanReview} from '../../fishing/src/development-leviathan.mjs';

export const NAVAL_SCENES=['calm-2','vortex-fleet-5','turning-combat-3','sinking-2'];
export const FISHING_SCENES=[...ZONES.map(z=>z.id),'storm-crowd','kraken','leviathan'];
export const sea=name=>({waves:SEA_STATES[name].waves.map(w=>({...w})),vortex:null,weather:{darkness:SEA_STATES[name].darkness,foam:SEA_STATES[name].foam}});
export function navalFixture(scene){
 if(scene==='default')return new ShipWarsMatch({seed:42,duration:3600});
 const id=scene==='vortex-fleet-5'?'fleet-5':scene==='turning-combat-3'?'combat-3':'calm-2';
 const world=new ShipWarsMatch(performanceMatchOptions(id));
 for(const [i,s]of world.ships.entries()){s.x=510+(i%3)*22;s.y=330+Math.floor(i/3)*13;s.heading=i*Math.PI*.35;s.throttle=0;}
 if(scene==='calm-2'||scene==='sinking-2')world.environment.effects=sea('calm');
 else world.environment.effects={...sea('storm'),vortex:{...OCEAN_EFFECTS.vortex}};
 return world;
}
export function fishingFixture(scene,options){
 const world=scene==='kraken'?krakenReviewExpedition(options):scene==='leviathan'?leviathanReviewExpedition(options):new FishingExpedition({...options,seed:42});
 const zone=ZONES.find(z=>z.id===scene);if(zone){world.ships[0].x=zone.x;world.ships[0].y=zone.y;world.environment.effects=sea('calm');}
 if(scene==='storm-crowd'){
  world.environment.effects=sea('storm');const s=world.ships[0];
  world.creatures.filter(c=>!c.mythic&&!c.serpentine).slice(0,14).forEach((c,i)=>{c.x=s.x+10+(i%5)*5;c.y=s.y-12+Math.floor(i/5)*8;c.z=-.3;c.vx=c.vy=0;});
 }
 return world;
}
export function protect(world){
 // Derived hero/boat stats can clamp inflated HP back down during a tick.
 // Stop damage at the private world's authority boundary instead.
 world.damageActor=()=>false;world.damageHulls=()=>[];world.damageComponent=()=>false;
}
export function configureStress(world,scene,game){
 if(scene!=='default'&&scene!=='route')protect(world);
 if(scene==='battle-stress'){
  world.campaignPhase='combat';world.sailingProgress=1;world.weather=arcadeWeather(1,5);world.environment.effects=world.weather;
  Object.assign(world.ships[0],{x:384,y:96,heading:0,vx:0,vy:0});Object.assign(world.ships[1],{x:409,y:102,heading:Math.PI,vx:0,vy:0});
 }
 if(scene==='sinking-2'){world.sinkShip(world.ships[1],{x:2,y:1});}
 if(scene==='leviathan')setupLeviathanReview(world,'airborne');
 if(scene==='battle-stress'||scene==='turning-combat-3'||scene==='storm-crowd'){world.environment.advance(300-world.environment.time);world.time=300;}
 // These private holds keep stress content present rather than benchmarking the victory screen.
 const heavy=scene==='battle-stress'||scene==='turning-combat-3'||scene==='storm-crowd';let serial=0;
 return dt=>{
  const own=world.ships[0];
  if(scene==='sinking-2')world.ships[1].sinking=Math.min(world.ships[1].sinking,2);
  if(scene==='turning-combat-3')for(const s of world.ships)s.heading+=dt*.12;
  if(heavy){
   while(world.projectiles.length<120){const i=++serial;world.projectiles.push({id:'audit-shot-'+i,kind:i%3===0?'mortar':'cannon',shotType:'explosive',team:own.team,weaponId:'port-0',x:own.x+(i%10-5)*2,y:own.y+8+Math.floor(i%120/10)*.8,z:4,vx:(i%2?1:-1)*5,vy:2,vz:-2,age:0,ttl:8,damage:0});}
   // Bound the comparison workload: keep synthetic rounds airborne instead of
   // continuously converting all 120 into impacts and saturating the effect pool.
   let index=0;for(const p of world.projectiles)if(String(p.id).startsWith('audit-shot-')){const i=index++;p.x=own.x+(i%12-5.5)*1.5+Math.sin(world.time+i)*.4;p.y=own.y+6+Math.floor(i/12)*.6;p.z=4;p.vz=0;}
   while(world.effects.length<24){const i=++serial;world.effects.push({...waterSplash({x:own.x+(i%9-4)*2,y:own.y+4+(i%5),z:0},{vz:-8},i),id:'audit-splash-'+i});}
   for(const a of world.crew)if(a.bot)a.moving=true;
  }
  if(game==='arcade'&&scene==='battle-stress')world.weather=world.environment.effects=arcadeWeather(1,5);
 };
}
export function commonSnapshot({crewCount=15,moving=true}={}){
 if(!Number.isInteger(crewCount)||crewCount<1||crewCount>15)throw Error('Common crew count must be1–15.');
 const f=createPerformanceScenario('combat-3');f.prepare();const state=f.world.snapshot(),own=state.ships[0];
 state.creatures=[];state.encounters=[];state.cables=[];state.cargo=[];state.oceanEffects=sea('storm');state.time=120;
 state.crew=state.crew.slice(0,crewCount);state.crew.forEach(a=>{a.heroId='corsair';delete a.enemyType;a.moving=moving;});
 state.projectiles.forEach((p,i)=>{p.x=own.x+(i%8-4)*2;p.y=own.y+8+Math.floor(i/8)*.4;p.z=2;});
 state.effects=Array.from({length:24},(_,i)=>({...waterSplash({x:own.x+i%8-4,y:own.y+6+i%4,z:0},{vz:-8},i+1),id:'common-'+i,age:.3}));
 return state;
}
