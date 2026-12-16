import assert from 'node:assert/strict';
import { SnapshotEncoder,SnapshotDecoder,snapshotEvent } from '../src/snapshot-codec.mjs';
import { createPerformanceScenario,percentiles } from './performance-scenarios.mjs';
import { FishingExpedition } from '../../fishing/src/simulation.mjs';

const reports=[];
for(const game of ['ship-wars','fishing']) {
  const fixture=game==='ship-wars'?createPerformanceScenario('storm-3'):null;
  const world=fixture?.world??new FishingExpedition({seed:42});
  if(game==='fishing'){world.join('bench',{heroId:'adventurer'});world.start();}
  const encoder=new SnapshotEncoder(),decoder=new SnapshotDecoder(),fullTimes=[],deltaTimes=[];
  let fullBytes=0,wireBytes=0,keyframes=0;
  for(let i=0;i<210;i++){
    fixture?.prepare();world.step(1/30);
    const state=world.snapshot(),begin=performance.now(),full=JSON.stringify(state),serialized=performance.now(),packet=encoder.encode(state),encoded=performance.now();
    assert.deepEqual(decoder.receive(packet.event,JSON.parse(packet.data)),JSON.parse(full));
    if(i>=30){fullTimes.push(serialized-begin);deltaTimes.push(encoded-serialized);fullBytes+=Buffer.byteLength(`event: snapshot\ndata: ${full}\n\n`);wireBytes+=Buffer.byteLength(snapshotEvent(packet));if(packet.event==='snapshot-keyframe')keyframes++;}
  }
  reports.push({game,samples:180,tickRate:30,fullSerializationMs:percentiles(fullTimes),deltaEncodeMs:percentiles(deltaTimes),
    fullBytes,wireBytes,reduction:1-wireBytes/fullBytes,keyframes,fullBytesPerSecond:fullBytes/6,wireBytesPerSecond:wireBytes/6,
    fanout:game==='ship-wars'?15:5,estimatedAggregateBytesPerSecond:wireBytes/6*(game==='ship-wars'?15:5),rssMiB:process.memoryUsage().rss/1024**2});
}
console.log(JSON.stringify({node:process.version,reports,note:'Lossless codec measurements. Aggregate bandwidth is arithmetic, not a live server capacity claim.'},null,2));
