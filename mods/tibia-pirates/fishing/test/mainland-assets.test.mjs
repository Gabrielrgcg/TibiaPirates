import test from 'node:test';import assert from 'node:assert/strict';import {createServer} from 'node:http';import {mkdtemp,writeFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {mainlandAssets} from '../scripts/mainland-assets.mjs';
test('mainland asset endpoint whitelists revisions and serves bounded ranges without exposing source files',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'mainland-test-')),revision='a'.repeat(64),orderRevision='b'.repeat(64),manifest={version:2,chunkSize:256,pixelsPerTile:32,tileSize:1,worldHeight:512,origin:{x:64,y:448},floors:[0,7],floorCommands:'floors.bin',drawOrder:{filename:'draw-order.bin',revision:orderRevision,bytes:20},commandBytes:12,sectors:[[0,6],[6,6]],chunks:[[0,0,0,0,1]],atlas:{filename:'atlas.png',width:1024,height:32,sprites:1,revision},water:{filename:'water.png',width:32,height:32},overview:{filename:'overview.png',x:0,y:0,width:256,height:256,stride:32}};
 let server;try{
  manifest.fidelity={filename:'fidelity.bin',atlas:'fidelity-atlas.png',revision:'c'.repeat(64),bytes:4,width:1024,height:32,sprites:1,sectors:[[0,2],[2,2]]};
  await writeFile(join(dir,'fidelity.bin'),'[][]');await writeFile(join(dir,'fidelity-atlas.png'),Buffer.alloc(1));
  for(const name of ['atlas.png','water.png','overview.png','sectors.bin','floors.bin','draw-order.bin'])await writeFile(join(dir,name),Buffer.alloc(name==='sectors.bin'?12:name==='floors.bin'?2:name==='draw-order.bin'?20:1));await writeFile(join(dir,'manifest.json'),JSON.stringify(manifest));
  const handler=mainlandAssets(dir);server=createServer((req,res)=>void handler(req,res));await new Promise(ok=>server.listen(0,'127.0.0.1',ok));const base=`http://127.0.0.1:${server.address().port}/coastal-native/mainland/`,url=base+'sectors.bin?v='+revision;
  assert.equal((await fetch(base+'manifest.json')).status,200);assert.equal((await fetch(base+'land.bin?v='+revision)).status,404);assert.equal((await fetch(base+'atlas.png?v=wrong')).status,404);
  assert.equal((await fetch(url)).status,416);assert.equal((await fetch(url,{headers:{Range:'bytes=0-9999999'}})).status,416);
  const r=await fetch(url,{headers:{Range:'bytes=6-11'}});assert.equal(r.status,206);assert.equal(r.headers.get('content-range'),'bytes 6-11/12');assert.equal((await r.arrayBuffer()).byteLength,6);
  const order=await fetch(base+'draw-order.bin?v='+orderRevision,{headers:{Range:'bytes=10-19'}});assert.equal(order.status,206);assert.equal(order.headers.get('content-range'),'bytes 10-19/20');assert.equal((await order.arrayBuffer()).byteLength,10);assert.equal((await fetch(base+'draw-order.bin?v='+revision,{headers:{Range:'bytes=0-9'}})).status,404);
  assert.equal((await fetch(url,{headers:{Range:'bytes=0-5',Origin:'https://example.com'}})).status,403);
  const phase=await fetch(base+'fidelity.bin?v='+'c'.repeat(64),{headers:{Range:'bytes=0-1'}});assert.equal(phase.status,206);assert.equal(await phase.text(),'[]');assert.equal((await fetch(base+'fidelity.bin?v='+revision,{headers:{Range:'bytes=0-1'}})).status,404);
  const image=await fetch(base+'atlas.png?v='+revision);assert.match(image.headers.get('cache-control'),/immutable/);assert.equal((await fetch(base+'atlas.png?v='+revision,{headers:{'If-None-Match':image.headers.get('etag')}})).status,304);
  await writeFile(join(dir,'atlas.png'),Buffer.alloc(2));assert.equal((await fetch(base+'atlas.png?v='+revision)).status,503);
 }finally{if(server)await new Promise(ok=>server.close(ok));await rm(dir,{recursive:true,force:true});}
});
