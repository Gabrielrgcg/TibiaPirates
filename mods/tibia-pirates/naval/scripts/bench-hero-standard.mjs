import {performance} from 'node:perf_hooks';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {FishingCompetition} from '../../fishing/src/competition.mjs';
const results=[];
for(const fishing of [false,true]){
 const world=fishing?new FishingCompetition({seed:42,crewSize:5,teams:['azure','coral','fleet-3','fleet-4','fleet-5']}):new ShipWarsMatch({seed:42,bots:false,crewSize:5,duration:1000});
 for(const [i,a]of [...world.crew].entries()){const id='player-'+i,heroId=['corsair','buccaneer','cutthroat','marauder','quartermaster'][i%5];world.join(id,{team:a.team,role:a.role,heroId,heroUnlocks:[heroId],cardUnlocks:['sea-megalodon'],heroLoadout:{cardId:'sea-megalodon',itemId:'net'}});}
 if(fishing)world.start();world.environment.sample=()=>({height:0,wind:{x:0,y:0},current:{x:0,y:0}});
 for(const ship of world.ships){ship.throttle=0;ship.sails.forEach(s=>s.deployment=0);}
 const times=[];for(let tick=0;tick<390;tick++){
  for(const actor of world.crew){const target=world.ships.find(s=>s.team!==actor.team)??world.ships[0];world.input(actor.playerId,{jump:tick%120<38,innate:tick%100===40,card:tick===0,utility:tick===50,gestureStart:tick%100===40,stroke:tick%100===41?[{x:0,y:0},{x:150,y:100},{x:300,y:0}]:null,aimX:target.x,aimY:target.y,aimZ:1});}
  const start=performance.now();world.step(1/30);const elapsed=performance.now()-start;if(tick>=90)times.push(elapsed);
 }
 times.sort((a,b)=>a-b);const snapshot=world.snapshot();results.push({scenario:fishing?'25-player fishing competition':'5v5 naval with cards and aerial skills',ticks:times.length,p50ms:times[Math.floor(times.length*.5)],p99ms:times[Math.floor(times.length*.99)],rssMiB:process.memoryUsage().rss/1048576,snapshotBytes:Buffer.byteLength(JSON.stringify(snapshot)),creatures:world.creatures.length});
}
const folder=resolve('build/hero-standard');await mkdir(folder,{recursive:true});await writeFile(resolve(folder,'performance.json'),JSON.stringify(results,null,2));console.log(JSON.stringify(results,null,2));
