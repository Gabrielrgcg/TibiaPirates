import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorldService} from '../server.mjs';
import {WorldStore} from '../store.mjs';
import {LocalAccounts} from '../accounts.mjs';
import {mintWorldTicket} from '../tickets.mjs';
import {PersistentWorld} from '../simulation.mjs';
import {lanternFixture} from '../../naval/test/helpers/lantern.mjs';
import {sourceToWorld} from '../../naval/src/lantern/map.mjs';

async function fixture(t,local){
 const secret='a'.repeat(40),accounts=local?new LocalAccounts(':memory:',{secret}):null,store=new WorldStore(),atlas=lanternFixture();atlas.source=s=>sourceToWorld(s,atlas.layout);atlas.data={spells:[],monsters:[],spawns:[],shop:{buy:{},sell:{}}};
 const world=new PersistentWorld({store,atlas}),service=createWorldService({world,accounts,ticketSecret:secret,local});const address=await service.listen(0),base='http://127.0.0.1:'+address.port;
 const request=async(path,body,token)=>{const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,data:await r.json()};};
 t.after(async()=>{await service.close();store.close();accounts?.close();});
 return {request,secret};
}

test('world HTTP scopes credentials, consumes entry tickets, verifies ownership, and keeps Camp characters separate',async t=>{
  const {request,secret}=await fixture(t,true);
  assert.equal((await request('/world/api/characters')).status,401);
  await request('/account/create',{account:'mariner',password:'seaworthy123'});const login=await request('/account/session',{account:'mariner',password:'seaworthy123'});assert.equal(login.status,200);
  const ticket=await request('/account/world-ticket',{scope:'manage'},login.data.token),manage=await request('/world/api/manage',{ticket:ticket.data.ticket});assert.equal(manage.status,200);
  assert.equal((await request('/world/api/manage',{ticket:ticket.data.ticket})).status,401);
  assert.deepEqual((await request('/world/api/characters',undefined,manage.data.token)).data.characters,[]);
  const made=await request('/world/api/characters',{name:'Test Mariner',sex:'male'},manage.data.token);assert.equal(made.status,200);
  assert.equal((await request('/world/api/characters',undefined,login.data.token)).status,401);
  const foreign=mintWorldTicket({account:'local:999',scope:'world',characterId:made.data.character.id},secret,Math.floor(Date.now()/1000));assert.equal((await request('/world/api/enter',{ticket:foreign})).status,400);
  const entry=await request('/account/world-ticket',{scope:'world',characterId:made.data.character.id},login.data.token),entered=await request('/world/api/enter',{ticket:entry.data.ticket});assert.equal(entered.status,200);
  assert.equal((await request('/world/api/input',{sequence:1,input:{innate:true}},entered.data.token)).status,400);
  assert.equal((await request('/world/api/input',{sequence:2,input:{moveX:1,moveY:0}},entered.data.token)).status,200);
  assert.equal((await request('/api/characters')).status,404);
});

test('hosted Camp accounts create an independent pirate and return through a fresh roster ticket', async t => {
 const {request, secret} = await fixture(t, false);
 async function openRoster(account) {
  const ticket = mintWorldTicket({account, scope:'manage'}, secret, Math.floor(Date.now()/1000));
  const result = await request('/world/api/manage', {ticket});
  assert.equal(result.status, 200);
  return result.data.token;
 }
 const account = 'camp:test:42';
 const first = await openRoster(account);
 const characters = token => request('/world/api/characters', undefined, token);
 assert.deepEqual((await characters(first)).data.characters, []);
 const made = await request('/world/api/characters', {name:'First Mariner',sex:'female'}, first);
 assert.equal(made.status, 200);
 const characterId = made.data.character.id;
 assert.equal((await request('/world/api/manage-end', {}, first)).status, 200);
 assert.equal((await characters(first)).status, 401);

 const returning = await openRoster(account);
 const roster = (await characters(returning)).data.characters;
 assert.deepEqual(roster.map(c=>[c.id,c.name]), [[characterId,'First Mariner']]);
 const other = await openRoster('camp:test:77');
 assert.deepEqual((await characters(other)).data.characters, []);
 assert.equal((await request('/world/api/entry-ticket', {characterId}, other)).status, 400);
 const entry = await request('/world/api/entry-ticket', {characterId}, returning);
 assert.equal(entry.status, 200);
 const entered = await request('/world/api/enter', entry.data);
 assert.equal(entered.status, 200);
 assert.equal(entered.data.characterId, characterId);
 assert.equal((await request('/world/api/enter', entry.data)).status, 401);
});
