import test from 'node:test';import assert from 'node:assert/strict';
import {WorldEncoder,worldSnapshotStream,SNAPSHOT_SLOTS} from '../wire.mjs';import {SnapshotDecoder} from '../../naval/src/snapshot-codec.mjs';
test('25 streams send immediate keyframes and spread periodic refreshes across their broadcast rounds',()=>{
 const streams=Array.from({length:25},(_,serial)=>({...worldSnapshotStream(serial),decoder:new SnapshotDecoder(),last:null}));
 const state={crew:[],padding:'x'.repeat(512)};
 for(let round=0;round<120;round++)for(let slot=0;slot<SNAPSHOT_SLOTS;slot++){
  let refreshes=0;
  for(const [i,s] of streams.entries()){
   if(s.slot!==slot||round<Math.floor(i/5))continue;
   const packet=s.encoder.encode(state,round),full=packet.event==='snapshot-keyframe';
   assert.deepEqual(s.decoder.receive(packet.event,JSON.parse(packet.data)),state);
   if(s.last===null)assert.ok(full);
   else if(full){refreshes++;assert.ok(round-s.last<=30);}
   if(full)s.last=round;
   assert.ok(round-s.last<30);
  }
  assert.ok(refreshes<=1,'periodic keyframes share a tick');
 }
});

test('missing a refresh round during catch-up sends a decodable keyframe on the next broadcast',()=>{
 const {encoder}=worldSnapshotStream(4),state={padding:'x'.repeat(512),hp:8};
 const send=round=>encoder.encode(state,round);
 assert.equal(send(5).event,'snapshot-keyframe');
 assert.equal(send(6).event,'snapshot-delta');
 state.hp=7;const next=send(8);assert.equal(next.event,'snapshot-keyframe');
 assert.deepEqual(new SnapshotDecoder().receive(next.event,JSON.parse(next.data)),state);
 assert.equal(send(9).event,'snapshot-delta');
});

test('world field deltas retain the existing decoder, detach live values, and replace changed ship rosters',()=>{
 const encoder=new WorldEncoder(),decoder=new SnapshotDecoder(),state={version:1,crew:[{id:'one',hp:150,facing:0}],self:{id:'one',items:[{uid:'private'}]},frame:{id:'frame',wind:{x:1,y:0}},ships:[{id:'boat',hp:100,layout:{name:'owned'},sails:[{deployment:.75}]}]};
 const receive=()=>{const packet=encoder.encode(state);return decoder.receive(packet.event,JSON.parse(packet.data));};
 const first=receive();state.crew[0].hp=120;state.ships[0].hp=90;state.ships[0].sails[0].deployment=0;state.frame.wind.x=2;const second=receive();assert.equal(first.crew[0].hp,150);assert.equal(second.crew[0].hp,120);assert.equal(second.ships[0].hp,90);assert.equal(second.ships[0].sails[0].deployment,0);assert.equal(second.frame.wind.x,2);
 state.ships=[{id:'different',hp:200}];assert.equal(receive().ships[0].id,'different');delete state.frame;assert.equal(receive().frame,undefined);
});
test('encoding one recipient never reuses another character’s private inventory',()=>{const a=new WorldEncoder(),b=new WorldEncoder(),crew=[{id:'one'},{id:'two'}];a.encode({crew,self:{id:'one',items:['secret-one']}});const packet=b.encode({crew,self:{id:'two',items:['secret-two']}});assert(!packet.data.includes('secret-one'));assert(packet.data.includes('secret-two'));});
test('ship-only frames choose the full packet on a size tie and a delta one byte later',()=>{
 for(const [length,event] of [[19,'snapshot-keyframe'],[20,'snapshot-delta']]){
  const encoder=new WorldEncoder(),decoder=new SnapshotDecoder();
  const send=hp=>{
   const state={ships:[{id:'s',hp,padding:'x'.repeat(length)}]};
   const packet=encoder.encode(state);
   assert.deepEqual(decoder.receive(packet.event,JSON.parse(packet.data)),state);
   return packet.event;
  };
  assert.equal(send(5),'snapshot-keyframe');
  assert.equal(send(6),event);
 }
});
import {compactWorldItems,expandWorldItems} from '../web/item-instances.mjs';
test('native item wire defaults round-trip identity, removal, original positions and ground ownership',()=>{
 const point={x:1,y:2,z:3},items=[{id:'map:1:2:7:1:2050',uid:'map:1:2:7:1:2050/item',nativeSource:'map:1:2:7:1:2050',sourcePoint:point,position:point,revision:0,renderStatic:true,type:2050,art:2050,count:1},{id:'map:3:4:7:1:2050',uid:'foreign-root',nativeSource:'map:3:4:7:1:2050',sourcePoint:point,position:{...point,x:4},revision:1,renderStatic:false,type:2051,count:1,hiddenDraws:[[1,2]],hiddenScenery:'one'},{id:'map:5:6:7:1:2050',uid:undefined,nativeSource:'map:5:6:7:1:2050',sourcePoint:point,position:point,revision:1,renderStatic:false,count:0},{id:'ground:one',uid:'carried-root',nativeSource:'map:1:2:7:1:2050',position:point,revision:0,renderStatic:false,protectedUntil:100,owner:'captain',count:1}];
 const compact=compactWorldItems(items);assert(JSON.stringify(compact).length<JSON.stringify(items).length);assert.deepEqual(expandWorldItems(JSON.parse(JSON.stringify(compact))),items);const encoder=new WorldEncoder(),packet=encoder.encode({worldItems:items}),decoded=new SnapshotDecoder().receive(packet.event,JSON.parse(packet.data));assert.deepEqual(expandWorldItems(decoded.worldItems),items);
});
