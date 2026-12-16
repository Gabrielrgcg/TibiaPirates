import test from 'node:test';
import assert from 'node:assert/strict';
import {LandGeometry,LandWorld} from '../src/land-world.mjs';
import {LandClient} from '../src/land-client.mjs';

const index={version:1,revision:'a'.repeat(64),width:96,height:96,size:32,chunks:Array.from({length:9},(_,i)=>[i%3,Math.floor(i/3),i*1000,1000])};
const data=key=>{const [x,y]=key.split(':').map(Number);return {surfaces:[[x*32,y*32,32,32,1.205,0,0,0,0,7]],solids:[],doors:[]};};
test('the game installs one ready collision sector per frame, in current support order',async()=>{
 const keys=['0:0','1:0','2:0'],payloads=keys.map(k=>Buffer.from(JSON.stringify(data(k))));
 let offset=0;
 const chunks=keys.map((_,i)=>{const start=offset;offset+=payloads[i].length;return [i,0,start,payloads[i].length];});
 const client=new LandClient({frameInstalls:true,fetchImpl:async(_url,options)=>{
  const i=chunks.findIndex(c=>c[2]===Number(options.headers.Range.match(/bytes=(\d+)/)[1]));
  return new Response(payloads[i],{status:206});
 }});
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 const g=client.geometry=new LandGeometry({...index,chunks});
 client.world=new LandWorld(g);client.descriptor={url:'/land-index.json',revision:index.revision};
 try{
  client.update({x:40,y:16},{});
  await tick();assert.equal(g.installs,0);
  assert.equal(client.stats.pending,2);
  client.installNextSector();await tick();
  assert.deepEqual([...g.cache.keys()],['1:0']);
  client.update({x:90,y:16},{});await tick();
  client.installNextSector();await tick();
  assert(g.cache.has('2:0'));assert(!g.cache.has('0:0'),'discard the obsolete ready sector');
  client.dispose();client.installNextSector();assert.equal(client.stats.pending,0);
 }finally{client.dispose();}
});
test('movement reuses unchanged footing geometry across ticks and drops it when terrain changes',()=>{
 const geometry=new LandGeometry(index,{readChunk:([x,y])=>data(x+':'+y)}),land=new LandWorld(geometry);
 const p={x:12.5,y:12.5,z:1.205,floor:7};
 geometry.get('0:0');
 let reads=0;const query=geometry.query.bind(geometry);geometry.query=(...args)=>{reads++;return query(...args);};
 const footing=()=>{land.beginMovementTick();return land.move(p,{x:0,y:0},1/30,1).support;};
 assert.equal(footing().z,1.205);const first=reads;
 assert.equal(footing().z,1.205);assert.equal(reads,first);
 const changed=data('0:0');changed.surfaces[0][4]=1.305;
 geometry.install('0:0',changed);assert.equal(footing().z,1.305);assert.ok(reads>first);
});

test('movement retries incomplete geometry and observes item changes at the same position and revision',()=>{
 const geometry=new LandGeometry(index,{readChunk:()=>data('0:0')}),land=new LandWorld(geometry);
 const p={x:12.5,y:12.5,z:1.205,floor:7};
 let missing=true;
 geometry.itemCollisionState={revision:0};
 geometry.query=()=>({missing,surfaces:missing?[]:[{id:'item',r:[12,12,1,1,geometry.itemCollisionState.height,0,0,0,0,7]}],solids:[],waters:[],doors:[]});
 const sample=()=>{land.beginMovementTick();return land.support(p,{},land.movementGeometry(p));};
 assert.equal(sample(),null);
 missing=false;geometry.itemCollisionState={revision:0,height:1.205};assert.equal(sample().z,1.205);
 geometry.itemCollisionState={revision:0,height:1.305};assert.equal(sample().z,1.305);
});

test('footing filters out off-footprint surfaces and solids before checking ocean coverage or doors',()=>{
 const land=new LandWorld(new LandGeometry(index)),p={x:12.5,y:12.5,z:1.205,floor:7};
 const data={surfaces:[{id:'distant cave',r:[8,8,1,1,1.205,0,0,0,0,8]},{id:'underfoot',r:[12,12,1,1,1.205,0,0,0,0,7]}],
  doors:[],solids:[[9,9,1,1,0,1.205,1,'distant door']],waters:[]};
 let considered=0;
 land.coveredOcean=land.solid=()=>{considered++;return true;};
 assert.equal(land.support(p,{}, {query:()=>data}).id,'underfoot');
 assert.equal(considered,0);
});

