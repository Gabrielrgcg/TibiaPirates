import {performance} from 'node:perf_hooks';
import {BountyCampaign} from '../src/bounty-campaign.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
import {SnapshotEncoder} from '../src/snapshot-codec.mjs';
import {arcadeWeather} from '../src/arcade-rules.mjs';

const index=process.argv.includes('--final-crew')?5:3;
const percentile=(values,p)=>{const sorted=[...values].sort((a,b)=>a-b);return Number(sorted[Math.min(sorted.length-1,Math.floor(sorted.length*p))].toFixed(3));};
const stats=values=>({p50:percentile(values,.5),p99:percentile(values,.99),max:percentile(values,1)});
const store=new BountyStore();
try{
  for(let i=0;i<6;i++)store.clear('benchmark',i,'standard');
  const world=new BountyCampaign({store,index}),encoder=new SnapshotEncoder();world.join('p',{profileId:'benchmark'});
  world.campaignPhase='combat';world.time=world.combatStarted=180;world.environment.time=180;
  world.weather=world.environment.effects=arcadeWeather(1,world.actIndex);world.natureCall.random=()=>.7;
  Object.assign(world.ships[0],{x:610,y:96,heading:.9});
  // Private stress fixture: retain the damaged-deck repair workload after an ordinary ship would sink.
  for(const ship of world.ships){ship.hp=ship.maxHp=1e7;for(const c of ship.components)c.hp=c.maxHp=1e7;}
  for(const actor of world.crew)actor.hp=actor.maxHp=1e7;
  console.log(JSON.stringify({node:process.version,act:world.act.id,fixture:'120 simulation seconds; deterministic Kraken calls; raised HP; 30Hz physics and 15Hz snapshot encoding. No browser, external server, persistent ledger or capacity guarantee.'}));
  let ticks=[],snapshots=[],bytes=0;
  for(let n=0;n<3600;n++){
    let start=performance.now();world.step(1/30);ticks.push(performance.now()-start);
    if(n%2===1){start=performance.now();bytes=encoder.encode(world.snapshot()).data.length;snapshots.push(performance.now()-start);}
    if(n%900===899){
      console.log(JSON.stringify({combatSeconds:(n+1)/30,tickMs:stats(ticks),snapshotMs:stats(snapshots),lastPacketBytes:bytes,
        creatures:world.creatures.length,deckHoles:world.ships.map(s=>s.deckHoles.length),rssMiB:Number((process.memoryUsage().rss/2**20).toFixed(1))}));
      ticks=[];snapshots=[];
    }
  }
}finally{store.close();}
