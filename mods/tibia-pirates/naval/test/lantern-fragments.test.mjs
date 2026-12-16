import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fragmentSnapshot,SnapshotFragments} from '../src/lantern/snapshot-fragments.mjs';

test('large world keyframes are reconstructed from events below the 24 KiB wire limit',()=>{
 const text=JSON.stringify({city:'Ab’Dendriel',value:'"🌊'.repeat(20000)}),packet='event: snapshot-keyframe\ndata: '+text+'\n\n';
 const parts=fragmentSnapshot(packet,1);assert.ok(parts.length>1);assert.ok(parts.every(p=>new TextEncoder().encode(p).length<24*1024));
 const result=[],receiver=new SnapshotFragments((name,data)=>result.push([name,data]));
 for(const part of parts){const [,name,data]=/^event: ([^\n]+)\ndata: (.*)\n\n$/s.exec(part);receiver.receive(name,data);}
 assert.deepEqual(result,[['snapshot-keyframe',text]]);
});
test('an interrupted frame never applies a partial state and a fresh keyframe replaces it',()=>{
 const parts=fragmentSnapshot('event: snapshot-keyframe\ndata: '+JSON.stringify('x'.repeat(60000))+'\n\n',1),received=[];
 const receiver=new SnapshotFragments((name,data)=>received.push([name,data]));
 const data=parts[0].split('\ndata: ')[1].trim();receiver.receive('snapshot-fragment',data);assert.equal(received.length,0);
 receiver.receive('snapshot-keyframe','{}');assert.deepEqual(received,[['snapshot-keyframe','{}']]);
 assert.throws(()=>receiver.receive('snapshot-fragment',JSON.stringify({id:2,index:100,total:100,text:'x'})),/Invalid/);
});
test('ASCII frames retain exact chunk and frame byte bounds without transcoding',()=>{const text=JSON.stringify('"\\'.repeat(30000)),parts=fragmentSnapshot('event: snapshot-delta\ndata: '+text+'\n\n',8),received=[],receiver=new SnapshotFragments((event,data)=>received.push([event,data]));for(const part of parts){assert(new TextEncoder().encode(part).length<24*1024);const [,event,data]=/^event: ([^\n]+)\ndata: (.*)\n\n$/s.exec(part);receiver.receive(event,data);}assert.deepEqual(received,[['snapshot-delta',text]]);assert.throws(()=>fragmentSnapshot('event: snapshot\ndata: '+JSON.stringify('x'.repeat(256*1024))+'\n\n',9),/bounded/);});
