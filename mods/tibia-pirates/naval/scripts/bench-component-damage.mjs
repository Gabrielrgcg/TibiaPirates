import {ShipWarsMatch} from '../src/simulation.mjs';
import {defaultLayout} from '../src/ship-classes.mjs';
import {readFile} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
const count=Number(process.argv[2]??180),results=[];
const percentile=(sorted,p)=>sorted[Math.min(sorted.length-1,Math.floor(sorted.length*p))];
for(const active of [false,true]){
  const game=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null},shipLoadouts:{azure:defaultLayout('galleon'),coral:defaultLayout('galleon')}});
  game.ships.forEach((s,n)=>{s.x=100;s.y=100+n*30;s.heading=0;s.sails.forEach(sail=>sail.deployment=0);});
  if(!active)game.ships.forEach(s=>s.components=[]);
  for(const actor of game.crew)actor.local={x:-4,y:1};
  const samples=[];globalThis.gc?.();const heap=process.memoryUsage().heapUsed;
  for(let n=0;n<count+40;n++){
    for(const ship of game.ships){ship.hp=ship.maxHp;for(const c of ship.components){c.hp=c.maxHp;c.destroyed=false;}}
    game.projectiles=Array.from({length:12},(_,i)=>({id:`bench-${n}-${i}`,kind:'cannon',shotType:'piercing',team:'coral',x:97+i*.55,y:96.8,vx:0,vy:19,age:0,ttl:2.65,damage:90}));
    const start=performance.now();game.step(1/30);game.snapshot();const elapsed=performance.now()-start;
    if(n>=40)samples.push(elapsed);
  }
  samples.sort((a,b)=>a-b);globalThis.gc?.();const memory=process.memoryUsage();results.push({scenario:active?'12 piercing crossings with component damage':'matched crossings without components',samples:count,
    p50:percentile(samples,.5),p95:percentile(samples,.95),p99:percentile(samples,.99),rssMiB:memory.rss/1048576,retainedHeapKiB:(memory.heapUsed-heap)/1024});
}
const data=await readFile(new URL('../assets/damage/fractures.json',import.meta.url));
const report={node:process.version,results,incrementalP95:results[1].p95-results[0].p95,assets:{fractureBytes:data.length,fractureGzipBytes:gzipSync(data).length}};
console.log(JSON.stringify(report,null,2));
if(results[1].p99>=33.3||report.incrementalP95>2)process.exitCode=1;
