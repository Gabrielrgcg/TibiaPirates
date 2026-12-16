import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {loadMainland} from '../mainland.mjs';
import {FishingExpedition} from '../../fishing/src/simulation.mjs';
import {FishingCompetition} from '../../fishing/src/competition.mjs';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {surfaceHeight} from '../src/land-world.mjs';

const output=resolve(process.argv[2]??'build/land-review');mkdirSync(output,{recursive:true});
const initialRss=process.memoryUsage().rss,mainland=loadMainland({enabled:true,directory:process.argv[3]}),world=new FishingExpedition({coastalMap:mainland.profile,bots:false}),land=world.land,cities=JSON.parse(readFileSync(resolve(process.argv[3]??'assets/map/mainland','waypoints.json'))),report={cities:[],stairs:{total:0,clear:0,blocked:[]}};
const summary=values=>{values.sort((a,b)=>a-b);return {p50:values[Math.floor(values.length*.5)],p99:values[Math.floor(values.length*.99)]};};
for(const city of cities){
 const candidates=land.geometry.query(city.view.x-15,city.view.y-15,city.view.x+15,city.view.y+15).surfaces.map(s=>({x:s.r[0]+.5,y:s.r[1]+.5,z:surfaceHeight(s.r,s.r[0]+.5,s.r[1]+.5),sourceFloor:s.r[9]})).filter(p=>land.clearance(p));
 const p=candidates.find(p=>p.sourceFloor===7)??candidates[0];if(!p)throw Error('No walkable point in '+city.name);
 const samples=[],queries=[],camera=[],routes=[],routeSlices=[];for(let i=0;i<1000;i++){let t=performance.now();land.move(p,{x:1,y:0},1/60,4.2);samples.push(performance.now()-t);t=performance.now();land.geometry.query(p.x-1,p.y-1,p.x+1,p.y+1);queries.push(performance.now()-t);t=performance.now();land.sweep({...p,z:p.z+.75},{x:p.x,y:p.y-4,z:p.z+1.4},{radius:.16,height:.32});camera.push(performance.now()-t);}
 for(let i=0;i<8;i++){const t=performance.now(),job=land.requestRoute('bench',p,{x:p.x+3+i%4,y:p.y+(i<4?3:-3),z:p.z},{limit:1024});for(let n=0;n<1024&&!job.done;n++){const start=performance.now();land.advanceRoutes(12);routeSlices.push(performance.now()-start);}if(!job.done)throw Error('Route exceeded its bounded search');routes.push(performance.now()-t);}
 report.cities.push({city:city.name,point:p,movementMs:summary(samples),queryMs:summary(queries),cameraSweepMs:summary(camera),routeWorkMs:summary(routes),routeSliceMs:summary(routeSlices),routeSliceNodes:12});
}
for(const r of land.geometry.index.stairs??[]){
 report.stairs.total++;let clear=true;for(let i=0;i<=12;i++){
  const u=r[2]>r[3]?i/12:.5,v=r[2]>r[3]?.5:i/12,x=r[0]+r[2]*u,y=r[1]+r[3]*v,p={x,y,z:surfaceHeight(r,x,y)};
  const support=land.support(p);if(!support||!land.clearance({...p,z:support.z})){clear=false;break;}
 }if(clear)report.stairs.clear++;else report.stairs.blocked.push(r);
}
report.memory={initialRss,rss:process.memoryUsage().rss,deltaRss:process.memoryUsage().rss-initialRss,retainedCollisionBytes:land.geometry.bytes,sectors:land.geometry.cache.size};
const worlds={pvp:new ShipWarsMatch({seed:860,crewSize:5,bots:false,coastalMap:mainland.profile}),competition:new FishingCompetition({seed:860,crewSize:5,teams:['azure','coral','third','fourth','fifth'],coastalMap:mainland.profile})},values={pvp:[],competition:[]};
for(const w of Object.values(worlds))for(const [i,a]of [...w.crew].entries()){w.join('bench-'+a.id,{team:a.team,role:a.role});const p=report.cities[i%report.cities.length].point,s=w.land.support(p);a.terrainSupport=s.id;a.groundSurface={id:s.id,floor:s.floor};w.heroRuntime.sync(a,p);}
worlds.competition.start();let peakRss=process.memoryUsage().rss;
for(let i=0;i<270;i++)for(const [key,w]of Object.entries(worlds)){
 const at=performance.now();for(const a of w.crew)w.input(a.playerId,{moveX:Math.sin(i*.2),moveY:Math.cos(i*.2),run:true},i+1);w.step(1/30);if(i%2===0)JSON.stringify(w.snapshot({immutableMetadata:true}));if(i>=30)values[key].push(performance.now()-at);peakRss=Math.max(peakRss,process.memoryUsage().rss);
}
report.runtime={fixture:'One 10-player Naval match and one 25-player Fishing competition, actors ashore across five cities; 30 warmup +240 measured ticks, 30Hz/15Hz snapshots; no sockets or GPU.',milliseconds:Object.fromEntries(Object.entries(values).map(([key,a])=>[key,summary(a)])),peakRssMiB:peakRss/1048576,players:Object.fromEntries(Object.entries(worlds).map(([key,w])=>[key,w.crew.length]))};
writeFileSync(resolve(output,'benchmark.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({...report,stairs:{total:report.stairs.total,clear:report.stairs.clear,blocked:report.stairs.blocked.length}}));
if(report.stairs.clear!==report.stairs.total)throw Error('An exported stair has blocked headroom.');
