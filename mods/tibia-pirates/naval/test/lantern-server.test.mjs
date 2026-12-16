import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createLanternServer} from '../lantern-server.mjs';
import {lanternFixture} from './helpers/lantern.mjs';

async function fixture(fn){
 const app=createLanternServer({atlas:lanternFixture(),resolveIdentity:req=>req.headers.cookie==='captain=alice'?'alice':req.headers.cookie==='captain=bob'?'bob':null,autoTick:false});
 try{const address=await app.listen(),base='http://127.0.0.1:'+address.port;
  const request=async(path,data={},extra={})=>{const response=await fetch(base+path,{method:'POST',headers:{Cookie:'captain=alice','Content-Type':'application/json',...extra},body:JSON.stringify(data)});return {status:response.status,value:await response.json()};};
  await fn({app,base,request});
 }finally{await app.close();}
}
test('world sessions require server-resolved identity and reject foreign origins and URL credentials',()=>fixture(async({request})=>{
 assert.equal((await request('/api/session',{}, {Cookie:''})).status,401);
 assert.equal((await request('/api/session',{}, {Origin:'https://other.example'})).status,403);
 assert.equal((await request('/api/session?token=secret')).status,400);
 const session=await request('/api/session',{profileId:'forged'});assert.equal(session.status,201);
 assert.ok(Buffer.byteLength(JSON.stringify(session.value))<24*1024,'The initial session does not repeat the static world chart or hidden encounter ship.');
 assert.equal(session.value.state.mode,'lantern-sea');
 const state=await request('/api/world',{action:'interact',site:'mara'},{Authorization:'Bearer '+session.value.token,Cookie:'captain=bob'});assert.equal(state.status,403);
}));
test('world inputs reject replay and world commands cannot manufacture completion or free passage',()=>fixture(async({request})=>{
 const {value}=await request('/api/session'),auth={Authorization:'Bearer '+value.token};
 assert.equal((await request('/api/input',{sequence:1,input:{}},auth)).status,200);
 assert.equal((await request('/api/input',{sequence:1,input:{}},auth)).status,409);
 assert.equal((await request('/api/world',{action:'complete',objective:'launch-trial'},auth)).status,409);
 assert.equal((await request('/api/world',{action:'travel',city:'venore'},auth)).status,409);
 assert.equal((await request('/api/world',{action:'interact',site:'tower'},auth)).status,409);
}));
test('collision resources require exact revisions and bounded ranges',()=>fixture(async({app,base})=>{
 const url=base+'/coastal-native/mainland/';
 assert.equal((await fetch(url+'land-index.json?v=wrong')).status,404);
 const index=await fetch(url+'land-index.json?v='+app.atlas.index.revision);assert.equal(index.status,200);
 const [,,start,size]=app.atlas.index.chunks[0];
 const bytes=await fetch(url+'land-sectors.bin?v='+app.atlas.index.revision,{headers:{Range:`bytes=${start}-${start+size-1}`}});assert.equal(bytes.status,206);assert.equal((await bytes.arrayBuffer()).byteLength,size);
 assert.equal((await fetch(url+'land-sectors.bin?v='+app.atlas.index.revision,{headers:{Range:'bytes=0-9999999'}})).status,416);
}));
