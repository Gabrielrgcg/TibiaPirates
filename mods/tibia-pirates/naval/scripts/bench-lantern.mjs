import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {loadLanternMainland} from '../src/lantern/map.mjs';
import {createLanternServer} from '../lantern-server.mjs';
import {OBJECTIVES} from '../src/lantern/catalog.mjs';
import {SnapshotEncoder,prepareSnapshot,snapshotEvent} from '../src/snapshot-codec.mjs';
import {fragmentSnapshot} from '../src/lantern/snapshot-fragments.mjs';

const output=resolve('build/lantern-review');mkdirSync(output,{recursive:true});
const before=process.memoryUsage().rss,app=createLanternServer({mainland:loadLanternMainland({directory:process.env.LANTERN_MAP_DIRECTORY}),autoTick:false});
const quantile=(xs,q)=>[...xs].sort((a,b)=>a-b)[Math.min(xs.length-1,Math.floor(xs.length*q))];
const report={scope:'Standalone authoritative world, private mainland collision, ten humans/two ships. Excludes browser and other TibiaCamp services.',samples:180};
try{
 for(let i=0;i<10;i++){
  const id='captain-'+i;
  for(const objective of OBJECTIVES.filter(o=>['rookgaard','crossing'].includes(o.chapter)))app.store.complete(id,objective.id);
  const actor=app.world.join(id,{profileId:id,...(i>1?{crew:'captain-'+(i%2)}:{})});if(!actor)throw Error('Could not allocate the ten-captain fixture.');
  const city=app.atlas.cities[1+i%5];app.world.place(actor,city.point);
 }
 let sequence=0;
 for(const stage of ['exploration','route-planning','ghost-encounter']){
  if(stage==='route-planning')for(const actor of app.world.crew.filter(a=>!a.bot)){const point=app.world.point(actor),city=app.atlas.cities.slice(1).sort((a,b)=>Math.hypot(a.point.x-point.x,a.point.y-point.y)-Math.hypot(b.point.x-point.x,b.point.y-point.y))[0],goal=app.atlas.sites.find(s=>s.id===city.id+'-clue'),support=app.world.land.support(goal);app.world.input(actor.playerId,{landTarget:{x:goal.x,y:goal.y,surfaceId:support.id}},++sequence);}
  if(stage==='ghost-encounter')app.world.startGhost();
  const ticks=[],snapshots=[],encoders=Array.from({length:10},()=>new SnapshotEncoder());let bytes=0,wireBytes=0;
  for(let n=0;n<report.samples;n++){
   for(const actor of app.world.crew.filter(a=>!a.bot))app.world.input(actor.playerId,{},++sequence);
   let at=performance.now();app.world.step(1/30);ticks.push(performance.now()-at);
   if(n%3===0){at=performance.now();for(let i=0;i<10;i++){const state=app.snapshotFor('captain-'+i);bytes=Math.max(bytes,Buffer.byteLength(JSON.stringify(state)));for(const part of fragmentSnapshot(snapshotEvent(encoders[i].encode(prepareSnapshot(state))),n+1))wireBytes=Math.max(wireBytes,Buffer.byteLength(part));}snapshots.push(performance.now()-at);}
  }
  report[stage]={tickP50Ms:quantile(ticks,.5),tickP99Ms:quantile(ticks,.99),tenSnapshotsP50Ms:quantile(snapshots,.5),tenSnapshotsP99Ms:quantile(snapshots,.99),largestSnapshotBytes:bytes,largestWireEventBytes:wireBytes,rssMiB:process.memoryUsage().rss/1048576};
  for(const actor of app.world.crew.filter(a=>!a.bot))app.world.input(actor.playerId,{cancelWalk:true},++sequence);
 }
 report.additionalRssMiB=(process.memoryUsage().rss-before)/1048576;report.collisionBytes=app.atlas.bytes.length;console.log(JSON.stringify(report,null,2));
}finally{await app.close();writeFileSync(resolve(output,'performance.json'),JSON.stringify(report,null,2));}
