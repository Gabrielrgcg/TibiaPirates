import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {existsSync} from 'node:fs';
import assert from 'node:assert/strict';

const folder=resolve(process.argv[2]??'build/mode-performance'),read=async name=>JSON.parse(await readFile(resolve(folder,name),'utf8'));
const median=values=>values.toSorted((a,b)=>a-b)[Math.floor(values.length/2)];
const broad=(await read('ablation-results.json')).results,paired=(await read('paired-results.json')).results,retake=(await read('drain-results.json')).results;
const names=new Set(retake.map(r=>r.name)),final=[...paired.filter(r=>!names.has(r.name)),...retake];
const metrics=['cpuP50','cpuP95','intervalP95','callbackHz','mainThreadMsPerFrame'];
const summarize=rows=>[...new Set(rows.map(r=>r.name))].map(name=>{
 const group=rows.filter(r=>r.name===name),result={name};for(const variant of new Set(group.map(r=>r.variant))){const selected=group.filter(r=>r.variant===variant);result[variant]={trials:selected.length};for(const key of metrics)if(selected.every(r=>r[key]!==undefined))result[variant][key]=median(selected.map(r=>r[key]));}return result;
});
const server=await read('server.json'),serverSummary=[...new Set(server.map(r=>r.name))].map(name=>{
 const row={name};for(const variant of ['before','after']){const group=server.filter(r=>r.name===name&&r.variant===variant);row[variant]={};for(const key of ['tickP50','tickP95','tickP99','loopP50','loopP95','loopP99','snapshotP50','preparationP50','snapshotBytes'])if(group.every(r=>r[key]!==undefined))row[variant][key]=median(group.map(r=>r[key]));}return row;
});
assert.ok(final.every(row=>row.work.surfaceWorker),'Final matrix lost a surface worker');
assert.ok(retake.every(row=>row.mainThreadMsPerFrame>0),'Whole-main-thread retake missing');
const comparison=summarize(final),walking=comparison.find(r=>r.name==='naval-walking');
assert.ok(walking.after.intervalP95<=walking.before.intervalP95*1.05,'Walking interval p95 regression');
assert.ok(walking.after.mainThreadMsPerFrame<walking.before.mainThreadMsPerFrame,'No whole-main-thread improvement');
const weatherRows=existsSync(resolve(folder,'weather-results.json'))?(await read('weather-results.json')).results:[];
assert.ok(weatherRows.every(row=>row.work.surfaceWorker),'Weather matrix lost a surface worker');
const weather=summarize(weatherRows);
const output={comparison,server:serverSummary,weather,exploratory:summarize(broad),limitations:['Renderer callbacks are not display FPS.','Vortex remains expensive during its rare active lifetime.','Sprite pose may trail current predicted placement by one GPU read and the next frame.','Intermediate and rejected runs are preserved separately.']};
await writeFile(resolve(folder,'summary.json'),JSON.stringify(output,null,2));
const lines=['lane,name,variant,metric,value'];for(const [lane,rows]of [['browser',comparison],['server',serverSummary],['weather',weather]])for(const row of rows)for(const variant of ['before','after'])for(const [metric,value]of Object.entries(row[variant]??{}))lines.push([lane,row.name,variant,metric,value].join(','));await writeFile(resolve(folder,'summary.csv'),lines.join('\n')+'\n');
console.log(JSON.stringify(output,null,2));
