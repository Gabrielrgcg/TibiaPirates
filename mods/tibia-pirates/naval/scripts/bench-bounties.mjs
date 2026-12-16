import {performance} from 'node:perf_hooks';
import {BountyCampaign} from '../src/bounty-campaign.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
import {arcadeWeather} from '../src/arcade-rules.mjs';
const store=new BountyStore();for(let i=0;i<6;i++)store.clear('benchmark',i,'standard');
const results=[];
try{
  for(const index of [0,5]){
    const world=new BountyCampaign({store,index});world.join('p',{profileId:'benchmark'});world.campaignPhase='combat';
    Object.assign(world.ships[0],{x:610,y:96,heading:.9});world.time=world.combatStarted=180;world.environment.time=180;
    world.weather=world.environment.effects=arcadeWeather(1,world.actIndex);world.natureCall.random=()=>.7;
    const samples=[];
    for(let n=0;n<420&&world.campaignPhase==='combat';n++){
      const start=performance.now();world.step(1/30);if(n>=120)samples.push(performance.now()-start);
    }
    samples.sort((a,b)=>a-b);const percentile=p=>Number((samples[Math.min(samples.length-1,Math.floor(samples.length*p))]??0).toFixed(3));
    results.push({act:world.act.id,samples:samples.length,phase:world.campaignPhase,deckCells:world.ships[1].layout.structures.filter(p=>p.kind==='deck').length,crew:world.crew.length,summons:world.creatures.filter(c=>c.summon).length,tickMs:{p50:percentile(.5),p95:percentile(.95),p99:percentile(.99)},rssMiB:Number((process.memoryUsage().rss/1024/1024).toFixed(1))});
  }
  console.log(JSON.stringify({node:process.version,fixture:'120 warm-up + up to 300 live 30Hz storm-combat ticks, seed 860, deterministic Kraken boss calls; fixture stops on actual outcome. Server-only opening-encounter measurement, not a browser/production guarantee.',results},null,2));
}finally{store.close();}
