import {performance} from 'node:perf_hooks';
import {FishingExpedition} from '../src/simulation.mjs';
import {speciesById} from '../src/catalog.mjs';
import {setupKrakenReview} from '../src/development-kraken.mjs';
import {createTentacleModel,poseTentacle,tentacleSkeleton} from '../src/tentacle-animation.mjs';
import {compileSurfaceModel} from '../../naval/src/surface-compat.mjs';
import {renderSurfacePose} from '../../naval/src/surface-pose.mjs';

const percentile=(values,p)=>[...values].sort((a,b)=>a-b)[Math.min(values.length-1,Math.floor(values.length*p))];
const summary=values=>Object.fromEntries([['p50',.5],['p95',.95],['p99',.99]].map(([key,p])=>[key,Number(percentile(values,p).toFixed(4))]));
const world=new FishingExpedition({seed:42,bots:false});
world.creatures=world.creatures.filter(c=>c.speciesId==='sea-kraken');
if(!world.creatures.length)world.spawnCreature(speciesById('sea-kraken'));
world.join('benchmark');
world.start();setupKrakenReview(world,'tentacles');
world.damageShip=()=>{};
const controller=[];
for(let i=0;i<2100;i++){
  world.time+=1/30;const start=performance.now();world.stepEncounters(1/30);
  if(i>=100)controller.push(performance.now()-start);
}
const rssBefore=process.memoryUsage().rss,raster=[],models=['spiral','serpent','hook'].map(createTentacleModel),buffers=new Map();
let bytes=0;
for(let i=0;i<66;i++){
  const variant=i%3,clip=i%2?'attack':'idle',time=clip==='idle'?(i%28)/12:(i%21)/12;
  const pose={kind:'tentacle',clip,time,waterline:0,points:tentacleSkeleton(['spiral','serpent','hook'][variant],clip,time)};
  const start=performance.now(),compiled=compileSurfaceModel(poseTentacle(models[variant],pose));
  const result=renderSurfacePose(compiled,(i*17.3)%360,buffers.get(variant),pose);buffers.set(variant,result);
  bytes=result.width*result.height*4;if(i>=6)raster.push(performance.now()-start);
}
console.log(JSON.stringify({controller:{samples:controller.length,ms:summary(controller)},
  coldPoseAndRaster:{samples:raster.length,ms:summary(raster)},
  memory:{poseImagesMiB:24*bytes/2**20,lastImagesMiB:3*bytes/2**20,
    rasterBuffersMiB:[...buffers.values()].reduce((n,r)=>n+r.pixels.byteLength+r.depths.byteLength+r.ids.byteLength,0)/2**20,
    processRssMiB:process.memoryUsage().rss/2**20,rasterRssDeltaMiB:(process.memoryUsage().rss-rssBefore)/2**20},
  notes:'Controller only; cold deformation plus raster includes waterline. Canvas/GPU backing stores are estimated separately; RSS includes Node and transient allocations.'},null,2));
