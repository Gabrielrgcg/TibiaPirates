import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {ShipWarsMatch,shipObjects} from '../src/simulation.mjs';
import {constructionHull} from '../src/ship-construction.mjs';
import {botPlanningState,botPlanningStats,advanceBotPlanning} from '../src/bot-planning.mjs';
import {planDeckPath} from '../src/navigation.mjs';
import {prepareSnapshot} from '../src/snapshot-codec.mjs';
import {navigationStats} from '../src/planning-metrics.mjs';

const folder=resolve(process.argv[2]??'build/repair-optimization');await mkdir(folder,{recursive:true});
if(!process.argv.includes('--child')){
 const rows=[];
 for(let trial=0;trial<3;trial++)for(const quota of trial%2?[256,0]:[0,256]){
  console.log(`planning trial ${trial+1}, quota ${quota}`);
  const row=JSON.parse(execFileSync(process.execPath,[fileURLToPath(import.meta.url),folder,'--child',String(quota)],{encoding:'utf8',timeout:90000}));rows.push({trial,...row});
  await writeFile(resolve(folder,'planning-comparison.json'),JSON.stringify(rows,null,2));
 }
 process.exit();
}
const quota=Number(process.argv.at(-1)),hull=constructionHull(29,11,'two-deck');
const w=new ShipWarsMatch({bots:false,shipLoadouts:{azure:{layout:{version:2,...hull,fittings:[]}}}}),s=w.ships[0],a=w.crew.find(a=>a.team===s.team);
w.botPlanningQuota=quota;a.bot=true;a.local={x:0,y:1,z:.85};const start={...a.local},goal={x:7,y:1,z:4},samples=[];
let at=performance.now();w.setDestination(a,goal);samples.push(performance.now()-at);let assigned=botPlanningState(a)==='pending'?null:0;
const loops=[],snapshots=[];
for(let n=0;n<360;n++){
 at=performance.now();w.step(1/30);advanceBotPlanning(w);w.followPath(a,s,0);samples.push(performance.now()-at);
 let snapshot=0;if(n%2===0){at=performance.now();prepareSnapshot(w.snapshot({immutableMetadata:true}));snapshot=performance.now()-at;}
 if(assigned===null&&botPlanningState(a)!=='pending')assigned=n+1;
 if(n>=60){loops.push(samples.at(-1)+snapshot);if(n%2===0)snapshots.push(snapshot);}
}
assert.notEqual(assigned,null,'planning must eventually assign a route');
assert.deepEqual(a.path,planDeckPath(start,goal,shipObjects(s),s),'budgeted route must preserve synchronous path ties');
const pct=(a,p)=>a.toSorted((a,b)=>a-b)[Math.floor(a.length*p)];
console.log(JSON.stringify({quota,assignedTick:assigned,assignedSeconds:assigned/30,coldAndTickMax:Math.max(...samples),combinedP95:pct(loops,.95),snapshotP95:pct(snapshots,.95),scheduler:botPlanningStats(w),navigation:navigationStats(shipObjects(s))}));
