import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {generateBountyMap} from '../src/bounty-map.mjs';
import {BountyCampaign} from '../src/bounty-campaign.mjs';
import {BountyStore} from '../src/bounty-store.mjs';

const output=resolve(process.argv[2]??'build/arcade-seas-benchmark');await mkdir(output,{recursive:true});
const percentile=(values,p)=>{values.sort((a,b)=>a-b);return Number(values[Math.min(values.length-1,Math.floor(values.length*p))].toFixed(3));};
const store=new BountyStore(),results=[];
try{
  for(let index=0;index<6;index++){
    const generation=[];let map;
    for(let seed=0;seed<100;seed++){const start=performance.now();map=generateBountyMap({index,seed,difficulty:'nightmare'});generation.push(performance.now()-start);}
    const world=new BountyCampaign({store,index,difficulty:'nightmare'});world.join('benchmark',{profileId:'benchmark'});world.campaignPhase='approach';
    const ticks=[];for(let i=0;i<210;i++){const start=performance.now();world.step(1/30);if(i>=30)ticks.push(performance.now()-start);}
    results.push({act:index+1,sea:map.sea.name,pieces:map.islands.length,moving:map.islands.filter(o=>o.kind==='iceberg').length,metadataBytes:Buffer.byteLength(JSON.stringify(map)),generationMs:{p50:percentile(generation,.5),p99:percentile(generation,.99)},tickMs:{p50:percentile(ticks,.5),p99:percentile(ticks,.99)},rssMiB:Number((process.memoryUsage().rss/1048576).toFixed(1)),heapMiB:Number((process.memoryUsage().heapUsed/1048576).toFixed(1))});
  }
}finally{store.close();}
const report={scope:'Isolated in-memory Nightmare campaign worlds; 100 seeded generations and 180 warmed physics ticks per act. Process RSS/heap include shared models and caches; no browser FPS or causal speedup claim.',results};
await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
