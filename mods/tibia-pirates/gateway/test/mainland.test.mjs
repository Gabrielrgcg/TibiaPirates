import test from 'node:test';import assert from 'node:assert/strict';import {createPiratesGateway} from '../server.mjs';import {createShipWarsServer} from '../../naval/server.mjs';import {createFishingServer} from '../../fishing/server.mjs';import {coastProfile} from '../../naval/test/helpers/mainland.mjs';
import {createPiratesDev} from '../../dev.mjs';import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
const mainland={profile:coastProfile,serve:async()=>false};
test('Pirates preview routes prefixed native assets used by the world collision descriptor',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'world-prefix-')),app=await createPiratesDev({directory,mainland:{profile:coastProfile,serve:async(req,res)=>{if(!req.url.startsWith('/coastal-native/mainland/'))return false;res.end('native fixture');return true;}}});
 try{const {port}=await app.listen(0),response=await fetch('http://127.0.0.1:'+port+'/pirates/coastal-native/mainland/manifest.json');assert.equal(response.status,200);assert.equal(await response.text(),'native fixture');}finally{await app.close();await rm(directory,{recursive:true,force:true});}
});
test('mainland does not override either configured Fishing capture mode',async()=>{
 for(const forcePrototype of [false,true]){const app=createFishingServer({mainland,forcePrototype});const address=await app.listen(0);try{const response=await fetch(`http://127.0.0.1:${address.port}/api/session`,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}),session=await response.json();assert.equal(session.state.forcePrototype,forcePrototype);assert.equal(session.state.map.id,'mainland');}finally{await app.close();}}
});
test('ordinary guest naval and Fishing entry use the configured mainland without development commands',async()=>{
 for(const create of [createShipWarsServer,createFishingServer]){
  const app=create({mainland}),address=await app.listen(0,'127.0.0.1'),base=`http://127.0.0.1:${address.port}`;try{
   const r=await fetch(base+'/api/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({heroId:'adventurer'})}),s=await r.json();assert.ok(r.ok,JSON.stringify(s));assert.equal(s.state.map.id,'mainland');assert.equal(s.state.map.coast.ports[0].id,'home');
   const dev=await fetch(base+'/api/development',{method:'POST',headers:{Authorization:'Bearer '+s.token,'Content-Type':'application/json'},body:JSON.stringify({action:'mainland-jump',cityId:'thais'})});assert.notEqual(dev.status,200);
  }finally{await app.close();}
 }
});
for(const mode of ['ship-wars','fishing'])test(`approved ${mode} matches retain authoritative boarding on the mainland`,async()=>{
 const id='9'.repeat(32),ticket='a'.repeat(64),member=id=>({id,name:'Captain '+id,heroId:'adventurer',loadout:{gold:1000,items:[]},outfit:{looktype:128,head:1,body:2,legs:3,feet:4,addons:0}}),record={id,mode,crewSize:1,status:'boarding',teams:[{id:'azure',members:[member(1)]},{id:'coral',members:[member(2)]}]};
 const app=createPiratesGateway({mainland,autoTick:false,store:{authorize:async()=>member(1),match:async()=>record}}),address=await app.listen(0);try{
  const base=`http://127.0.0.1:${address.port}/matches/${id}/api/session`,post=body=>fetch(base,{method:'POST',headers:{Authorization:'Bearer '+ticket,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const capabilities=await(await fetch(base.replace(/session$/,'status'),{headers:{Authorization:'Bearer '+ticket}})).json();assert.equal(capabilities.experimentalCameras,true);
  assert.equal((await post({coastalMap:{width:1}})).status,403);const r=await post({}),s=await r.json();assert.equal(r.status,201,JSON.stringify(s));assert.equal(s.state.map.id,'mainland');assert.equal(s.state.phase,'boarding');assert.equal(app.active.get(id).match.bots,false);if(mode==='fishing')assert.equal(s.state.forcePrototype,false);
 }finally{await app.close();}
});
