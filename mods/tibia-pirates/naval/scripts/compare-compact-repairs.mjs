import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const output=resolve(process.argv[2]??'build/pirates-compact-boss');await mkdir(output,{recursive:true});
if(!process.argv.includes('--child')){
 const trials=[];
 for(let trial=0;trial<3;trial++)for(const variant of trial%2?['after','before']:['before','after']){
  console.log(`repair trial ${trial+1}: ${variant}`);
  const result=JSON.parse(execFileSync(process.execPath,[fileURLToPath(import.meta.url),output,'--child'],{env:{...process.env,COMPACT_REPAIR_VARIANT:variant},encoding:'utf8',timeout:180000,maxBuffer:1024*1024}));
  trials.push({trial,variant,...result});await writeFile(resolve(output,'repair-comparison.json'),JSON.stringify(trials,null,2));
 }
 for(let trial=0;trial<3;trial++){const pair=trials.filter(t=>t.trial===trial);assert.deepEqual(pair[0].outcomes,pair[1].outcomes);}
 console.log('All paired repair and combat outcomes match.');process.exit();
}
if(process.env.COMPACT_REPAIR_VARIANT==='before')registerHooks({load(url,context,next){if(url.endsWith('/naval/src/repair-targets.mjs'))return {format:'module',source:readFileSync(resolve(output,'reference/repair-targets.mjs'),'utf8'),shortCircuit:true};return next(url,context);}});
const {BountyCampaign}=await import('../src/bounty-campaign.mjs'),{BountyStore}=await import('../src/bounty-store.mjs'),{repairSites}=await import('../src/repair-targets.mjs'),{constructionHull}=await import('../src/ship-construction.mjs');
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex'),pct=(a,p)=>a.toSorted((a,b)=>a-b)[Math.min(a.length-1,Math.floor(a.length*p))],stats=a=>({p50:pct(a,.5),p95:pct(a,.95),p99:pct(a,.99)});
const outcomes={},timings={};
for(const count of [0,10,300]){
 const ship={classId:'custom',layout:{version:2,...constructionHull(15,7,'two-deck')},hp:100,maxHp:100,components:Array.from({length:300},(_,i)=>({id:`p-${i}:cannon`,objectId:`p-${i}`,role:'cannon',x:i%7-3,y:0,z:.85,hp:i<count?50:100,maxHp:100}))};
 const samples=[],lists=[];
 for(let n=0;n<330;n++){if(count)ship.components[n%count].hp=1+n%80;const at=performance.now(),sites=repairSites(ship);if(n>=30)samples.push(performance.now()-at);if(n%30===0)lists.push(sites);}
 timings['damaged-'+count]=stats(samples);outcomes['damaged-'+count]=hash(lists);
}
let seed=42;Math.random=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return(seed>>>0)/4294967296;};
const store=new BountyStore();try{
 const w=new BountyCampaign({store,index:5,difficulty:'story',seed:20});w.campaignPhase='combat';w.time=60;w.combatStarted=0;
 Object.assign(w.ships[0],{x:610,y:96,heading:0});Object.assign(w.ships[1],{x:650,y:96,heading:0});
 for(const s of w.ships){s.hp-=100;for(let i=0;i<s.components.length;i+=5)s.components[i].hp=Math.max(1,s.components[i].maxHp-30);}
 const samples=[],history=[];
 for(let n=0;n<210;n++){const at=performance.now();w.step(1/30);if(n%2===0)w.snapshot({immutableMetadata:true});if(n>=30)samples.push(performance.now()-at);history.push(w.ships.map(s=>({hp:s.hp,supplies:s.supplies,x:s.x,y:s.y,heading:s.heading,holes:s.deckHoles,components:s.components.map(c=>[c.id,c.hp,c.destroyed])})));}
 timings.combat=stats(samples);outcomes.combat=hash(history);console.log(JSON.stringify({outcomes,timings,rss:process.memoryUsage().rss}));
}finally{store.close();}
