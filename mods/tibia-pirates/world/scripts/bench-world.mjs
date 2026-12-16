import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {performance} from 'node:perf_hooks';
import {loadWorldAtlas} from '../atlas.mjs';
import {WorldStore} from '../store.mjs';
import {ItemCatalogue} from '../items.mjs';
import {PersistentWorld} from '../simulation.mjs';
import {createClassicRules} from '../classic.mjs';
import {addExperience,expForLevel} from '../balance.mjs';
import {RECIPE} from '../rpg.mjs';
import {SNAPSHOT_SLOTS,worldSnapshotStream} from '../wire.mjs';
import {approachPoint,clearWater,distance} from '../ocean-navigation.mjs';
import {shipObjects} from '../../naval/src/naval-core.mjs';
import {fragmentSnapshot} from '../../naval/src/lantern/snapshot-fragments.mjs';

// Isolated benchmark fixtures grant setup state; the normal-input journey is a separate gate.
const directory=resolve(process.env.WORLD_REVIEW_DIRECTORY??'build/pirates-mmo-review/performance');await mkdir(directory,{recursive:true});
const atlas=loadWorldAtlas(),classic=await createClassicRules(),results=[],ticks=Number(process.env.WORLD_BENCH_TICKS??1800);assert(Number.isSafeInteger(ticks)&&ticks>=300&&ticks<=3600);
try{for(const scenario of (process.env.WORLD_BENCH_SCENARIO?[process.env.WORLD_BENCH_SCENARIO]:['concentrated','distributed','active-ships'])){
 const store=new WorldStore(':memory:',{catalogue:new ItemCatalogue(atlas.data.items)});let rng=0x860;const random=()=>{rng=(Math.imul(rng,1664525)+1013904223)>>>0;return rng/4294967296;};let world;world=new PersistentWorld({store,atlas,classic,now:()=>1795153655000+world.time*1000,random});
 try{
  let combatPoint;if(scenario==='concentrated'){const buckets=new Map();for(const p of atlas.data.spawns){if(!world.species.get(p.type)?.hostile)continue;const key=Math.floor(p.x/24)+':'+Math.floor(p.y/24)+':'+p.floor;if(!buckets.has(key))buckets.set(key,[]);buckets.get(key).push(p);}for(const group of [...buckets.values()].sort((a,b)=>b.length-a.length)){combatPoint=group.map(p=>({...p,z:atlas.floorHeight(p.floor)})).find(p=>world.land.support(p)&&world.land.clearance(p)&&!world.content.npcs.some(n=>n.role==='healer'&&Math.abs(n.point.z-p.z)<1.1&&Math.hypot(n.point.x-p.x,n.point.y-p.y)<22));if(combatPoint)break;}}
  for(let i=0;i<25;i++){const account='bench:'+i,c=store.createCharacter(account,{name:'Bench '+String.fromCharCode(65+i)+'on',sex:'male'});if(scenario==='active-ships'&&i<8||scenario==='ocean'&&i<4)store.change(account,c.id,d=>{for(const [type,count]of Object.entries(RECIPE))store.addItem(d,type,count);for(const q of ['rapier','honey','chart'])d.quests[q]={complete:true};world.rpg.buildBoat(d);d.boat.departureReady=true;d.boat.trial=Object.fromEntries(['boarded','helm','sails','anchor','repair','buoy','returned'].map(k=>[k,true]));});
   if(scenario==='concentrated'||scenario==='ocean')store.change(account,c.id,d=>{addExperience(d,expForLevel(86));d.hp=d.maxHp;});const a=world.join(account,c.id);if(scenario==='distributed'){const city=atlas.cities[i%atlas.cities.length];world.place(a,city.spawn??city.point);}else if(scenario==='concentrated')world.place(a,combatPoint);
  }
  if(scenario==='active-ships')for(const [i,s]of world.ships.entries()){const berth=atlas.cities[0].berth;s.x=berth.x+15+i*16;s.y=berth.y-20;s.vx=.5;s.throttle=.5;for(const sail of s.sails)sail.deployment=.75;world.anchors.states=world.anchors.states.filter(a=>a.shipId!==s.id);const actor=world.active(s.owner),helm=shipObjects(s).find(o=>o.id==='helm');world.fleet.attach(actor,s,helm.stand);actor.stationId='helm';}
  if(scenario==='ocean'){
   const sites=[];
   for(let y=64;y<world.map.height-64&&sites.length<8;y+=48)for(let x=64;x<world.map.width-64&&sites.length<8;x+=48){
    const p={x,y,z:.15};if(sites.some(s=>distance(s,p)<150)||!clearWater(world,p,5))continue;
    const ship=approachPoint(world,p,24,3),shark=approachPoint(world,p,16,.4);
    if(ship&&shark)sites.push({...p,ship,shark});
   }
   assert.equal(sites.length,8);
   for(const [i,p] of sites.entries()){
    const swimmer=world.crew[i+4];
    world.enterWater(swimmer,p,world.waterContact(p,7));assert.ok(swimmer.water);
    world.ocean.sharks.add(world.ocean.monster('ocean-tiger-shark',{...p.shark,z:0}));
    if(i>=4)continue;
    const s=world.ships[i],a=world.active(s.owner);
    Object.assign(s,{x:p.x,y:p.y+5});world.character(a.id).home='thais';
    world.anchors.states=world.anchors.states.filter(ref=>ref.shipId!==s.id);
    world.fleet.attach(a,s,shipObjects(s).find(o=>o.id==='helm').stand);a.stationId='helm';
    world.ocean.launch({...p.ship,heading:Math.atan2(s.y-p.ship.y,s.x-p.ship.x)+Math.PI/2});
   }
   for(let i=12;i<25;i++){
    const site=sites[(i-12)%8],p={x:site.x+2,y:site.y+1+(i>=20?2:0),z:.15};
    world.enterWater(world.crew[i],p,world.waterContact(p,7));
   }
  }
  const streams=world.crew.map((_,i)=>worldSnapshotStream(i)),timings=[],totalTimings=[],cpuTimings=[],queryTimes=[];let queries=0,damageEvents=0,maxEvent=0,maxFrame=0,maxMonsters=0;const measuredTicks=[];
  const footing={max:0,tick:null,playerMax:0,playerTick:null};
  let currentTick=-1,inCrewStep=false;
  const crewStep=world.crewStep.bind(world);
  world.crewStep=(...args)=>{inCrewStep=true;try{return crewStep(...args);}finally{inCrewStep=false;}};
  for(const key of ['move','ray','support']){
   const original=world.land[key].bind(world.land);
   world.land[key]=(...args)=>{
    const at=performance.now();
    try{return original(...args);}finally{
     const ms=performance.now()-at;queries++;if(queryTimes.length<300000)queryTimes.push(ms);
     if(currentTick>=150&&key==='support'){
      if(ms>footing.max){footing.max=ms;footing.tick=currentTick;}
      if(inCrewStep&&ms>footing.playerMax){footing.playerMax=ms;footing.playerTick=currentTick;}
     }
    }
   };
  }
  const originalEmit=world.emit.bind(world);world.emit=(type,payload)=>{if(type==='rpg-hit'&&payload.amount>0)damageEvents++;return originalEmit(type,payload);};
  const started=performance.now();for(let tick=0;tick<ticks;tick++){
   currentTick=tick;
   if(tick%2===0)for(const a of world.crew)world.input(a.id,a.stationId==='helm'?{forward:.5,turn:Math.sin(tick/120)*.1}:{moveX:Math.sin(tick/60)*.25,moveY:Math.cos(tick/60)*.25,run:tick%120<60},tick+1);
   if(scenario==='concentrated'&&tick%30===0)for(const a of world.crew){if(a.dead||world.protected(a))continue;const p=world.point(a),target=[...world.monsters.values()].filter(m=>Math.abs(m.z-p.z)<1&&!(m.invisibleUntil>world.time)).sort((x,y)=>Math.hypot(x.x-p.x,x.y-p.y)-Math.hypot(y.x-p.x,y.y-p.y))[0];if(target&&Math.hypot(target.x-p.x,target.y-p.y)<48)world.command(a.id,{action:'target',targetId:target.id});}
   let keyframes=0;const cpuAt=process.cpuUsage(),at=performance.now();world.step(1/30);const elapsed=performance.now()-at;if(tick>=150)timings.push(elapsed);maxMonsters=Math.max(maxMonsters,world.monsters.size);
   for(const [i,a]of world.crew.entries())if(streams[i].slot===tick%SNAPSHOT_SLOTS){const packet=streams[i].encoder.encode(world.snapshot(a.id),Math.floor(tick/SNAPSHOT_SLOTS)),parts=fragmentSnapshot('event: '+packet.event+'\ndata: '+packet.data+'\n\n',tick*25+i);if(packet.event==='snapshot-keyframe')keyframes++;let bytes=0;for(const p of parts){const n=Buffer.byteLength(p);maxEvent=Math.max(maxEvent,n);bytes+=n;}maxFrame=Math.max(maxFrame,bytes);}
   const total=performance.now()-at,used=process.cpuUsage(cpuAt);if(tick>=150){totalTimings.push(total);cpuTimings.push((used.user+used.system)/1000);measuredTicks.push({tick,keyframes,total,simulation:elapsed});}
   if(tick%300===0)console.log(scenario+' '+tick+'/'+ticks+'; creatures '+world.monsters.size+'; RSS '+Math.round(process.memoryUsage().rss/1048576)+' MiB');
  }
  const slowTicks=measuredTicks.filter(row=>row.total>25);
  const worstTicks=measuredTicks.sort((a,b)=>b.total-a.total).slice(0,10);
  const percentile=(values,p)=>values.sort((a,b)=>a-b)[Math.min(values.length-1,Math.floor(values.length*p))]??0;
  const report={scenario,...(scenario==='ocean'?{sharks:world.ocean.sharks.size,raiders:world.ocean.raiders.size}:{}),players:25,playersAlive:world.crew.filter(a=>!a.dead).length,combatPoint,damageEvents,lootObjects:store.objects('corpse').length,ships:world.ships.length,helms:world.crew.filter(a=>a.stationId==='helm').length,movingShips:world.ships.filter(s=>Math.hypot(s.vx,s.vy)>.1).length,peakCreatures:maxMonsters,ticks,seconds:(performance.now()-started)/1000,simulation:{p50:percentile(timings,.5),p99:percentile(timings,.99),max:Math.max(...timings)},totalTick:{p50:percentile(totalTimings,.5),p99:percentile(totalTimings,.99),max:Math.max(...totalTimings)},cpuTick:{p50:percentile(cpuTimings,.5),p99:percentile(cpuTimings,.99),max:Math.max(...cpuTimings)},footing,queries:{count:queries,p50:percentile(queryTimes,.5),p99:percentile(queryTimes,.99)},rssMiB:process.memoryUsage().rss/1048576,maxKeyframesPerTick:Math.max(...measuredTicks.map(row=>row.keyframes)),maxWireEventBytes:maxEvent,maxWireFrameBytes:maxFrame,worstTicks,slowTicks:slowTicks.slice(-50)};if(scenario==='concentrated')assert(damageEvents>0,'Concentrated scenario must exercise actual combat');if(scenario==='active-ships')assert.equal(report.helms,8,'All active boats retain their helmsmen');if(scenario==='ocean'){
   assert.equal(report.sharks,8,'The ocean run must sustain all eight sharks');
   assert.equal(report.raiders,4,'The ocean run must sustain all four pirate ships');
   assert.ok(damageEvents>0,'The ocean run must exercise combat');
  }
  results.push(report);await writeFile(resolve(directory,'world.json'),JSON.stringify(results,null,2));assert(report.simulation.p99<=33.3,'Simulation p99 exceeds 30 Hz budget');assert(report.totalTick.p99<=33.3,'Simulation and interest/broadcast encoding p99 exceeds 30 Hz budget');assert(maxEvent<24*1024,'Wire event exceeds 24 KiB');assert(report.rssMiB<1024,'World exceeds existing gateway service memory limit');console.log(JSON.stringify(report));
 }finally{world.close();store.close();}
}}finally{classic.close();}
