import {performance} from 'node:perf_hooks';
import {ShipWarsMatch} from '../src/simulation.mjs';

function run(active){
 const world=new ShipWarsMatch({bots:false,seed:860,oceanEffects:{waves:[],vortex:null}}),ship=world.ships[0];
 world.environment.sample=()=>({wind:{x:0,y:0},current:{x:1,y:.3}});for(const s of world.ships){s.throttle=0;for(const sail of s.sails)sail.deployment=0;}
 for(const [i,c]of world.creatures.filter(c=>c.predator).entries()){c.x=ship.x+4;c.y=ship.y+i*3;c.z=-1;c.heading=0;}
 if(active){for(const [i,a]of world.crew.entries()){a.local={x:10+i*.2,y:i*.2};world.overboard(a,world.ships.find(s=>s.team===a.team));}for(let i=0;i<24;i++)world.aftermath.blood({x:ship.x+10,y:ship.y},i);}
 for(let i=0;i<15;i++)world.step(1/30);
 const samples=[];for(let i=0;i<120;i++){const before=performance.now();world.step(1/30);samples.push(performance.now()-before);}
 samples.sort((a,b)=>a-b);return {scenario:active?'10 bodies / 3 predators / 24 blood clouds':'no dead bodies',ticks:samples.length,p50Ms:samples[Math.floor(samples.length*.5)],p99Ms:samples[Math.floor(samples.length*.99)],snapshotBytes:Buffer.byteLength(JSON.stringify(world.snapshot())),rssMiB:process.memoryUsage().rss/1048576};
}
console.log(JSON.stringify({runtime:process.version,platform:process.platform,results:[run(false),run(true)]},null,2));
