import {FishingCompetition} from '../src/competition.mjs';
import {fullRigCompetition} from './force-prototype-fixture.mjs';
import {performance} from 'node:perf_hooks';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {SternNetVisuals} from '../src/stern-net-visuals.mjs';
import {RopeRibbonBuffer} from '../src/rope-pattern.mjs';
const w=fullRigCompetition();
const samples=[],stepSamples=[],snapshotSamples=[],visualSamples=[],visuals=new SternNetVisuals(),ribbons=new RopeRibbonBuffer(),camera={x:400,y:250,z:5},white=[1,1,1];let rss=0,snapshotBytes=0,minLines=Infinity,minNets=Infinity;
for(let i=0;i<360;i++){
 const t=performance.now();w.step(1/30);const stepped=performance.now()-t;if(i%2===0)snapshotBytes=Math.max(snapshotBytes,Buffer.byteLength(JSON.stringify(w.snapshot({immutableMetadata:true}))));const elapsed=performance.now()-t;
 const v=performance.now();ribbons.reset();for(const s of w.ships){for(const l of visuals.geometry(s,w.time))ribbons.add(l,camera,white,1,1);visuals.stations(s);}const ve=performance.now()-v;
 if(i>=60){samples.push(elapsed);stepSamples.push(stepped);if(i%2===0)snapshotSamples.push(elapsed-stepped);visualSamples.push(ve);minLines=Math.min(minLines,w.cables.length);minNets=Math.min(minNets,w.ships.filter(s=>s.sternNet.phase==='deployed').length);}rss=Math.max(rss,process.memoryUsage().rss);if(i%10===0)await new Promise(resolve=>setImmediate(resolve));
}
const q=(a,p)=>a.sort((x,y)=>x-y)[Math.floor((a.length-1)*p)];
const baseline=new FishingCompetition({teams:['azure','coral','fleet-2','fleet-3','fleet-4'],crewSize:5});for(const a of [...baseline.crew])baseline.join(a.id,{team:a.team,role:a.role});baseline.start();for(const ship of baseline.ships)baseline.sternNets.deploy(ship);const baselineSnapshotBytes=Buffer.byteLength(JSON.stringify(baseline.snapshot({immutableMetadata:true})));
const report={node:process.version,creatures:w.creatures.length,fixture:'five 5-player crews using the existing population; six control lines plus six tow attachments and one net each; 60 warmup + 300 measured ticks; production immutable-metadata snapshots at 15Hz; event-loop yield every 10 ticks as in the existing runtime fixture',tick:{p50:q(samples,.5),p99:q(samples,.99)},step:{p50:q(stepSamples,.5),p99:q(stepSamples,.99)},snapshot:{p50:q(snapshotSamples,.5),p99:q(snapshotSamples,.99)},visualCpu:{p50:q(visualSamples,.5),p99:q(visualSamples,.99)},peakRssMiB:rss/1024**2,maxSnapshotBytes:snapshotBytes,baselineSnapshotBytes,rawSnapshotGrowthBytes:snapshotBytes-baselineSnapshotBytes,minActiveCables:minLines,minDeployedNets:minNets,visualStorage:visuals.stats,additionalStrandJoints:0};
const out=resolve(process.argv[2]??'build/force-prototype-bench');await mkdir(out,{recursive:true});await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));if(report.tick.p99>=33.3||minLines<60||minNets<5)process.exitCode=1;