test('exhausted transient collision reads wait for cooldown and retry safely while required collision is missing',async()=>{
 let clock=0,broken=true,calls=0;const payload=new TextEncoder().encode(JSON.stringify(data('0:0'))),client=new LandClient({now:()=>clock,assetOptions:{pause:async()=>{}},fetchImpl:async()=>{calls++;return new Response(broken?'':payload,{status:broken?503:206});}}),geometry=new LandGeometry({...index,chunks:[[0,0,0,payload.length]]});client.geometry=geometry;client.world=new LandWorld(geometry);client.descriptor={url:'/land-index.json',revision:index.revision};
 try{client.update({x:16,y:16},{});for(let n=0;n<20&&client.pending.size;n++)await new Promise(r=>setImmediate(r));assert.equal(calls,3);assert(geometry.query(16,16,17,17).missing);client.update({x:16,y:16},{});assert.equal(calls,3);clock=2000;broken=false;client.update({x:16,y:16},{});for(let n=0;n<20&&client.pending.size;n++)await new Promise(r=>setImmediate(r));assert.equal(calls,4);assert.equal(geometry.query(16,16,17,17).missing,false);assert.equal(client.error,null);}finally{client.dispose();}
});
test('collision reads recover interrupted bodies and transient responses, but reject corrupt geometry',async()=>{
 let calls=0;const payload=new TextEncoder().encode(JSON.stringify(data('0:0'))),c=new LandClient({assetOptions:{pause:async()=>{}},fetchImpl:async()=>{calls++;return calls===1?new Response('',{status:503}):calls===2?{status:206,arrayBuffer:async()=>{throw new TypeError('interrupted');}}:new Response(payload,{status:206});}});
 c.geometry=new LandGeometry({...index,chunks:[[0,0,0,payload.length]]});c.descriptor={url:'/land-index.json',revision:index.revision};
 try{c.load('0:0');for(let n=0;n<20&&c.pending.size;n++)await new Promise(r=>setImmediate(r));assert.equal(calls,3);assert.equal(c.geometry.installs,1);assert.equal(c.error,undefined);
 c.geometry.clear();calls=0;c.fetch=async()=>{calls++;return new Response(new Uint8Array(payload.length),{status:206});};c.load('0:0');for(let n=0;n<20&&c.pending.size;n++)await new Promise(r=>setImmediate(r));assert.equal(calls,1);assert(c.failed.has('0:0'));assert.equal(c.geometry.cache.size,0);assert.equal(c.geometry.installs,1);
 }finally{c.dispose();}
});
test('a stationary collision working set converges when its neighborhood exceeds the cache',()=>{
 const g=new LandGeometry(index,{budget:26000}),point={x:48,y:48};let installs=0;
 const tick=()=>{g.prefetch(12,12,84,84,point);for(const key of [...g.requests]){g.install(key,data(key));installs++;}assert(g.bytes<=g.budget);};
 for(let i=0;i<4;i++)tick();const warm=installs;for(let i=0;i<12;i++)tick();
 assert.equal(installs,warm,'prefetch must not repeatedly install and evict the same sectors');assert(g.cache.has('1:1'));
});
test('collision admission follows movement and missing support remains blocked',()=>{
 const g=new LandGeometry(index,{budget:26000}),world=new LandWorld(g);
 g.prefetch(12,12,84,84,{x:48,y:48});for(const key of [...g.requests])g.install(key,data(key));
 g.prefetch(28,12,95,84,{x:63.8,y:48});
 assert(g.pinned.has('1:1'));assert(g.pinned.has('2:1'));
 if(!g.cache.has('2:1')){assert(world.geometry.query(64.1,47,65,49).missing);assert(g.requests.has('2:1'));}
 for(const key of [...g.requests])g.install(key,data(key));assert(g.cache.has('1:1'));assert(g.cache.has('2:1'));assert(g.bytes<=g.budget);
});
test('late prefetch responses cannot displace the current collision support',()=>{
 const g=new LandGeometry(index,{budget:14000});g.prefetch(0,0,95,95,{x:48,y:48});for(const key of [...g.requests])g.install(key,data(key));
 g.prefetch(0,0,95,95,{x:80,y:80});for(const key of [...g.requests])g.install(key,data(key));
 g.install('0:0',data('0:0'));assert(g.cache.has('2:2'));assert(g.bytes<=g.budget);
});
test('admission remembers lazy placement overhead after a sector is evicted',()=>{
 const g=new LandGeometry(index,{budget:26000}),point={x:48,y:48};let installs=0;
 const tick=()=>{g.prefetch(0,0,95,95,point);for(const key of [...g.requests]){g.install(key,data(key));const entry=g.cache.get(key);if(entry){entry.bytes+=6000;g.bytes+=6000;g.trim();}installs++;}};
 for(let i=0;i<6;i++)tick();const warm=installs;for(let i=0;i<8;i++)tick();assert.equal(installs,warm);assert(g.cache.has('1:1'));assert(g.bytes<=g.budget);
});
test('a late cancelled collision read cannot remove a replacement request or install stale data',async()=>{
 const payload=new TextEncoder().encode(JSON.stringify(data('0:0'))),g=new LandGeometry({...index,chunks:[[0,0,0,payload.length]]}),responses=[],c=new LandClient({fetchImpl:()=>new Promise(resolve=>responses.push(resolve))});
 c.geometry=g;c.descriptor={url:'/land-index.json',revision:index.revision};
 try{c.load('0:0');const first=c.pending.get('0:0');first.abort();c.pending.delete('0:0');c.load('0:0');const replacement=c.pending.get('0:0');responses[0](new Response(payload,{status:206}));await new Promise(r=>setImmediate(r));assert.equal(c.pending.get('0:0'),replacement);assert.equal(g.installs,0);responses[1](new Response(payload,{status:206}));await new Promise(r=>setImmediate(r));assert.equal(g.installs,1);assert.equal(c.pending.size,0);}finally{c.dispose();}
});

