import test from 'node:test';
import assert from 'node:assert/strict';
import { CrewReadback } from '../src/crew-readback.mjs';

test('strided consumers receive the original single atlas read without copying a native tile',()=>{
 let reads=0;const renderer={readRenderTargetPixels(target,x,y,w,h,raw){reads++;for(let row=0;row<h;row++)for(let col=0;col<w;col++)raw[(row*w+col)*4]=(row+y)*20+col+x;}};
 const batch=new CrewReadback(renderer,2),seen=[];batch.begin(['a','b','c']);
 const regions=['a','b','c'].map(id=>batch.region(id));batch.tile.set=()=>assert.fail('strided sprites must not copy the intermediate tile');
 for(const region of regions)batch.enqueue(region,(raw,layout)=>seen.push({same:raw===batch.raw,value:raw[layout.offset],stride:layout.stride}),{strided:true});
 batch.flush();assert.equal(reads,1);assert.deepEqual(seen,[{same:true,value:0,stride:16},{same:true,value:2,stride:16},{same:true,value:40,stride:16}]);batch.dispose();
});

test('P45 async readback has one in-flight buffer, seeds the first frame and ignores disposed completions',async()=>{
 let resolveRead,reads=0,completed=0,pack='unbound';
 const renderer={getContext:()=>({PIXEL_PACK_BUFFER:1,bindBuffer:(target,value)=>{assert.equal(target,1);pack=value;}}),readRenderTargetPixels(t,x,y,w,h,raw){reads++;raw.fill(40);},readRenderTargetPixelsAsync(t,x,y,w,h,raw){reads++;pack='pending';return new Promise(resolve=>{resolveRead=()=>{raw.fill(80);resolve(raw);};});}};
 const batch=new CrewReadback(renderer,2,{depthTexture:false,asynchronous:true});
 batch.begin(['a']);batch.enqueue(batch.region('a'),raw=>{completed++;assert.equal(raw[0],40);});batch.flush();assert.equal(completed,1);
 batch.begin(['a']);batch.enqueue(batch.region('a'),raw=>{completed++;assert.equal(raw[0],80);});batch.flush();assert.equal(pack,null);assert.equal(batch.busy,true);assert.equal(completed,1);assert.throws(()=>batch.begin(['a']),/pending/);
 resolveRead();await batch.pendingRead;assert.equal(batch.busy,false);assert.equal(completed,1,'CPU image work waits for the next frame');batch.begin(['a']);assert.equal(completed,2);assert.equal(reads,2);
 batch.forceSync=true;batch.enqueue(batch.region('a'),raw=>{completed++;assert.equal(raw[0],40);});batch.flush();assert.equal(batch.busy,false);assert.equal(completed,3,'a fresh actor can seed immediately');
 batch.begin(['a']);batch.enqueue(batch.region('a'),()=>{completed++;});batch.flush();const pending=batch.pendingRead;batch.dispose();resolveRead();await pending;assert.equal(completed,3);
});

test('async capability absence remains synchronous and GPU failures are observable',async()=>{
 let completed=0;const renderer={readRenderTargetPixels(t,x,y,w,h,raw){raw.fill(20);}};
 const batch=new CrewReadback(renderer,2,{asynchronous:true});
 for(let i=0;i<2;i++){batch.begin(['a']);batch.enqueue(batch.region('a'),()=>completed++);batch.flush();assert.equal(batch.busy,false);}
 assert.equal(completed,2);
 renderer.readRenderTargetPixelsAsync=async()=>{throw Error('GPU read failed');};
 batch.begin(['a']);batch.enqueue(batch.region('a'),()=>assert.fail('failed read must not publish pixels'));batch.flush();await batch.pendingRead;
 assert.match(batch.error.message,/GPU read failed/);assert.equal(batch.busy,false);batch.dispose();
});

test('crew color reads batch into one GPU read while preserving each native tile row',()=>{
  let reads=0;const tiles=[];
  const renderer={copyTextureToTexture(){assert.fail('native tiles render directly into the atlas without synchronous GPU copies');},
    readRenderTargetPixels(target,x,y,width,height,raw){reads++;for(const {bytes,region}of tiles)for(let row=0;row<2;row++)raw.set(bytes.subarray(row*8,row*8+8),((region.y-y+row)*width+region.x)*4);}};
  const a=new Uint8Array(Array.from({length:16},(_,i)=>i)),b=new Uint8Array(Array.from({length:16},(_,i)=>i+50)),seen=[];
  const batch=new CrewReadback(renderer,2);batch.begin(['a','b']);
  const ar=batch.region('a'),br=batch.region('b');tiles.push({bytes:a,region:ar},{bytes:b,region:br});
  batch.enqueue(ar,bytes=>seen.push([...bytes]));batch.enqueue(br,bytes=>seen.push([...bytes]));
  assert.equal(reads,0);batch.flush();assert.equal(reads,1);assert.deepEqual(seen,[[...a],[...b]]);
  batch.begin(['a','b']);assert.deepEqual(batch.region('a'),ar);batch.flush();assert.equal(reads,1);batch.dispose();
});

test('crew readback is bounded and releases the atlas',()=>{
  const batch=new CrewReadback({},128);assert.throws(()=>batch.begin(Array.from({length:65},(_,i)=>i)),/budget/i);batch.dispose();
});

test('sparse changed tiles read only their bounding rectangle and preserve nonzero origins',()=>{
 const a=new Uint8Array(16).fill(40),b=new Uint8Array(16).fill(90),seen=[],reads=[];let tiles;
 const renderer={readRenderTargetPixels(target,x,y,width,height,raw){reads.push({x,y,width,height});for(const {bytes,region}of tiles)for(let row=0;row<2;row++)raw.set(bytes.subarray(row*8,row*8+8),((region.y-y+row)*width+region.x-x)*4);}};
 const batch=new CrewReadback(renderer,2,{depthTexture:false});batch.begin(['a','b','c','d','e']);
 for(const id of ['a','b','c','d','e'])batch.region(id);
 tiles=[{region:batch.region('c'),bytes:a},{region:batch.region('e'),bytes:b}];
 for(const {region}of tiles)batch.enqueue(region,raw=>seen.push([...raw]));batch.flush();
 assert.deepEqual(reads,[{x:2,y:0,width:4,height:4}]);assert.deepEqual(seen,[[...a],[...b]]);assert.equal(batch.frameBytes,64);assert.equal(batch.target.depthTexture,null);batch.dispose();
});

test('actor slots survive offscreen frames and recycle removed actors without moving survivors',()=>{
  const batch=new CrewReadback({},128);batch.begin(['a','b','c']);
  const a=batch.region('a'),b=batch.region('b');batch.region('c');
  batch.begin(['a','b','d']);assert.deepEqual(batch.region('a'),a);assert.deepEqual(batch.region('b'),b);
  assert.equal(batch.region('d').index,2);assert.equal(batch.regions.has('c'),false);
  const old=batch.target;let released=0;old.addEventListener('dispose',()=>released++);
  batch.begin(['a','b','c','d','e']);assert.equal(released,1);assert.notEqual(batch.target,old);assert.ok(batch.target.depthTexture);
  batch.dispose();
});
