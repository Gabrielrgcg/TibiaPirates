import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {start} from '../start.mjs';

test('a fresh standalone game offers four direct entries and a persistent guest world',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'pirates-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 let cookie,first;
 for(let pass=0;pass<2;pass++){
  const game=await start({directory,port:0});
  try{
   const {base}=game;
   const home=await (await fetch(base)).text();
   for(const [name,path] of Object.entries({'Open Tibia World':'/world/','Naval Wars':'/training','Deepsea Fishing':'/deepwater','Arcade':'/solo'})){
    assert.ok(home.includes(name)&&home.includes('href="'+path+'"'),name);
    assert.equal((await fetch(base+path)).status,200);
   }
   const enter=async(headers={})=>fetch(base+'/world/api/guest',{method:'POST',headers:{Origin:base,...headers}});
   assert.equal((await enter({Origin:'https://elsewhere.example'})).status,403);
   const response=await enter(cookie?{Cookie:cookie}:{});
   const data=await response.json();assert.equal(response.status,200,JSON.stringify(data));
   cookie??=response.headers.get('set-cookie').split(';')[0];
   assert.ok(data.characterId&&data.token);
   first??=data.characterId;assert.equal(data.characterId,first);
   const world=game.app.world.world;
   const before=world.snapshot(first);
   assert.ok(before.npcs.length>0);
   const here=before.crew[0].worldPosition;
   const input=await fetch(base+'/world/api/input',{method:'POST',headers:{Origin:base,Authorization:'Bearer '+data.token},body:JSON.stringify({sequence:1,input:{moveX:1,moveY:0}})});
   assert.equal(input.status,200);
   for(let i=0;i<12;i++)game.app.world.tick();
   assert.ok(world.point(world.active(first)).x>here.x);
   assert.ok(world.snapshot(first).monsters.length,'wildlife loaded');
   const other=await (await enter()).json();
   assert.ok(other.characterId&&other.characterId!==first);
  }finally{await game.app.close();}
 }
});
test('two duel tabs sharing a browser cookie have independent captains',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'pirates-'));
 const {app,base}=await start({directory,port:0});
 t.after(async()=>{await app.close();await rm(directory,{recursive:true,force:true});});
 const create=async()=>fetch(base+'/local/duel',{method:'POST',headers:{Origin:base,'Content-Type':'application/json',Cookie:'tw_bounty='+'a'.repeat(64)},body:'{}'}).then(r=>r.json());
 const one=await create(),two=await create();
 assert.ok(one.token&&two.token);
 assert.notEqual(one.character.id,two.character.id);
 assert.equal(app.authority.guest(one.token).id,one.character.id);
});