test('lazy seabed geometry respects the collision cache budget and keeps the local sector',()=>{
 const geometry=new LandGeometry(index);
 geometry.install('1:0',data('1:0'));
 geometry.install('0:0',{surfaces:[],solids:[],doors:[],waters:[[0,0,32,32,0,7]]});
 geometry.pinned=new Set(['0:0']);geometry.budget=geometry.bytes+1;
 const result=geometry.query(2,2,3,3,-Infinity,Infinity,7);
 assert.ok(result.surfaces.some(s=>s.oceanBed));
 assert.ok(geometry.bytes<=geometry.budget);
 assert.ok(geometry.cache.has('0:0'));
 assert.equal(geometry.bytes,[...geometry.cache.values()].reduce((n,c)=>n+c.bytes,0));
});

test('direct sector reads through a mechanism overlay share residency accounting with ordinary queries',()=>{
 const base=new LandGeometry(index,{readChunk:([x,y])=>data(x+':'+y)});
 const land=new LandWorld(base);land.applyMechanisms({revision:1,surfaces:[]});
 land.geometry.get('0:0');
 assert.equal(base.installs,1);assert.equal(base.bytes,base.cache.get('0:0').bytes);
 base.query(34,2,35,3);
 assert.equal(land.geometry.collisionRevision,base.collisionRevision);
 assert.equal(land.geometry.bytes,base.bytes);
});

test('distant mechanism openings leave shoreline triangles untouched without sampling their planes',()=>{
 const base=new LandGeometry(index),land=new LandWorld(base);
 const row=[1,1,1,1,1.205,0,0,.5,0,7];
 row.triangle=[[1,1,1.205],[2,1,1.205],[1,2,1.705]];
 const bank={r:row,shore:true,id:'bank'};
 base.query=()=>({surfaces:[bank],solids:[],waters:[],doors:[]});
 land.applyMechanisms({revision:1,surfaces:[],voids:[[24,24,1,1,1.205]]});
 assert.equal(land.geometry.query(1,1,25,25).surfaces[0],bank);
 assert.equal(row.normal,undefined);
 land.applyMechanisms({revision:2,surfaces:[],voids:[[1,1,1,1,1.205]]});
 assert.deepEqual(land.geometry.query(1,1,25,25).surfaces,[]);
});
