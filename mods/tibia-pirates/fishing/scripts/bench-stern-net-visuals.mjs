import {performance} from 'node:perf_hooks';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {FishingCompetition} from '../src/competition.mjs';
import {SternNetVisuals} from '../src/stern-net-visuals.mjs';
import {RopeRibbonBuffer,ropeAtlas} from '../src/rope-pattern.mjs';
import {sampleOceanEffects} from '../../naval/src/ocean-effects.mjs';

const world=new FishingCompetition({teams:['azure','coral','fleet-2','fleet-3','fleet-4'],crewSize:5});
for(const ship of world.ships){world.sternNets.deploy(ship);ship.current={x:.6,y:-.2};}
const visuals=new SternNetVisuals(),previous=world.snapshot(),samples=new Float64Array(6000);
let viewTime=0;const sea=p=>sampleOceanEffects(p,viewTime,previous.oceanEffects).height;
const options=world.ships.map((s,i)=>({previous:previous.ships[i].sternNet,alpha:.5,sea}));
const ribbons=new RopeRibbonBuffer(),camera={x:-25,y:0,z:4},white=[1,1,1];
const update=time=>{viewTime=time;ribbons.reset();for(const [i,s]of world.ships.entries()){for(const line of visuals.geometry(s,time,options[i]))ribbons.add(line,camera,white,1,1);visuals.stations(s);}};
for(let i=0;i<300;i++)update(i/60);
globalThis.gc?.();const retainedBefore=process.memoryUsage().heapUsed;
for(let i=0;i<6000;i++){const start=performance.now();update(i/60);samples[i]=performance.now()-start;}
globalThis.gc?.();const retainedAfter=process.memoryUsage().heapUsed;
samples.sort();
const report={node:process.version,fixture:'five visible deployed nets plus drums; 300 warmup + 6000 frames; three actual ocean samples per net',
 additionalPhysicsJoints:0,additionalSnapshotFields:0,storage:visuals.stats,patternSegments:ribbons.count,patternBufferBytes:['positions','uv','colors','opacity','indices'].reduce((sum,key)=>sum+ribbons[key].byteLength,0),patternTextureBytes:ropeAtlas().byteLength,p50Ms:samples[Math.floor(samples.length*.5)],p99Ms:samples[Math.floor(samples.length*.99)],
 gcAvailable:Boolean(globalThis.gc),retainedHeapDeltaBytes:retainedAfter-retainedBefore};
const output=resolve(process.argv[2]??'build/rope-net-visuals');await mkdir(output,{recursive:true});await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify(report));visuals.dispose();
