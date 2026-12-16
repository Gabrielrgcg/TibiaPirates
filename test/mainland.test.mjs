import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {start} from '../start.mjs';

const campRoot=process.env.PIRATES_CAMP_ROOT;
test('private launcher rejects missing data instead of silently starting the island',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'pirates-missing-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 await assert.rejects(async()=>{
  const {app}=await start({directory,port:0,campRoot:directory});
  await app.close();
 },/TibiaCamp/);
});
test('private account can enter the complete world and switch to all three careers',{skip:!campRoot,timeout:120000},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'pirates-mainland-'));
 const {app,base}=await start({directory,port:0,campRoot});
 t.after(async()=>{await app.close();await rm(directory,{recursive:true,force:true});});
 let cookie='';
 const get=(path,options={})=>fetch(base+path,{redirect:'manual',...options,headers:{Origin:base,Cookie:cookie,...options.headers}});
 const send=async(path,data,token)=>{
  const r=await get(path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(data)});
  const result=await r.json();assert.equal(r.status,200,result.error);
  if(r.headers.has('set-cookie')){
   assert.match(r.headers.get('set-cookie'),/HttpOnly; SameSite=Strict/i);
   const next=r.headers.get('set-cookie').split(';')[0];
   cookie=[...cookie.split('; ').filter(x=>x&&x.split('=')[0]!==next.split('=')[0]),next].join('; ');
  }
  return result;
 };
 assert.match(await (await get('/')).text(),/Log in/);
 assert.equal((await get('/account/create',{method:'POST',headers:{Origin:'https://elsewhere.example'}})).status,403);
 for(const path of ['/world/','/training','/deepwater','/solo'])assert.equal((await get(path)).status,302);
 assert.equal((await get('/assets/860/Tibia.dat')).status,401);
 const login={account:'testcaptain',password:randomBytes(18).toString('hex')};
 await send('/account/create',login);
 assert.equal((await send('/account/session',login)).token,undefined);
 const html=await (await get('/')).text();
 for(const label of ['Open Tibia World','Naval Wars','Deepsea Fishing','Arcade','Rookgaard'])assert.ok(html.includes(label));
 const {token}=await send('/world/api/manage',await send('/account/world-ticket',{scope:'manage'}));
 const {character}=await send('/world/api/characters',{name:'Avelyn',sex:'female'},token);
 const entered=await send('/world/api/enter',await send('/world/api/entry-ticket',{characterId:character.id},token));
 assert.equal(app.world.atlas.profile.id,'pirates-world');
 assert.ok(app.world.atlas.cities.some(c=>c.name==='Thais'));
 assert.ok(app.world.atlas.data.spawns.length>1000);
 for(const path of ['/assets/860/Tibia.dat','/assets/860/Tibia.spr','/world/held-items/index.json','/pirates/modules/naval/assets/outfits/134.glb','/pirates/modules/world/web/assets/creatures/rat-animated.glb','/world/ui/skin/rounded.otf']){
  const r=await get(path,{method:'HEAD'});assert.equal(r.status,200,path);
 }
 await send('/world/api/logout',{},entered.token);
 for(const [kind,path] of [['ship-wars','/training'],['arcade','/solo'],['fishing','/deepwater']]){
  assert.equal((await send('/world/api/game',{kind},token)).path,path);
  assert.equal((await get(path)).status,200);
  await send('/world/api/return',{},token);
 }
 await get('/account/session',{method:'DELETE'});
 assert.equal((await get('/world/')).status,302);
 await send('/account/session',login);
 const manage=await send('/world/api/manage',await send('/account/world-ticket',{scope:'manage'}));
 const roster=await (await get('/world/api/characters',{headers:{Authorization:'Bearer '+manage.token}})).json();
 assert.equal(roster.characters[0].name,character.name);
 await get('/account/session',{method:'DELETE'});
 const other={account:'secondcaptain',password:randomBytes(18).toString('hex')};
 await send('/account/create',other);await send('/account/session',other);
 const second=await send('/world/api/manage',await send('/account/world-ticket',{scope:'manage'}));
 const headers={Authorization:'Bearer '+second.token};
 const separate=await (await get('/world/api/characters',{headers})).json();
 assert.deepEqual(separate.characters,[]);
 const denied=await get('/world/api/entry-ticket',{method:'POST',headers,body:JSON.stringify({characterId:character.id})});
 assert.notEqual(denied.status,200);
});
