import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {performance} from 'node:perf_hooks';
import * as THREE from '../../naval/vendor/three/three.module.min.js';
import {FishingExpedition} from '../src/simulation.mjs';
import {PerspectiveCoast} from '../src/perspective-coast.mjs';
const output=resolve(process.argv[2]??'build/coastal-bench');mkdirSync(output,{recursive:true});
const profile=JSON.parse(readFileSync('assets/map/coasts/thais.json','utf8')),stats=values=>{values.sort((a,b)=>a-b);return {p50:values[Math.floor(values.length*.5)],p99:values[Math.floor(values.length*.99)]};};
async function measure(coastalMap){
 const w=new FishingExpedition({seed:860,bots:false,forcePrototype:true,coastalMap});w.join('captain');w.start();const ship=w.ships[0];Object.assign(ship,coastalMap?w.coast.waterPoint({x:80,y:80},36):{x:80,y:80});if(!w.sternNets.deploy(ship))throw Error('Benchmark needs a deployed net in verified open water.');
 const tick=[],steps=[],snapshots=[];let bytes=0,rss=0;
 for(let i=0;i<360;i++){
  const begin=performance.now();w.step(1/30);const step=performance.now();const size=Buffer.byteLength(JSON.stringify(w.snapshot({immutableMetadata:true})));const end=performance.now();
  if(i>=60){tick.push(end-begin);steps.push(step-begin);snapshots.push(end-step);bytes=Math.max(bytes,size);rss=Math.max(rss,process.memoryUsage().rss);}
  if(i%10===0)await new Promise(r=>setImmediate(r));
 }
 if(ship.sternNet.phase!=='deployed')throw Error('Benchmark net stopped being deployed.');
 return {tick:stats(tick),step:stats(steps),snapshot:stats(snapshots),maxSnapshotBytes:bytes,peakRssMiB:rss/1048576,creatures:w.creatures.length,net:ship.sternNet.phase};
}
const baseline=await measure(null),coastal=await measure(profile),view=new PerspectiveCoast(new THREE.Scene());view.sync(profile);
const report={node:process.version,fixture:'One five-seat expedition, ordinary population, deployed empty net at verified open-water80,80 in both runs, calm fishing ocean. 60 warmup / 300 measured 30 Hz simulation + immutable-metadata snapshot/JSON calls, yielding every 10 ticks. Baseline measured first in same process.',baseline,coastal,profileBytes:Buffer.byteLength(JSON.stringify(profile)),snapshotGrowthBytes:coastal.maxSnapshotBytes-baseline.maxSnapshotBytes,staticGeometryBytes:view.bytes,staticChunks:view.chunks.length,additionalPhysicsJoints:0};view.dispose();
writeFileSync(resolve(output,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));if(coastal.tick.p99>=33.3)process.exitCode=1;
