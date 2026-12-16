import {performance} from 'node:perf_hooks';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {personalSnapshot} from '../src/personal-spotting.mjs';
import {BountyCampaign} from '../src/bounty-campaign.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
import {starterBoat} from '../src/campaign-shipyard.mjs';

const pvp=new ShipWarsMatch({bots:false}),store=new BountyStore();
for(const a of [...pvp.crew]){const actor=pvp.join(a.id,{team:a.team,role:a.role});actor.loadout=a.role==='engineer'?{gold:0,items:['hammer','glasses']}:{gold:300,items:['pistol']};}
const profile={boat:{...starterBoat(),length:15,width:9},crew:[{heroId:'corsair',job:'helm'},{heroId:'marauder',job:'sails'},{heroId:'quartermaster',job:'repair'},{heroId:'buccaneer',job:'deckhand'}],unlocked:5,revision:0};
const campaign=new BountyCampaign({store,profile,index:5});campaign.join('p',{profileId:'bench'});campaign.campaignPhase='combat';
const samples={pvpTick:[],tenPersonalSnapshots:[],campaignCrewTick:[]};let peakRss=0,bytes=0;
const measure=(key,fn,tick)=>{const start=performance.now();fn();if(tick>=30)samples[key].push(performance.now()-start);};
try{
 for(let tick=0;tick<150;tick++){
  measure('pvpTick',()=>pvp.step(1/30),tick);
  if(tick%3===0)measure('tenPersonalSnapshots',()=>{const s=pvp.snapshot();for(const a of pvp.crew)bytes+=Buffer.byteLength(JSON.stringify(personalSnapshot(s,a.id)));},tick);
  measure('campaignCrewTick',()=>campaign.step(1/30),tick);
  peakRss=Math.max(peakRss,process.memoryUsage().rss);
  if(tick%10===0)await new Promise(r=>setImmediate(r));
 }
 const q=(a,n)=>[...a].sort((x,y)=>x-y)[Math.floor((a.length-1)*n)];
 const report={node:process.version,fixture:'5v5 with ten personal recipients at 10Hz; final-act campaign with four hired crew and 15x9 pointed hull; 30 warmup + 120 measured ticks',peakRssMiB:peakRss/1024**2,rawSnapshotBytes:bytes,milliseconds:Object.fromEntries(Object.entries(samples).map(([k,a])=>[k,{p50:q(a,.5),p95:q(a,.95),p99:q(a,.99)}]))};
 const folder=resolve(process.argv[2]??'build/polish-performance');await mkdir(folder,{recursive:true});await writeFile(resolve(folder,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{store.close();}
