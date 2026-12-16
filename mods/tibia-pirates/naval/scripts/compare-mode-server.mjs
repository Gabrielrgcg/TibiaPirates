import {registerHooks} from 'node:module';
import {readFileSync,existsSync} from 'node:fs';
import {writeFile,mkdir} from 'node:fs/promises';
import {resolve,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';

const folder=resolve(process.argv[2]??'build/mode-performance'),root=resolve('mods/tibia-pirates');await mkdir(folder,{recursive:true});
if(!process.argv.includes('--child')){
 const rows=[];for(let trial=0;trial<3;trial++)for(const variant of trial%2?['after','before']:['before','after']){
  const output=JSON.parse(execFileSync(process.execPath,[fileURLToPath(import.meta.url),folder,'--child'],{env:{...process.env,MODE_SERVER_REFERENCE:variant==='before'?resolve(folder,'reference'):''},encoding:'utf8'}));
  for(const row of output)rows.push({trial,variant,...row});
 }
 await writeFile(resolve(folder,'server.json'),JSON.stringify(rows,null,2));console.log(JSON.stringify(rows));process.exit();
}
const ref=process.env.MODE_SERVER_REFERENCE;
if(ref)registerHooks({load(url,context,next){if(url.startsWith('file:')){const path=fileURLToPath(url);if(path.startsWith(root+sep)&&path.endsWith('.mjs')){const old=resolve(ref,relative(root,path));if(existsSync(old))return {format:'module',source:readFileSync(old,'utf8'),shortCircuit:true};}}return next(url,context);}});
const {ShipWarsMatch}=await import('../src/simulation.mjs'),{FishingExpedition}=await import('../../fishing/src/simulation.mjs'),{BountyCampaign}=await import('../src/bounty-campaign.mjs'),{prepareSnapshot}=await import('../src/snapshot-codec.mjs');
const pct=(values,p)=>values.toSorted((a,b)=>a-b)[Math.floor(values.length*p)],rows=[];
for(const name of ['naval','fishing','arcade','final']){
 const world=name==='naval'?new ShipWarsMatch({seed:42,bots:false}):name==='fishing'?new FishingExpedition({seed:42,bots:false}):new BountyCampaign({seed:42,index:name==='final'?5:0});
 if(name==='fishing'){world.join('fixture');world.start();}if(['arcade','final'].includes(name))world.campaignPhase='approach';
 const ticks=[],snapshots=[],prepared=[],loops=[];let bytes=0;
 for(let i=0;i<360;i++){
  const loopStart=performance.now();let at=loopStart;world.step(1/30);const tick=performance.now()-at;
  at=performance.now();const state=world.snapshot({immutableMetadata:true}),snapshot=performance.now()-at;
  at=performance.now();const p=prepareSnapshot(state),prep=performance.now()-at;bytes=Buffer.byteLength(p.json);
  if(i>=60){ticks.push(tick);snapshots.push(snapshot);prepared.push(prep);loops.push(performance.now()-loopStart);}
 }
 rows.push({name,seed:42,warmup:60,ticks:300,creatures:world.creatures.length,islands:world.map.islands?.length??0,tickP50:pct(ticks,.5),tickP95:pct(ticks,.95),tickP99:pct(ticks,.99),loopP50:pct(loops,.5),loopP95:pct(loops,.95),loopP99:pct(loops,.99),snapshotP50:pct(snapshots,.5),preparationP50:pct(prepared,.5),snapshotBytes:bytes});
}
console.log(JSON.stringify(rows));
