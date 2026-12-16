import test from 'node:test';import assert from 'node:assert/strict';
import {createFishingServer} from '../server.mjs';
import {readFileSync} from 'node:fs';import {createHash} from 'node:crypto';
test('same-origin Three runtime matches the pinned version, MIT license and provenance hashes',()=>{
 const root=new URL('../../naval/vendor/three/',import.meta.url),provenance=JSON.parse(readFileSync(new URL('provenance.json',root)));
 assert.equal(provenance.version,'0.180.0');assert.equal(provenance.license,'MIT');
 for(const [file,hash]of Object.entries(provenance.files))assert.equal(createHash('sha256').update(readFileSync(new URL(file,root))).digest('hex'),hash,file);
 assert.match(readFileSync(new URL('LICENSE',root),'utf8'),/Permission is hereby granted/);
});
test('camera capability defaults off and requires a private loopback development server',async()=>{
 assert.throws(()=>createFishingServer({experimentalCameras:true}),/private development/);
 for(const enabled of [false,true]){
  const app=createFishingServer({development:enabled,experimentalCameras:enabled});
  try{
   if(enabled)await assert.rejects(app.listen(0,'0.0.0.0'),/loopback/);
   const address=await app.listen(0),base='http://127.0.0.1:'+address.port,status=await (await fetch(base+'/api/status')).json();
   assert.equal(status.experimentalCameras,enabled);
   for(const file of ['three.module.min.js','three.core.min.js'])assert.equal((await fetch(base+'/modules/naval/vendor/three/'+file)).status,200);
   assert.equal((await fetch(base+'/modules/fishing/server.mjs')).status,404);
  }finally{await app.close();}
 }
});
