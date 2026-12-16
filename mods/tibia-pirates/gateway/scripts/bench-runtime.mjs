import {performance} from 'node:perf_hooks';
import {mkdir,writeFile} from 'node:fs/promises';import {resolve} from 'node:path';
import {ShipWarsMatch} from '../../naval/src/simulation.mjs';
import {FishingCompetition} from '../../fishing/src/competition.mjs';
import {BountyCampaign} from '../../naval/src/bounty-campaign.mjs';
import {BountyStore} from '../../naval/src/bounty-store.mjs';
import {HEROES} from '../../naval/src/heroes.mjs';
const ledger=new BountyStore();for(let i=0;i<5;i++)ledger.clear('benchmark',i,'standard');
const pvp=new ShipWarsMatch({crewSize:5,bots:false});
const fishing=new FishingCompetition({crewSize:5,teams:['azure','coral','fleet-2','fleet-3','fleet-4']});
const arcade=new BountyCampaign({store:ledger,index:5});
for(const [world,prefix]of [[pvp,'pvp'],[fishing,'fish']])for(const actor of [...world.crew])world.join(prefix+actor.id,{team:actor.team,role:actor.role,heroId:HEROES[world.crew.indexOf(actor)%HEROES.length].id,heroUnlocks:[HEROES[world.crew.indexOf(actor)%HEROES.length].id]});
fishing.start();arcade.join('hunter',{profileId:'benchmark',heroId:'adventurer'});arcade.campaignPhase='combat';arcade.combatStarted=0;
const sternNets=process.env.PIRATES_BENCH_STERN_NETS==='1';
if(sternNets)for(const ship of fishing.ships)fishing.sternNets.deploy(ship);
let fishingSnapshotBytes=0;
const worlds={pvp,fishing,arcade},samples=Object.fromEntries(Object.keys(worlds).map(name=>[name,[]]));let peakRss=0;
try{
  for(let tick=0;tick<300;tick++){
    for(const [name,world]of Object.entries(worlds)){
      const start=performance.now();world.step(1/30);if(tick%2===0){const snapshot=JSON.stringify(world.snapshot());if(name==='fishing')fishingSnapshotBytes=Math.max(fishingSnapshotBytes,Buffer.byteLength(snapshot));}
      if(tick>=60)samples[name].push(performance.now()-start);
    }
    peakRss=Math.max(peakRss,process.memoryUsage().rss);if(tick%10===0)await new Promise(resolve=>setImmediate(resolve));
  }
  const quantile=(values,q)=>[...values].sort((a,b)=>a-b)[Math.floor((values.length-1)*q)];
  const report={node:process.version,fixture:'one 5v5 PvP, one 25-player fishing competition, one final-act Arcade; snapshots at 15 Hz; 60 warmup + 240 measured ticks',sternNets,fishingSnapshotBytes,deployedNets:fishing.ships.filter(s=>s.sternNet.phase==='deployed').length,peakRssMiB:peakRss/1024**2,
    milliseconds:Object.fromEntries(Object.entries(samples).map(([name,values])=>[name,{p50:quantile(values,.5),p95:quantile(values,.95),p99:quantile(values,.99)}]))};
  const output=resolve(process.env.PIRATES_BENCH_OUTPUT??'build/pirates-runtime');await mkdir(output,{recursive:true});await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{ledger.close();}
