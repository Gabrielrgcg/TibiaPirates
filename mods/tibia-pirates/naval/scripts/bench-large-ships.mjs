import {performance} from 'node:perf_hooks';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {starterBoat,expandBoat,editBoat,checkBoat,boatStats} from '../src/campaign-shipyard.mjs';
import {ShipWarsMatch,shipObjects} from '../src/simulation.mjs';
import {SnapshotEncoder} from '../src/snapshot-codec.mjs';
import {planDeckPath} from '../src/navigation.mjs';
import {hullGeometry} from '../src/ship-collision.mjs';
const folder=resolve(process.argv[2]??'build/ship-construction-integration/performance');await mkdir(folder,{recursive:true});const report={node:process.version,fixtures:[]};
for(const [length,width,mode]of [[11,5,'raised'],[15,7,'two-deck'],[29,11,'two-deck']]){
 let boat=starterBoat();while(boat.length<length)boat=expandBoat(boat,'length').boat;while(boat.width<width)boat=expandBoat(boat,'width').boat;boat=editBoat(boat,{action:'deck',mode}).boat;
 if(length>=19)boat=editBoat(boat,{action:'model',itemId:'rigging',model:'construction-square-large-open'}).boat;
 const start=performance.now(),checked=checkBoat(boat),validateMs=performance.now()-start;if(!checked.ready)throw Error(checked.error??checked.reason);
 const w=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null},shipLoadouts:{azure:{layout:checked.layout}}}),ship=w.ships[0];ship.x=100;ship.y=100;w.ships[1].x=400;w.ships[1].y=400;
 const upper=ship.layout.structures.find(p=>p.kind==='deck'&&p.deck===1&&p.y===1),goal={x:upper.x,y:upper.y,z:4};
 const pathStart=performance.now(),path=planDeckPath({x:0,y:0,z:.85},goal,shipObjects(ship),ship),routeMs=performance.now()-pathStart;
 const warmStart=performance.now();planDeckPath({x:0,y:1,z:.85},goal,shipObjects(ship),ship);const warmRouteMs=performance.now()-warmStart;
 const samples=[];for(let i=0;i<210;i++){const t=performance.now();w.step(1/30);if(i>=30)samples.push(performance.now()-t);if(i%15===0)await new Promise(r=>setImmediate(r));}
 samples.sort((a,b)=>a-b);const encoder=new SnapshotEncoder(),first=encoder.encode(w.snapshot());w.step(1/30);const delta=encoder.encode(w.snapshot());
 report.fixtures.push({length,width,mode,usableArea:ship.layout.structures.filter(p=>p.kind==='deck').reduce((n,p)=>n+(p.area??1),0),stats:boatStats(boat),validateMs,coldCrossDeckRouteMs:routeMs,warmCrossDeckRouteMs:warmRouteMs,crossDeckWaypoints:path.length,hullPolygons:hullGeometry(ship).polygons.length,components:ship.components.length,keyframeBytes:Buffer.byteLength(first.data),deltaBytes:Buffer.byteLength(delta.data),tickP50:samples[Math.floor(samples.length*.5)],tickP99:samples[Math.floor(samples.length*.99)],rssMiB:process.memoryUsage().rss/1024**2});
}
await writeFile(resolve(folder,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
