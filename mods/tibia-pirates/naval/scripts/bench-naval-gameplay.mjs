import {performance} from 'node:perf_hooks';
import {ShipWarsMatch} from '../src/simulation.mjs';

const results=[];
for(const bots of [false,true]){
 const world=new ShipWarsMatch({bots,seed:42,oceanEffects:{waves:[],vortex:null}}),samples=[];let serial=0,peakRss=0;
 for(const s of world.ships){s.maxHp=s.hp=100000;s.deckHoles=[[-4,-1],[-4,0],[-3,-1],[2,0],[2,1],[3,0]].map(([x,y])=>({x,y,z:.85,progress:0,team:world.teams.find(t=>t!==s.team)}));s.deckRevision++;s.damageRevision++;}
 for(let n=0;n<210;n++){
  while(world.projectiles.length<120)world.projectiles.push({id:'bench-'+ ++serial,kind:serial%3===0?'mortar':serial%2?'harpoon':'cannon',shotType:'explosive',team:'azure',weaponId:'harpoon-port',x:30,y:450,z:25,vx:2,vy:0,vz:15,age:0,ttl:8,damage:180});
  const start=performance.now();world.step(1/30);if(n>=30)samples.push(performance.now()-start);peakRss=Math.max(peakRss,process.memoryUsage().rss);
 }
 samples.sort((a,b)=>a-b);results.push({bots,creatures:world.creatures.length,projectiles:120,initialOpenTiles:12,samples:samples.length,tickP50Ms:+samples[Math.floor(samples.length*.5)].toFixed(3),tickP99Ms:+samples[Math.floor(samples.length*.99)].toFixed(3),peakRssMiB:+(peakRss/1024**2).toFixed(1)});
}
console.log(JSON.stringify({node:process.version,platform:process.platform,results},null,2));
