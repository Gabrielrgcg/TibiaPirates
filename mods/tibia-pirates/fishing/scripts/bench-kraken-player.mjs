import {performance} from 'node:perf_hooks';
import {krakenReviewExpedition} from './preview-kraken-encounter.mjs';import {setupKrakenReview} from '../src/development-kraken.mjs';
import {linkedArmPoints} from '../src/linked-kraken.mjs';import {ensureThrowComponents} from '../src/kraken-player.mjs';
const summary=values=>{const a=values.sort((a,b)=>a-b);return Object.fromEntries([['p50',.5],['p95',.95],['p99',.99]].map(([k,p])=>[k,Number(a[Math.floor(a.length*p)].toFixed(4))]));};
const results=[];
for(const mode of ['opening','linked']){
 const f=krakenReviewExpedition(),actor=f.join('benchmark');f.start();setupKrakenReview(f,mode);f.damageShip=()=>{};
 const controller=[],posing=[],states={};
 for(let i=0;i<1800;i++){
  f.time+=1/30;f.stepBodies(1/30);let start=performance.now();f.stepEncounters(1/30);if(i>=300)controller.push(performance.now()-start);
  const state=actor.krakenMotion?.kind??'on-deck';states[state]=(states[state]??0)+1;
  const e=[...f.krakens.values()][0];start=performance.now();for(const arm of e.arms)linkedArmPoints(e,arm,f.time);if(i>=300)posing.push(performance.now()-start);
 }
 const ship=f.ships[0];ensureThrowComponents(f,ship);results.push({mode,arms:[...f.krakens.values()][0].arms.length,states,controllerAndThrowsMs:summary(controller),allArmSolveMs:summary(posing),componentCount:ship.components.length,componentSnapshotBytes:Buffer.byteLength(JSON.stringify(f.snapshot().ships[0].components))});
}
console.log(JSON.stringify({node:process.version,warmup:300,samples:1500,results,rssMiB:process.memoryUsage().rss/2**20,notes:'Stationary calm fixture, repeated grabs/throws and normal respawn; excludes walking/rigid fleet integration, transport, raster, water and display. Solves every arm, including authored idle/strike arms, for a conservative shared-solver lane. Not a matched old/new FPS comparison.'},null,2));
