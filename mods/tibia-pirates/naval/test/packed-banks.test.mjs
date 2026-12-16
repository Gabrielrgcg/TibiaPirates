import test from 'node:test';
import assert from 'node:assert/strict';
import {PackedBanks} from '../src/packed-banks.mjs';
import {shoreTriangles} from '../src/shore-banks.mjs';
import {surfaceHeight,triangleSurface} from '../src/land-surfaces.mjs';
import {LandGeometry,LandWorld} from '../src/land-world.mjs';
import {LandClient} from '../src/land-client.mjs';

test('packed bank storage preserves triangle identities and exact elevations with bounded object caching',()=>{
 const recipes=Array.from({length:100},(_,i)=>[i%10,Math.floor(i/10),7,4644,8|512,...Array(8).fill(0)]),banks=new PackedBanks(recipes,'0:0',9),expected=[];
 for(const [x,y,floor,id,mask,...neighbours]of recipes)for(const t of shoreTriangles(mask,floor,neighbours))expected.push(triangleSurface(t.map(([u,v,z])=>[x+u,y+1-v,z]),floor,'0:0/'+(9+expected.length),id));
 assert.equal(banks.length,expected.length);assert(banks.byteLength<banks.length*300);
 for(let i=0;i<banks.length;i++){const a=banks.get(i),b=expected[i];assert.equal(a.id,b.id);assert.deepEqual(a.r,b.r);assert.equal(a.itemId,b.itemId);const t=a.r.triangle,p=t.reduce((s,p)=>({x:s.x+p[0]/3,y:s.y+p[1]/3}),{x:0,y:0});assert.equal(surfaceHeight(a.r,p.x,p.y),surfaceHeight(b.r,p.x,p.y));}
 assert(banks.cache.size<=128);assert(banks.retainedBytes<=banks.byteLength);assert.equal(banks.get(banks.length-1),banks.get(banks.length-1));
});

test('client prefetch requests descriptors without materializing collision query results',()=>{
 const g=new LandGeometry({version:1,revision:'a'.repeat(64),size:32,width:96,height:96,chunks:Array.from({length:9},(_,i)=>[i%3,Math.floor(i/3),i,1])}),client=new LandClient();client.geometry=g;client.world=new LandWorld(g);client.pump=()=>{};g.rawQuery=()=>{throw Error('Prefetch materialized geometry');};
 client.update({x:48,y:48,z:1.205},{revision:0,values:[]});assert.equal(g.requests.size,9);assert(g.pinned.has('1:1'));g.clear();
});

test('a loaded outer sector cannot evict pinned local collision while a nonlocal victim exists',()=>{
 const index={version:1,revision:'a'.repeat(64),size:32,width:128,height:32,chunks:[[0,0,0,1],[1,0,1,1],[2,0,2,1],[3,0,3,1]]},g=new LandGeometry(index),chunk={surfaces:[],solids:[],doors:[]};g.install('0:0',chunk);g.install('3:0',chunk);g.pinned=new Set(['0:0']);g.budget=g.bytes;g.install('2:0',chunk);assert(g.cache.has('0:0'));assert(g.cache.has('2:0'));assert(!g.cache.has('3:0'));assert(g.bytes<=g.budget);g.clear();
});

test('packed shore bounds include touching faces and reject separated boxes on every axis',()=>{
 const banks=new PackedBanks([[3,5,7,4644,8]],'0:0',0);
 assert.ok(banks.length);
 for(let i=0;i<banks.length;i++){
  const [x,y,w,h,z,d]=banks.bounds(i);
  assert.equal(banks.intersects(i,x+w,y+h,x+w,y+h,z+d,z+d),true);
  assert.equal(banks.intersects(i,x-.01,y,x-.01,y,z,z),false);
  assert.equal(banks.intersects(i,x,y+h+.01,x,y+h+.01,z,z),false);
  assert.equal(banks.intersects(i,x,y,x,y,z+d+.01,Infinity),false);
 }
 assert.equal(banks.cache.size,0);
});

test('long diagonal rays materialize only nearby banks and preserve the full sweep hit',()=>{
 const g=new LandGeometry({version:1,revision:'a'.repeat(64),size:32,width:32,height:32,chunks:[[0,0,0,1]]});
 const banks=[];
 for(let x=1;x<31;x+=2)for(let y=1;y<31;y+=2)banks.push([x,y,7,4644,8]);
 g.install('0:0',{surfaces:[],solids:[],doors:[],banks});
 const land=new LandWorld(g),packed=g.cache.get('0:0').banks,get=packed.get.bind(packed),query=g.query.bind(g);
 let reads=0;packed.get=i=>{reads++;return get(i);};
 const rays=[[1,1,30,30],[30,30,1,1],[30,1,1,30],[1,30,30,1],[2,1,28,19]];
 let hits=0;
 for(const [x,y,tx,ty] of rays){
  const start={x,y,z:3},end={x:tx,y:ty,z:-2};
  reads=0;g.query=(...args)=>query(...args.slice(0,7));
  const expected=land.ray(start,end),all=reads;
  if(expected)hits++;
  reads=0;g.query=query;
  assert.deepEqual(land.ray(start,end),expected);
  assert.ok(all>100&&reads<all/3,`materialized ${reads} of ${all} bank triangles`);
 }
 assert.ok(hits>0&&hits<rays.length);
});
