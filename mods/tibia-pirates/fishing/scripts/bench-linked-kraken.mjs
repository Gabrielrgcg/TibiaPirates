import {performance} from 'node:perf_hooks';
import {krakenReviewExpedition} from './preview-kraken-encounter.mjs';
import {linkedArmPoints} from '../src/linked-kraken.mjs';
const summary=values=>{const a=values.sort((a,b)=>a-b);return Object.fromEntries([['p50',.5],['p95',.95],['p99',.99]].map(([k,p])=>[k,Number(a[Math.floor(a.length*p)].toFixed(4))]));};
const f=krakenReviewExpedition();f.join('captain');f.start();const controller=[],posing=[];
for(let i=0;i<1500;i++){
 f.time+=1/30;let start=performance.now();f.stepEncounters(1/30);if(i>=300)controller.push(performance.now()-start);
 start=performance.now();const e=[...f.krakens.values()][0];for(const arm of e.arms)linkedArmPoints(e,arm,f.time);if(i>=300)posing.push(performance.now()-start);
}
console.log(JSON.stringify({node:process.version,arms:8,segments:224,warmup:300,samples:1200,controllerMs:summary(controller),allArmPoseMs:summary(posing),rssMiB:process.memoryUsage().rss/2**20,notes:'Isolated stationary encounter; excludes physics, transport, raster, water material and display. Not a before/after FPS comparison.'},null,2));
