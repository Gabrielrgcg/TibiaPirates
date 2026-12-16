import {performance} from 'node:perf_hooks';
import {writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {ShipWarsMatch,shipObjects} from '../src/simulation.mjs';
import {FishingExpedition} from '../../fishing/src/simulation.mjs';
const output=resolve(process.argv[2]??'build/oar-drive-benchmark');await mkdir(output,{recursive:true});const report=[];
for(const mode of ['naval','fishing']){
 const world=mode==='naval'?new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}}):new FishingExpedition({bots:false}),ship=world.ships[0],rowers=[world.join('p',{team:ship.team}),world.join('q',{team:ship.team})];if(mode==='fishing')world.start();world.crew=rowers;world.creatures=[];world.environment.sample=()=>({wind:{x:0,y:0},current:{x:0,y:0}});ship.heading=ship.throttle=0;ship.sails.forEach(s=>s.deployment=0);const oars=shipObjects(ship).filter(o=>o.kind==='oar');rowers.forEach((a,i)=>a.local={...oars[i].interactionPoint});const ticks=[];
 for(let i=0;i<450;i++){const start=performance.now();for(const [n,a]of rowers.entries())world.input(a.playerId,{useHeld:true,targetId:oars[n].id});world.step(1/30);if(i>=150)ticks.push(performance.now()-start);}
 ticks.sort((a,b)=>a-b);report.push({mode,samples:300,warmup:150,tickP50Ms:ticks[150],tickP99Ms:ticks[297],yaw:ship.turnRate,activeOars:ship.oars.filter(o=>o.active).length,rssMiB:process.memoryUsage().rss/2**20});
}
await writeFile(resolve(output,'performance.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
