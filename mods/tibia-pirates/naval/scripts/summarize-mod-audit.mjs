import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {auditHtml,validateAuditView} from './performance-audit.mjs';

const [destination,...sources]=process.argv.slice(2);
assert.ok(destination&&sources.length,'Usage: node summarize-mod-audit.mjs output source-directory [...]');
const output=resolve(destination);await mkdir(output,{recursive:true});
const reports=[];
for(const source of sources){const report=JSON.parse(await readFile(resolve(source,'results.json'),'utf8'));assert.ok(report.finished,'Incomplete batch: '+source);assert.deepEqual(report.errors,[]);assert.equal(report.profiled,false,'Profiled runs must stay separate from FPS rankings');assert.equal(report.isolatedBrowser,true,'Use a fresh browser for each case');if(reports.length){if(report.browser)assert.equal(report.browser,reports[0].browser);assert.deepEqual(report.viewport,reports[0].viewport);assert.equal(report.durationSeconds,reports[0].durationSeconds);assert.equal(report.warmupSeconds,reports[0].warmupSeconds);}reports.push(report);}
const results=reports.flatMap(r=>r.results),attemptFailures=reports.flatMap((r,i)=>(r.failures??[]).map(f=>({...f,source:sources[i]}))),failures=[],artifactFailures=[],keys=new Set();
for(const failed of attemptFailures){
 let recovered;
 const log=await readFile(resolve(failed.source,failed.directory,'run.log'),'utf8');
 for(const line of log.split('\n'))if(line.startsWith('{"game":')){
  try{const row=JSON.parse(line);validateAuditView(row,row.game==='arcade'&&row.profile!=='common'?(row.scenario==='route'?'approach':'combat'):null);assert.equal(row.failed,false);assert.deepEqual(row.errors,[]);assert.ok(Number.isFinite(row.metrics.fps)&&row.metrics.frames>0);assert.equal(Object.values(row.cameraModes).reduce((a,b)=>a+b,0),row.metrics.frames);recovered=row;}catch{}
 }
 if(recovered){recovered.captureError='Case ended after complete validated metrics; original exit '+failed.exitCode;recovered.recoveredFrom=resolve(failed.source,failed.directory,'run.log');results.push(recovered);artifactFailures.push(failed);}
 else{if(log.includes('Private audit case exceeded 90 seconds'))failed.reason='90-second case deadline exceeded before a complete validated result';failures.push(failed);}
}
if(process.env.AUDIT_EXPECTED_CASES)assert.equal(results.length+failures.length,Number(process.env.AUDIT_EXPECTED_CASES),'Incomplete comparison matrix');
const profiles=['native','matched','common','high-dpr'],games=['arcade','naval','fishing'],scenes=['route','battle-stress','calm-2','vortex-fleet-5','turning-combat-3','sinking-2','shallows','open','deep','storm-crowd','kraken','leviathan'];
results.sort((a,b)=>profiles.indexOf(a.profile)-profiles.indexOf(b.profile)||games.indexOf(a.game)-games.indexOf(b.game)||a.act-b.act||scenes.indexOf(a.scenario)-scenes.indexOf(b.scenario)||Number(a.camera==='third')-Number(b.camera==='third'));
for(const row of results){const key=JSON.stringify([row.game,row.act,row.scenario,row.camera,row.profile,row.dpr]);assert.ok(!keys.has(key),'Duplicate case: '+key);keys.add(key);assert.equal(row.failed,false);assert.deepEqual(row.errors,[]);if(row.profile==='common'){assert.equal(row.context.crew,15,'Keep crew-count controls separate');if(row.context.movingCrew!==undefined)assert.equal(row.context.movingCrew,15,'Keep idle-pose controls separate');}assert.ok(!Object.values(row.diagnosticOverrides??{}).some(Boolean),'Keep diagnostic feature ablations separate from rankings');validateAuditView(row,row.game==='arcade'&&row.profile!=='common'?(row.scenario==='route'?'approach':'combat'):null);}
const report={started:reports[0].started,finished:reports.at(-1).finished,node:reports[0].node,browser:reports[0].browser,viewport:reports[0].viewport,durationSeconds:reports[0].durationSeconds,warmupSeconds:reports[0].warmupSeconds,sources,results,failures,artifactFailures,errors:[]};
await writeFile(resolve(output,'results.json'),JSON.stringify(report,null,2));
await writeFile(resolve(output,'report.html'),auditHtml(report));
const columns={game:r=>r.game,map:r=>r.map,scenario:r=>r.scenario,camera:r=>r.camera,profile:r=>r.profile,dpr:r=>r.dpr,fps:r=>r.metrics.fps,tick_p50_ms:r=>r.metrics.fullMs.p50,tick_p95_ms:r=>r.metrics.fullMs.p95,tick_p99_ms:r=>r.metrics.fullMs.p99,frame_interval_p95_ms:r=>r.metrics.intervalMs.p95,render_p95_ms:r=>r.metrics.renderMs.p95,pick_p95_ms:r=>r.metrics.pickMs?.p95,gpu_p50_ms:r=>r.metrics.gpuMs?.p50,readbacks_per_frame:r=>r.metrics.readbacksPerFrame,readback_MiB_s:r=>r.metrics.readbackMiBPerSecond,server_tick_p99_ms:r=>r.server.tickMs.p99,snapshot_encode_p95_ms:r=>r.server.encodeMs.p95,simulation_clock_ratio:r=>r.server.clockRatio,sse_KiB_s:r=>r.server.sseKiBPerSecond,heap_MiB:r=>r.jsHeapMiB,surface_worker:r=>r.surfaceWorker,input_p95_ms:r=>r.inputMs?.p95,receive_p95_ms:r=>r.receiveMs?.p95,worker_raster_jobs:r=>r.workerJobs,raster_jobs:r=>r.rasters,crew_rasters:r=>r.crewRasters,pending_rasters_max:r=>r.maxPending,p45_entries_mean:r=>r.meanWork?.drawEntries,p45_visible_crew_mean:r=>r.meanWork?.visibleCrew,terrain_count:r=>r.context.terrain,shots_at_end:r=>r.context.shots,effects_at_end:r=>r.context.effects,native_crew_raster_size:r=>r.context.rasterSize,third_instances_at_end:r=>r.perspective?.submittedInstances};
const csv=value=>'"'+String(value??'').replaceAll('"','""')+'"';
await writeFile(resolve(output,'results.csv'),[Object.keys(columns).map(csv).join(','),...results.map(r=>Object.values(columns).map(fn=>csv(fn(r))).join(','))].join('\n')+'\n');
await writeFile(resolve(output,'failures.json'),JSON.stringify(failures,null,2));
const fmt=value=>Number.isFinite(value)?value.toFixed(1):'—';
let markdown='';
for(const profile of ['native','matched','common','high-dpr']){
 markdown+=`\n### ${profile}\n\n| Mod | Map / habitat | Scenario | View | FPS | Tick p50 / p95 / p99 ms | Render p95 ms | Aim/pick p95 ms | Readbacks/frame | Server tick p99 ms | Sim clock × |\n|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|\n`;
 for(const r of results.filter(r=>r.profile===profile)){const m=r.metrics;markdown+=`| ${r.game} | ${r.map} | ${r.scenario} | ${r.camera} | ${fmt(m.fps)} | ${[m.fullMs.p50,m.fullMs.p95,m.fullMs.p99].map(fmt).join(' / ')} | ${fmt(m.renderMs.p95)} | ${fmt(m.pickMs?.p95)} | ${m.readbacksPerFrame.toFixed(2)} | ${fmt(r.server.tickMs.p99)} | ${r.server.clockRatio.toFixed(2)} |\n`;}
}
if(failures.length){markdown+='\n### Incomplete cases — no FPS assigned\n\n| Mod | Act | Scenario | Camera | Profile | Exit | Reason |\n|---|---:|---|---|---|---:|---|\n';for(const f of failures)markdown+=`| ${f.game} | ${f.act+1} | ${f.scene} | ${f.camera} | ${f.profile} | ${f.exitCode} | ${f.reason.replaceAll('|','/').replaceAll('\n',' ')} |\n`;}
await writeFile(resolve(output,'tables.md'),markdown);
console.log(JSON.stringify({measured:results.length,incomplete:failures.length,workers:results.filter(r=>r.surfaceWorker).length,errors:report.errors.length,output}));
