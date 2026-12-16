import {spawn} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const folder=resolve(process.argv[2]??'build/ship-updates/comparison'),reference=resolve(process.env.SHIP_UPDATE_REFERENCE??'build/ship-updates/reference');await mkdir(folder,{recursive:true});
const runs=[];
for(let trial=0;trial<3;trial++)for(const variant of trial%2?['after','before']:['before','after']){
 const output=resolve(folder,`${trial}-${variant}`),log=[];
 await new Promise((ok,fail)=>{const child=spawn(process.execPath,['--expose-gc','mods/tibia-pirates/naval/scripts/bench-ship-updates.mjs',output],{windowsHide:true,env:{...process.env,SHIP_UPDATE_REFERENCE:variant==='before'?reference:''},stdio:['ignore','pipe','pipe']});const timer=setTimeout(()=>{child.kill();fail(Error('CPU benchmark exceeded five minutes'));},300000);for(const stream of [child.stdout,child.stderr])stream.on('data',chunk=>log.push(chunk.toString()));child.on('error',fail);child.on('exit',code=>{clearTimeout(timer);code===0?ok():fail(Error('Benchmark exit '+code));});});
 await writeFile(resolve(folder,`${trial}-${variant}.log`),log.join(''));runs.push({trial,variant,...JSON.parse(await readFile(resolve(output,'results.json'),'utf8'))});console.log(`Completed trial ${trial+1}/3 ${variant}`);
}
const median=values=>values.toSorted((a,b)=>a-b)[Math.floor(values.length/2)],summary=[];
for(const item of runs[0].reports){
 const matches=variant=>runs.filter(r=>r.variant===variant).map(r=>r.reports.find(i=>i.id===item.id));const before=matches('before'),after=matches('after');
 assert.ok([...before,...after].every(r=>r.outcomeHash===before[0].outcomeHash),'Authoritative outcomes changed for '+item.id);
 const row={id:item.id,stressOnly:item.stressOnly};for(const metric of ['snapshotMs','preparationMs','encodingMs','tickMs']){
  if(!before[0][metric])continue;const b=median(before.map(r=>r[metric].p50)),a=median(after.map(r=>r[metric].p50));row[metric]={beforeP50:b,afterP50:a,reduction:1-a/b,beforeP95:median(before.map(r=>r[metric].p95)),afterP95:median(after.map(r=>r[metric].p95))};
 }row.keyframeBytes=after[0].keyframeBytes;row.exceeds24KiB=row.keyframeBytes>24*1024;summary.push(row);
}
await writeFile(resolve(folder,'summary.json'),JSON.stringify({runs,summary},null,2));
await writeFile(resolve(folder,'summary.csv'),'case,metric,before_p50_ms,after_p50_ms,reduction,before_p95_ms,after_p95_ms\n'+summary.flatMap(r=>['snapshotMs','preparationMs','encodingMs','tickMs'].filter(m=>r[m]).map(m=>`${r.id},${m},${r[m].beforeP50},${r[m].afterP50},${r[m].reduction},${r[m].beforeP95},${r[m].afterP95}`)).join('\n'));
console.log(JSON.stringify(summary));
