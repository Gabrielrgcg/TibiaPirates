import {performance} from 'node:perf_hooks';
import {RigPrototype} from '../src/rig-prototype.mjs';
import {createTentacleModel} from '../src/tentacle-animation.mjs';
import {compileSurfaceModel} from '../../naval/src/surface-compat.mjs';
import {surfaceModelAtPose,renderSurfacePose} from '../../naval/src/surface-pose.mjs';
const summary=values=>{const a=[...values].sort((a,b)=>a-b);return Object.fromEntries([['p50',.5],['p95',.95],['p99',.99]].map(([name,p])=>[name,Number(a[Math.floor(a.length*p)].toFixed(4))]));};
const results=[];
for(const count of [1,8]){
  const rig=new RigPrototype();rig.setArmCount(count);rig.automatic=true;
  const solver=[],raster=[],model=createTentacleModel();let buffer,recovered=0;
  for(let i=0;i<1200;i++){
    const start=performance.now();rig.step(1/60);
    if(i>=200){solver.push(performance.now()-start);recovered+=rig.arms.filter(a=>a.recovered).length;}
  }
  for(let i=0;i<72;i++){
    rig.step(1/60);const a=rig.arms[i%count],pose={kind:'tentacle',clip:'rig',time:0,revision:i,points:a.points.map(p=>({x:p.x-a.root.x,y:p.y-a.root.y,z:p.z-a.root.z}))};
    const start=performance.now(),compiled=compileSurfaceModel(surfaceModelAtPose(model,pose));buffer=renderSurfacePose(compiled,0,buffer,pose);
    if(i>=12)raster.push(performance.now()-start);
  }
  results.push({arms:count,segments:count*28,solver:{samples:solver.length,msPerStep:summary(solver),recoveredArmPoses:recovered},
    raster:{samples:raster.length,msPerArm:summary(raster)},memory:{cachedArmImagesMiB:24*384*384*4/2**20,lastCompletedImagesMiB:count*384*384*4/2**20,reusableArmBufferMiB:(buffer.pixels.byteLength+buffer.depths.byteLength+buffer.ids.byteLength)/2**20}});
}
console.log(JSON.stringify({node:process.version,results,processRssMiB:process.memoryUsage().rss/2**20,notes:'Deterministic automatic motion; 200 solver and 12 raster warm-ups; one process, sequential lanes. Raster excludes worker messaging, queueing, canvas upload and GPU backing stores.'},null,2));
