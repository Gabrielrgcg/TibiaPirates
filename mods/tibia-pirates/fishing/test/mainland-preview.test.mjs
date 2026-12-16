import test from 'node:test';
import assert from 'node:assert/strict';
import {FishingExpedition} from '../src/simulation.mjs';
import {mainlandJump} from '../scripts/mainland-jump.mjs';
import {createFishingServer} from '../server.mjs';

const profile={version:1,id:'mainland-test',name:'Mainland test',width:600,height:500,cellSize:2,rects:[[250,250,50,50,0]],props:[],ports:[{id:'thais',name:'Thais',x:100,y:100,radius:20,heading:0}]};
const cities=[{id:'carlin',name:'Carlin',berth:{x:400,y:400}}];
test('mainland boat jumps preserve crew and gameplay and move the docking harbor',()=>{
 const world=new FishingExpedition({forcePrototype:true,coastalMap:profile});world.join('captain',{heroId:'adventurer'});world.start();
 const room={match:world,captain:'captain'},session={identity:'captain'},crew=structuredClone(world.crew.map(a=>a.local));
 assert.equal(mainlandJump(room,session,{action:'mainland-jump',cityId:'carlin'},cities),true);
 assert.equal(world.ships[0].x,400);assert.equal(world.ships[0].extraction.name,'Carlin offshore');assert.equal(world.map.coast.ports[0].id,'carlin');assert.deepEqual(world.crew.map(a=>a.local),crew);assert.equal(world.phase,'live');
 assert.throws(()=>mainlandJump(room,session,{action:'mainland-jump',cityId:'unknown'},cities));
 assert.throws(()=>mainlandJump(room,{identity:'stranger'},{action:'mainland-jump',cityId:'carlin'},cities));
});
test('mainland jumps reject active catches and unsafe berths without moving the boat',()=>{
 const world=new FishingExpedition({forcePrototype:true,coastalMap:profile});world.join('captain');world.start();const room={match:world,captain:'captain'},session={identity:'captain'};
 world.cables.push({shipId:world.ships[0].id});assert.throws(()=>mainlandJump(room,session,{action:'mainland-jump',cityId:'carlin'},cities));assert.equal(world.ships[0].x,100);world.cables=[];
 world.ships[0].sternNet.phase='deployed';assert.throws(()=>mainlandJump(room,session,{action:'mainland-jump',cityId:'carlin'},cities));assert.equal(world.ships[0].x,100);world.ships[0].sternNet.phase='stowed';
 assert.throws(()=>mainlandJump(room,session,{action:'mainland-jump',cityId:'bad'},[{id:'bad',name:'Bad',berth:{x:275,y:275}}]));assert.equal(world.ships[0].x,100);
});

test('preview extension inherits session, origin and development guards',async()=>{
 for(const development of [false,true]){
  let calls=0;const app=createFishingServer({development,developmentAction:()=>{calls++;return true;}}),address=await app.listen(0,'127.0.0.1'),base='http://127.0.0.1:'+address.port;
  try{
   const post=(path,body,headers={})=>fetch(base+'/api/'+path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
   assert.equal((await post('development',{action:'mainland-jump'})).status,401);
   const session=await(await post('session',{})).json(),headers={Authorization:'Bearer '+session.token};
   assert.equal((await post('development',{action:'mainland-jump'},{...headers,Origin:'https://example.com'})).status,403);
   assert.equal((await post('development',{action:'mainland-jump'},headers)).status,development?200:404);assert.equal(calls,development?1:0);
  }finally{await app.close();}
 }
});
