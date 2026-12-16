import {performance} from 'node:perf_hooks';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {FishingExpedition} from '../../fishing/src/simulation.mjs';

const samples=240,warmup=30,projectileLimit=120,results=[];
for(const mode of ['ship-wars','fishing']){
 globalThis.gc?.();
 const options={bots:false,seed:42,oceanEffects:{waves:[],vortex:null}},world=mode==='fishing'?new FishingExpedition(options):new ShipWarsMatch(options);
 if(mode==='fishing'){world.join('benchmark');world.start();}
 world.ships.forEach((s,i)=>{Object.assign(s,{x:100+i*40,y:100,heading:0,throttle:0,vx:0,vy:0});s.sails.forEach(s=>s.deployment=0);});
 world.environment.sample=()=>({wind:{x:0,y:0},current:{x:0,y:0},ambientCurrent:{x:0,y:0}});
 let serial=0,peakRss=0;const timings=[];
 for(let i=0;i<warmup+samples;i++){
  while(world.projectiles.length<projectileLimit){const n=++serial;world.projectiles.push({id:'bench-'+n,kind:mode==='fishing'||n%2?'harpoon':'cannon',shotType:n%3?'explosive':'piercing',team:'azure',weaponId:'harpoon-port',x:50,y:450+(n%10)*.1,z:5,vx:4,vy:0,vz:4,age:0,ttl:4,damage:90});}
  const start=performance.now();world.step(1/30);const elapsed=performance.now()-start;
  if(i>=warmup)timings.push(elapsed);peakRss=Math.max(peakRss,process.memoryUsage().rss);
 }
 timings.sort((a,b)=>a-b);const percentile=p=>Number(timings[Math.floor((timings.length-1)*p)].toFixed(3));
 results.push({mode,samples,projectileLimit,creatures:world.creatures?.length??0,tickP50Ms:percentile(.5),tickP99Ms:percentile(.99),processPeakRssMiB:Number((peakRss/1024**2).toFixed(1))});
}
console.log(JSON.stringify({node:process.version,platform:process.platform,results},null,2));
