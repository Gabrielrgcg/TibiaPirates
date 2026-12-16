import test from 'node:test';
import assert from 'node:assert/strict';
import {createFishingServer} from '../server.mjs';
test('prototype capability, frozen gear and guarded docking use the ordinary authenticated transport',async()=>{
 const app=createFishingServer({forcePrototype:true});const address=await app.listen(0);const base='http://127.0.0.1:'+address.port;let token;
 const command=async(path,body={})=>{const r=await fetch(base+'/api/'+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});return {status:r.status,data:await r.json()};};
 try{assert.equal((await(await fetch(base+'/api/status')).json()).forcePrototype,true);const session=await command('session',{heroId:'adventurer'});token=session.data.token;assert.equal(session.data.state.forcePrototype,true);await command('ready',{ready:true});assert.equal((await command('start')).status,200);assert.equal((await command('dock')).status,400);assert.notEqual((await command('equip',{loadout:{rigStock:{rope:6,chain:0}}})).status,200);assert.equal((await fetch(base+'/api/dock',{method:'POST'})).status,401);}finally{await app.close();}
});
test('banked prototype rewards settle once through the ordinary career ledger',async()=>{
 const app=createFishingServer({forcePrototype:true});const address=await app.listen(0);const base='http://127.0.0.1:'+address.port;let token;
 const post=async(path,body={})=>{const r=await fetch(base+'/api/'+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});return {status:r.status,data:await r.json()};};
 try{const session=await post('session',{heroId:'adventurer'});token=session.data.token;await post('ready',{ready:true});await post('start');const room=[...app.rooms.values()][0],s=room.match.ships[0];s.extraction.left=true;s.extraction.ready=2;room.match.cargo.push({creatureId:'landed',speciesId:'sea-bluefin-tuna',name:'Tuna',value:100});assert.equal((await post('dock')).status,200);assert.equal(app.store.load(room.captain).coins,100);assert.equal(app.store.load(room.captain).chests.length,1);await post('dock');app.tick();assert.equal(app.store.load(room.captain).coins,100);assert.equal(app.store.load(room.captain).chests.length,1);}finally{await app.close();}
});
