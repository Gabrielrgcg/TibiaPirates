import assert from 'node:assert/strict';
import { createShipWarsServer } from '../server.mjs';
import { createFishingServer } from '../../fishing/server.mjs';
import { SNAPSHOT_PROTOCOL,SnapshotDecoder } from '../src/snapshot-codec.mjs';
import { SseParser } from '../src/event-stream.mjs';
import { performanceMatchOptions,percentiles } from './performance-scenarios.mjs';
const reports=[];
for(const game of ['ship-wars','fishing']){
 const app=game==='fishing'?createFishingServer():createShipWarsServer({matchOptions:performanceMatchOptions('vortex-3')});
 const address=await app.listen(0,'127.0.0.1'),base=`http://127.0.0.1:${address.port}`,sessions=[],controllers=[];
 try{
  for(let i=0;i<(game==='fishing'?5:15);i++){
   const response=await fetch(base+'/api/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({heroId:'corsair',team:['azure','coral','fleet-3'][Math.floor(i/5)],...(game==='fishing'&&i?{roomCode:sessions[0].room.code}:{})})});
   assert.ok(response.ok);sessions.push(await response.json());
  }
  if(game==='fishing'){
   const room=[...app.rooms.values()][0];room.match.start();room.departure=Date.now();room.lastTick=performance.now();
  }
  const costs=[],world=game==='fishing'?[...app.rooms.values()][0].match:app.match,step=world.step.bind(world);
  world.step=dt=>{const start=performance.now();try{return step(dt);}finally{costs.push(performance.now()-start);}};
  const samples=await Promise.all(sessions.map(async session=>{
   const controller=new AbortController();controllers.push(controller);const timeout=setTimeout(()=>controller.abort(),8000);
   let reader,bytes=0,fullBytes=0,count=0,first,last;
   try{
    const response=await fetch(base+'/api/events',{signal:controller.signal,headers:{Authorization:'Bearer '+session.token,'X-Naval-Snapshots':SNAPSHOT_PROTOCOL}});
    assert.ok(response.ok);reader=response.body.getReader();const decoder=new SnapshotDecoder(),text=new TextDecoder();
    const parser=new SseParser((event,data)=>{
     const state=decoder.receive(event,JSON.parse(data));assert.ok((game==='fishing'?state.state:state).crew.some(a=>a.id===session.seatId));
     if(count++>=5){first??=performance.now();last=performance.now();bytes+=Buffer.byteLength(`event: ${event}\ndata: ${data}\n\n`);fullBytes+=Buffer.byteLength(`event: snapshot\ndata: ${JSON.stringify(state)}\n\n`);}
    });
    while(count<65){const {done,value}=await reader.read();if(done)throw Error('Stream ended before fan-out sample');parser.push(text.decode(value,{stream:true}));}
    return {messages:count-5,bytes,fullBytes,seconds:(last-first)/1000};
   }finally{clearTimeout(timeout);await reader?.cancel().catch(()=>{});controller.abort();}
  }));
  const wireBytes=samples.reduce((n,s)=>n+s.bytes,0),fullBytes=samples.reduce((n,s)=>n+s.fullBytes,0);
  reports.push({game,realHttpClients:sessions.length,samples,wireBytes,fullBytes,reduction:1-wireBytes/fullBytes,tickMs:percentiles(costs),processRssMiB:process.memoryUsage().rss/1024**2});
 }finally{controllers.forEach(c=>c.abort());await app.close();}
}
console.log(JSON.stringify({reports,note:'Short localhost fan-out smoke measurement in one Node process, not a production capacity estimate.'},null,2));
