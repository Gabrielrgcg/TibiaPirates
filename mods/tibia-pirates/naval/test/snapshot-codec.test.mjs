import test from 'node:test';
import assert from 'node:assert/strict';
import { SnapshotEncoder, SnapshotDecoder,prepareSnapshot } from '../src/snapshot-codec.mjs';
import {snapshotMetadata} from '../src/snapshot-metadata.mjs';

test('delta snapshots round trip changes, deletion, array resizing, and preserve previous frames', () => {
  const encoder=new SnapshotEncoder(),decoder=new SnapshotDecoder();
  const initial={id:'voyage',ships:[{id:'s',x:1,layout:'wood'.repeat(1000),obsolete:true}],crew:[]};
  const first=encoder.encode(initial),old=decoder.receive(first.event,JSON.parse(first.data));
  assert.equal(first.event,'snapshot-keyframe');
  initial.ships[0].x=2;delete initial.ships[0].obsolete;
  const next=encoder.encode(initial);assert.equal(next.event,'snapshot-delta');
  assert.ok(next.data.length<first.data.length/5);
  assert.deepEqual(decoder.receive(next.event,JSON.parse(next.data)),initial);
  assert.equal(old.ships[0].x,1);assert.equal(old.ships[0].obsolete,true);
  initial.crew.push({id:'a'});
  const resized=encoder.encode(initial);assert.deepEqual(decoder.receive(resized.event,JSON.parse(resized.data)),initial);
});

test('missing baselines fail closed; a reconnect keyframe resynchronizes', () => {
  const encoder=new SnapshotEncoder(),decoder=new SnapshotDecoder();
  encoder.encode({x:1,layout:'x'.repeat(1000)});
  const delta=encoder.encode({x:2,layout:'x'.repeat(1000)});
  assert.throws(()=>decoder.receive(delta.event,JSON.parse(delta.data)),/baseline/i);
  const reconnect=new SnapshotEncoder().encode({x:3});
  assert.deepEqual(decoder.receive(reconnect.event,JSON.parse(reconnect.data)),{x:3});
  assert.deepEqual(decoder.receive('snapshot',{x:4}),{x:4});
});

test('periodic keyframes bound recovery and retain per-session data separation', () => {
  const a=new SnapshotEncoder({keyframeInterval:3}),b=new SnapshotEncoder(),da=new SnapshotDecoder(),db=new SnapshotDecoder();
  for(let i=0;i<7;i++)for(const [encoder,decoder,identity]of [[a,da,'a'],[b,db,'b']]){
    const value={identity,career:{coins:identity==='a'?10:20},x:i,static:'x'.repeat(500)};
    const packet=encoder.encode(value);assert.deepEqual(decoder.receive(packet.event,JSON.parse(packet.data)),value);
    if(encoder===a&&i%3===0)assert.equal(packet.event,'snapshot-keyframe');
  }
});

test('broadcast preparation shares detached world data while keeping recipient metadata private',()=>{
 const state={ships:[{x:1,layout:'x'.repeat(1000)}],absent:undefined,nan:NaN},a=new SnapshotEncoder(),b=new SnapshotEncoder(),da=new SnapshotDecoder(),db=new SnapshotDecoder();
 for(let i=0;i<4;i++){
  state.ships[0].x=i;const shared=prepareSnapshot(state);
  for(const [encoder,decoder,identity]of [[a,da,'a'],[b,db,'b']]){
   const value={state,room:{captain:identity==='a'},career:{identity,coins:identity==='a'?10:20},absent:undefined,date:new Date(0),keyed:{toJSON:key=>key}};
   const prepared=prepareSnapshot(value,{state:shared});assert.equal(prepared.json,JSON.stringify(value));
   const packet=encoder.encode(prepared);assert.deepEqual(decoder.receive(packet.event,JSON.parse(packet.data)),JSON.parse(JSON.stringify(value)));
  }
  assert.equal(a.previous.state,b.previous.state);assert.notEqual(a.previous.career,b.previous.career);
  state.ships[0].x=999;assert.equal(a.previous.state.ships[0].x,i);
 }
 const old=da.state;a.encode(prepareSnapshot({state:{ships:[]}}));assert.equal(old.career.identity,'a');
});

test('metadata copies are immutable, revisioned, detached and invalidated on replacement',()=>{
 const source={revision:1,nested:{gold:5}};
 const first=snapshotMetadata(source,1);assert.notEqual(first,source);assert.equal(first,snapshotMetadata(source,1));
 assert.throws(()=>first.nested.gold=8,TypeError);source.nested.gold=9;
 assert.equal(snapshotMetadata(source,1).nested.gold,5);
 const next=snapshotMetadata(source,2);assert.notEqual(next,first);assert.equal(next.nested.gold,9);
 assert.notEqual(snapshotMetadata(structuredClone(source),2),next);
});
