import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {SnapshotWriter} from '../src/snapshot-writer.mjs';
import {SnapshotDecoder} from '../src/snapshot-codec.mjs';

class Stream extends EventEmitter {
  destroyed=false;writableLength=0;blocked=false;packets=[];
  write(packet){this.packets.push(packet);return !this.blocked;}
  destroy(){this.destroyed=true;this.emit('close');}
}
const decode=(decoder,text)=>{const [,event,data]=/^event: (.+)\ndata: (.+)\n\n$/.exec(text);return decoder.receive(event,JSON.parse(data));};
test('backpressure accepts the first packet once and retains only the newest pending state',()=>{
  const stream=new Stream(),writer=new SnapshotWriter(stream,{delta:true}),decoder=new SnapshotDecoder();
  stream.blocked=true;writer.send({time:0,static:'x'.repeat(1000)});
  for(let time=1;time<=100;time++)writer.send({time,static:'x'.repeat(1000)});
  assert.equal(stream.packets.length,1);assert.equal(stream.listenerCount('drain'),1);
  assert.equal(decode(decoder,stream.packets[0]).time,0);
  stream.blocked=false;stream.emit('drain');assert.equal(stream.packets.length,2);
  assert.match(stream.packets[1],/^event: snapshot-keyframe/);assert.equal(decode(decoder,stream.packets[1]).time,100);
  writer.send({time:101,static:'x'.repeat(1000)});assert.match(stream.packets[2],/^event: snapshot-delta/);
  assert.equal(decode(decoder,stream.packets[2]).time,101);
});
test('legacy streams coalesce too and closed streams release pending state/listeners',()=>{
  const stream=new Stream(),writer=new SnapshotWriter(stream);stream.blocked=true;
  writer.send({time:0});writer.send({time:1});stream.blocked=false;stream.emit('drain');
  assert.match(stream.packets[1],/^event: snapshot\n/);
  stream.blocked=true;writer.send({time:2});writer.send({time:3});stream.destroy();
  assert.equal(stream.listenerCount('drain'),0);assert.equal(stream.listenerCount('close'),0);
  stream.emit('drain');writer.send({time:4});assert.equal(stream.packets.length,3);
});
test('the existing buffer cap still destroys an overloaded connection',()=>{
  const stream=new Stream(),writer=new SnapshotWriter(stream,{maxBuffer:256});
  stream.writableLength=257;writer.send({time:0});assert.equal(stream.destroyed,true);assert.equal(stream.packets.length,0);
});

test('one slow recipient cannot stall another or leak personal envelope data',()=>{
  const slow=new Stream(),fast=new Stream(),a=new SnapshotWriter(slow,{delta:true}),b=new SnapshotWriter(fast,{delta:true});
  slow.blocked=true;
  for(let time=0;time<3;time++){a.send({time,career:{coins:100},room:{captain:true}});b.send({time,career:{coins:1},room:{captain:false}});}
  assert.equal(slow.packets.length,1);assert.equal(fast.packets.length,3);
  slow.blocked=false;slow.emit('drain');
  const da=new SnapshotDecoder(),db=new SnapshotDecoder();let left,right;
  for(const p of slow.packets)left=decode(da,p);for(const p of fast.packets)right=decode(db,p);
  assert.deepEqual(left,{time:2,career:{coins:100},room:{captain:true}});
  assert.deepEqual(right,{time:2,career:{coins:1},room:{captain:false}});
});
