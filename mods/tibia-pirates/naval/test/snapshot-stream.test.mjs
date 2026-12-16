import test from 'node:test';
import assert from 'node:assert/strict';
import { createShipWarsServer } from '../server.mjs';
import { createFishingServer } from '../../fishing/server.mjs';
import { SNAPSHOT_PROTOCOL,SnapshotDecoder } from '../src/snapshot-codec.mjs';
import { SseParser } from '../src/event-stream.mjs';
import {createPiratesGateway} from '../../gateway/server.mjs';

for(const mode of ['ship-wars','fishing'])test(`hosted ${mode} negotiates deltas, reconnect keyframes and legacy streams`,async()=>{
  const id='a'.repeat(32),ticket='b'.repeat(64),member=id=>({id,heroId:'adventurer',loadout:{gold:1000,items:[]},name:`Sailor ${id}`});
  const app=createPiratesGateway({store:{authorize:async()=>member(1),match:async()=>({id,mode,crewSize:1,status:'boarding',teams:[{id:'azure',members:[member(1)]},{id:'coral',members:[member(2)]}]})}});
  const address=await app.listen(0),base=`http://127.0.0.1:${address.port}/matches/${id}`;
  try{
    const session=await fetch(base+'/api/session',{method:'POST',headers:{Authorization:'Bearer '+ticket},body:'{}'}).then(r=>r.json());
    for(let attempt=0;attempt<2;attempt++){
      const stream=await packets(base,session.token,true),decoder=new SnapshotDecoder();
      assert.equal(stream[0].event,'snapshot-keyframe');assert.ok(stream.some(p=>p.event==='snapshot-delta'));
      for(const p of stream){const value=decoder.receive(p.event,p.value),state=mode==='fishing'?value.state:value;assert.equal(state.publicMatch,true);assert.ok(state.crew.some(c=>c.id===session.seatId));assert.ok(!JSON.stringify(p.value).includes(session.token));}
    }
    assert.ok((await packets(base,session.token,false,2)).every(p=>p.event==='snapshot'));
  }finally{await app.close();}
});

async function packets(base,token,delta,count=3) {
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),4000),seen=[];
  let reader;
  try {
    const response=await fetch(base+'/api/events',{signal:controller.signal,headers:{Authorization:'Bearer '+token,...(delta?{'X-Naval-Snapshots':SNAPSHOT_PROTOCOL}:{})}});
    assert.equal(response.status,200);reader=response.body.getReader();
    const decoder=new TextDecoder(),parser=new SseParser((event,data)=>seen.push({event,value:JSON.parse(data)}));
    while(seen.length<count){const {done,value}=await reader.read();if(done)break;parser.push(decoder.decode(value,{stream:true}));}
    return seen;
  }finally{clearTimeout(timer);await reader?.cancel().catch(()=>{});controller.abort();}
}

for(const game of ['ship-wars','fishing'])test(`${game} negotiates deltas, retains legacy streams and resynchronizes reconnects`,async()=>{
  const app=game==='fishing'?createFishingServer():createShipWarsServer({matchOptions:{bots:false}}),address=await app.listen(0,'127.0.0.1'),base=`http://127.0.0.1:${address.port}`;
  try{
    const session=await fetch(base+'/api/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({heroId:'adventurer'})}).then(r=>r.json());
    for(let attempt=0;attempt<2;attempt++){
      const stream=await packets(base,session.token,true),decoder=new SnapshotDecoder();
      assert.ok(stream.some(p=>p.event==='snapshot-keyframe'));
      assert.ok(stream.some(p=>p.event==='snapshot-delta'));
      for(const packet of stream){const state=decoder.receive(packet.event,packet.value);assert.ok((game==='fishing'?state.state:state).crew.some(a=>a.id===session.seatId));if(game==='fishing')assert.equal(state.room.captain,true);}
    }
    const legacy=await packets(base,session.token,false,2);assert.ok(legacy.every(p=>p.event==='snapshot'));
    if(game==='fishing'){
      const other=await fetch(base+'/api/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({heroId:'adventurer',roomCode:session.room.code})}).then(r=>r.json());
      const stream=await packets(base,other.token,true),decoder=new SnapshotDecoder();
      for(const packet of stream)assert.equal(decoder.receive(packet.event,packet.value).room.captain,false);
    }
  }finally{await app.close();}
});

function assertTenHz(stream){
  const intervals=[];
  for(let n=2;n<stream.length;n++){
    const seconds=stream[n].value.time-stream[n-1].value.time;intervals.push(seconds);
    assert.ok(seconds>0,'snapshots advance authoritative time');
    assert.ok(Math.abs(seconds*30-Math.round(seconds*30))<1e-7,'physics remains fixed at 30Hz');
  }
  // Catch-up batches can leave 0–2 physics steps in the broadcast accumulator.
  const mean=intervals.reduce((a,b)=>a+b,0)/intervals.length;
  assert.ok(mean>=.1-2/(30*intervals.length)-1e-7,`snapshot cadence is too high: ${mean}s`);
}
test('snapshot cadence permits catch-up phase while still rejecting 15Hz and 30Hz streams',()=>{
  const stream=steps=>{let time=0;return [0,0,...steps].map(n=>({value:{time:time+=n/30}}));};
  assertTenHz(stream([4,2,3,3,3,3,3,3,3,3]));
  for(const steps of [2,1])assert.throws(()=>assertTenHz(stream(Array(10).fill(steps))),/cadence is too high/);
});
test('a lower snapshot rate preserves the authoritative 30Hz physics steps',async()=>{
  const app=createShipWarsServer({snapshotRate:10,matchOptions:{bots:false}}),address=await app.listen(0),base=`http://127.0.0.1:${address.port}`;
  try{
    const session=await fetch(base+'/api/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({heroId:'adventurer'})}).then(r=>r.json());
    assertTenHz(await packets(base,session.token,false,12));
  }finally{await app.close();}
});
