import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync,existsSync} from 'node:fs';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';

const folder=resolve(process.argv[2]??'build/repair-optimization'),root=resolve('mods/tibia-pirates');
await mkdir(folder,{recursive:true});
if(!process.argv.includes('--child')){
 const rows=[];
 for(let trial=0;trial<3;trial++)for(const variant of trial%2?['after','before']:['before','after']){
  console.log(`trial ${trial+1}: ${variant}`);
  const result=JSON.parse(execFileSync(process.execPath,[fileURLToPath(import.meta.url),folder,'--child'],{env:{...process.env,REPAIR_VARIANT:variant},encoding:'utf8',timeout:240000,maxBuffer:8*1024*1024}));
  rows.push({trial,variant,...result});await writeFile(resolve(folder,'server-comparison.json'),JSON.stringify(rows,null,2));
 }
 for(const trial of [0,1,2]){
  const pair=rows.filter(r=>r.trial===trial);
  assert.deepEqual(pair[0].outcomes,pair[1].outcomes,'behavior-preserving repairs, routes and combat outcomes must match');
 }
 console.log('All paired outcome hashes match.');process.exit();
}
if(process.env.REPAIR_VARIANT==='before')registerHooks({load(url,context,next){
 if(url.startsWith('file:')){const path=fileURLToPath(url);if(path.startsWith(root+sep)&&path.endsWith('.mjs')){
  const old=resolve(folder,'reference',relative(root,path));if(existsSync(old))return {format:'module',source:readFileSync(old,'utf8'),shortCircuit:true};
 }}return next(url,context);
}});
const {BountyCampaign}=await import('../src/bounty-campaign.mjs'),{BountyStore}=await import('../src/bounty-store.mjs');
const {ShipWarsMatch,shipObjects}=await import('../src/simulation.mjs'),{constructionHull}=await import('../src/ship-construction.mjs');
const {repairSites}=await import('../src/repair-targets.mjs'),{hydrateSnapshot,prepareSnapshot}=await import('../src/snapshot-codec.mjs');
const {planDeckPath,deckGoal}=await import('../src/navigation.mjs');
const {navigationStats}=await import('../src/planning-metrics.mjs');
const {repairPlacementStats}=await import('../src/repair-targets.mjs');
const profile=JSON.parse(await readFile(resolve(process.env.REPAIR_FIXTURE??'build/act6-boss/player-boat-fixture.json')));
const state=hydrateSnapshot(JSON.parse(await readFile(resolve(process.env.REPAIR_STATE??'build/act6-boss/verified-fight/fight-2.json'))));
const pct=(a,p)=>a.toSorted((a,b)=>a-b)[Math.min(a.length-1,Math.floor(a.length*p))];
const stats=a=>({p50:pct(a,.5),p95:pct(a,.95),p99:pct(a,.99),max:Math.max(...a)});
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])):value;
const hash=value=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const outcomes={},queries=[],ticks=[],snapshots=[],combined=[],plans=[];
let randomSeed=20;Math.random=()=>{randomSeed^=randomSeed<<13;randomSeed^=randomSeed>>>17;randomSeed^=randomSeed<<5;return (randomSeed>>>0)/4294967296;};
const store=new BountyStore();
try{
 const w=new BountyCampaign({store,index:5,difficulty:'story',seed:20,profile});w.botPlanningQuota=process.env.REPAIR_VARIANT==='budget'?256:0;w.campaignPhase='combat';w.time=state.time;w.combatStarted=0;
 for(const s of w.ships){
  const source=state.ships.find(v=>v.team===s.team),conditions=new Map(source.components.map(c=>[c.id,c]));
  for(const c of s.components)Object.assign(c,conditions.get(c.id));
  for(const key of ['x','y','heading','vx','vy','turnRate','hp','maxHp','deckHoles','deckRevision','damageRevision','repairRevision'])if(source[key]!==undefined)s[key]=structuredClone(source[key]);
 }
 const repairOut=[];
 for(const s of w.ships){
  const times=[];
  for(let n=0;n<90;n++){s.hp-=.001;s.damageRevision++;const at=performance.now(),sites=repairSites(s);if(n>=30)times.push(performance.now()-at);repairOut.push(sites);}
  queries.push({team:s.team,parts:s.layout.structures.length,components:s.components.length,ms:stats(times),placements:repairPlacementStats?.(s)});
 }
 outcomes.repairs=hash(repairOut);
 const history=[];
 for(let n=0;n<360;n++){
  const at=performance.now();w.step(1/30);const step=performance.now()-at;let snapshot=0;
  if(n%2===0){const start=performance.now();prepareSnapshot(w.snapshot({immutableMetadata:true}));snapshot=performance.now()-start;}
  if(n>=60){ticks.push(step);combined.push(step+snapshot);if(n%2===0)snapshots.push(snapshot);}
  history.push({time:w.time,ships:w.ships.map(s=>({hp:s.hp,supplies:s.supplies,x:s.x,y:s.y,heading:s.heading,holes:s.deckHoles,components:s.components.map(c=>[c.id,c.hp,c.destroyed])})),crew:w.crew.map(a=>({id:a.id,local:a.local,hp:a.hp,stationId:a.stationId,repair:a.repair,task:a.botTask,path:a.path})),score:w.score});
 }
 outcomes.fight=hash(history);
 await writeFile(resolve(folder,`${process.env.REPAIR_VARIANT}-outcomes.json`),JSON.stringify(history));
 // Separate maximum-size two-floor stress fixture, without altering construction limits.
 for(const mode of ['open','two-deck']){
  const hull=constructionHull(29,11,mode),world=new ShipWarsMatch({bots:false,shipLoadouts:{azure:{layout:{version:2,...hull,fittings:[]}}}}),s=world.ships[0];
  for(const c of s.components)c.hp=Math.max(0,c.maxHp-5);s.damageRevision++;
  const times=[],values=[];
  for(let n=0;n<90;n++){s.hp-=.001;s.damageRevision++;const at=performance.now();values.push(repairSites(s));if(n>=30)times.push(performance.now()-at);}
  outcomes[mode]=hash(values);queries.push({case:`29x11-${mode}`,ms:stats(times),placements:repairPlacementStats?.(s)});
  const objects=shipObjects(s),start={x:0,y:1,z:.85},goal=deckGoal({x:7,y:1,z:mode==='two-deck'?4:.85},objects,s);
  const at=performance.now(),path=planDeckPath(start,goal,objects,s);plans.push({case:mode,ms:performance.now()-at,metrics:navigationStats(objects),waypoints:path.length});
  outcomes[`${mode}Path`]=hash(path);
 }
 console.log(JSON.stringify({queries,tick:stats(ticks),snapshot:stats(snapshots),combined:stats(combined),plans,outcomes}));
}finally{store.close();}
