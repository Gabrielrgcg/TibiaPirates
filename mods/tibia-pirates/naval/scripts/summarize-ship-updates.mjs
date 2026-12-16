import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const folder=resolve(process.argv[2]??'build/ship-updates');
const median=values=>values.toSorted((a,b)=>a-b)[Math.floor(values.length/2)];
const rows=[],checks=[];
for(const run of ['final-third','final-p45-buffers','final-articulation-damage','final-stress25','final-control-retake']){
 const report=JSON.parse(await readFile(resolve(folder,run,'results.json'),'utf8'));assert.deepEqual(report.errors,[],run+' contains errors');
 const groups=new Map();for(const r of report.reports){const key=[r.length??29,r.width??11,r.count,r.camera,r.motion].join(':');if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r);}
 for(const [key,values]of groups){const before=values.filter(r=>r.variant==='before'),after=values.filter(r=>r.variant==='after');assert.equal(before.length,3);assert.equal(after.length,3);
  const row={run,key};for(const metric of ['cpuP50','cpuP95','cpuP99','intervalP95','geometryP50']){row[metric]={before:median(before.map(r=>r[metric])),after:median(after.map(r=>r[metric]))};row[metric].reduction=1-row[metric].after/row[metric].before;}
  row.cpuPass=row.cpuP95.after<=row.cpuP95.before*1.05;row.intervalPass=row.intervalP95.after<=row.intervalP95.before*1.05;rows.push(row);
 }
 checks.push({run,pickingChecks:report.pickChecks?.length??0});
}
const cpu=JSON.parse(await readFile(resolve(folder,'cpu-final/summary.json'),'utf8'));
for(const id of ['29x11-3','25x13-3'])assert.ok(cpu.summary.find(r=>r.id===id).preparationMs.reduction>=.2,'Snapshot preparation target failed: '+id);
for(const row of rows)assert.ok(row.cpuPass,'Frame CPU regression: '+row.key);
for(const row of rows.filter(r=>r.key.endsWith(':3:third:turning')))assert.ok(row.geometryP50.reduction>=.2,'Geometry CPU target failed: '+row.key);
const retake=rows.find(r=>r.run==='final-control-retake');assert.ok(retake.cpuPass&&retake.intervalPass,'Final stationary control regressed');
const report={rows,checks,cpuSummary:cpu.summary,note:'Original stationary interval outlier is retained alongside the final narrow retake. CPU and observed callback intervals are reported separately. No display-FPS or production-capacity claim.'};
await writeFile(resolve(folder,'accepted-comparison.json'),JSON.stringify(report,null,2));
await writeFile(resolve(folder,'accepted-comparison.csv'),'run,case,metric,before_ms,after_ms,reduction\n'+rows.flatMap(r=>['cpuP50','cpuP95','cpuP99','intervalP95','geometryP50'].map(m=>`${r.run},${r.key},${m},${r[m].before},${r[m].after},${r[m].reduction}`)).join('\n'));
console.log(JSON.stringify(rows));
