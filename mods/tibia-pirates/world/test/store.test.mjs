import test from 'node:test';
import assert from 'node:assert/strict';
import {WorldStore} from '../store.mjs';
import {Worker} from 'node:worker_threads';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('MMO characters start fresh, are account-owned, and have four independent slots',()=>{
 const store=new WorldStore();try{
  const alice=store.createCharacter('account:alice',{name:'Alice Sailor',sex:'female'});
  assert.equal(alice.level,1);assert.equal(alice.hp,150);assert.equal(alice.mana,0);assert.equal(alice.capacity,400);assert.equal(alice.skills.sword.level,10);assert.deepEqual(alice.quests,{});assert.equal(alice.boat,null);
  assert.throws(()=>store.character('account:bob',alice.id),/own|found/i);
  for(const name of ['Alice Archer','Alice Smith','Alice Fisher'])store.createCharacter('account:alice',{name,sex:'female'});
  assert.throws(()=>store.createCharacter('account:alice',{name:'Fifth Sailor',sex:'female'}),/four|limit/i);
  assert.throws(()=>store.createCharacter('account:bob',{name:'Alice Sailor',sex:'male'}),/name/i);
  assert.throws(()=>store.createCharacter('account:bob',{name:'Broken Name',sex:'male',level:999}),/field|request/i);
 }finally{store.close();}
});

test('inventory moves and purchases are atomic and replay-safe, including changed replay payloads',()=>{
 const store=new WorldStore();try{
  const c=store.createCharacter('a',{name:'Cargo Keeper',sex:'male'}),bag=c.items.find(i=>i.type===1988);
  store.change('a',c.id,p=>{p.bank=100;});
  const buy=store.transact('a',c.id,'purchase:one',{item:2120},p=>{store.spend(p,50);store.addItem(p,2120,1,bag.uid);return {bought:2120};});
  assert.deepEqual(store.transact('a',c.id,'purchase:one',{item:2120},()=>{throw Error('replayed');}),buy);
  assert.throws(()=>store.transact('a',c.id,'purchase:one',{item:2554},()=>{}),/replay/i);
  const state=store.character('a',c.id);assert.equal(state.bank,50);assert.equal(state.items.filter(i=>i.type===2120).length,1);
  assert.throws(()=>store.transact('a',c.id,'purchase:two',{},p=>{store.spend(p,100);store.addItem(p,2554,1,bag.uid);}),/gold|fund/i);
  assert.equal(store.character('a',c.id).bank,50);
  assert.throws(()=>store.moveItem(state,bag.uid,bag.uid),/container|cycle/i);
 }finally{store.close();}
});

test('account activity leases prevent character duplication and deletion during play',()=>{
 const store=new WorldStore();try{
  const one=store.createCharacter('a',{name:'First Sailor',sex:'male'}),two=store.createCharacter('a',{name:'Second Sailor',sex:'female'});
  store.acquire('a',one.id,'world',0);assert.throws(()=>store.acquire('a',two.id,'world',1),/active/i);
  assert.throws(()=>store.acquire('a',one.id,'world',1),/active/i);
  assert.throws(()=>store.deleteCharacter('a',one.id,1),/online|active/i);
  store.release('a',one.id);store.deleteCharacter('a',one.id);assert.equal(store.listCharacters('a').length,1);
  assert.deepEqual(store.profile('a','fishing').id,store.profile('a','fishing').id);assert.notEqual(store.profile('a','fishing').id,store.profile('b','fishing').id);
 }finally{store.close();}
});

test('an expired crash lease no longer blocks offline appearance editing or deletion',()=>{const s=new WorldStore(),c=s.createCharacter('owner',{name:'Quiet Mariner',sex:'male'});s.acquire('owner',c.id,'world',0);s.appearance('owner',c.id,{...c.outfit,body:20},121);s.deleteCharacter('owner',c.id,121);assert.equal(s.listCharacters('owner').length,0);s.close();});

test('ticket nonces are consumed durably and cannot be reused by another service instance',()=>{
 const directory=mkdtempSync(join(tmpdir(),'pirates-nonce-')),file=join(directory,'world.sqlite');let store=new WorldStore(file);try{assert.equal(store.consumeTicket('nonce-one',100,1),true);store.close();store=new WorldStore(file);assert.equal(store.consumeTicket('nonce-one',100,1),false);store.pruneTickets(101);assert.equal(store.consumeTicket('nonce-one',200,101),true);}finally{store.close();rmSync(directory,{recursive:true,force:true});}
});

test('concurrent database connections cannot create a fifth character',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'pirates-slots-')),file=join(directory,'world.sqlite'),store=new WorldStore(file),workers=[];
 try{const jobs=Array.from({length:4},(_,i)=>{let ready;const waiting=new Promise(resolve=>{ready=resolve;}),worker=new Worker(`const {parentPort,workerData}=require('node:worker_threads');(async()=>{const {WorldStore}=await import(workerData.module);const s=new WorldStore(workerData.file);parentPort.postMessage({ready:true});parentPort.once('message',()=>{const results=workerData.names.map(name=>{try{s.createCharacter('owner',{name,sex:'male'});return {ok:true};}catch(e){return {error:e.message};}});s.close();parentPort.postMessage({results});});})();`,{eval:true,workerData:{module:new URL('../store.mjs',import.meta.url).href,file,names:['Concurrent '+String.fromCharCode(65+i)+'on','Concurrent '+String.fromCharCode(69+i)+'on']}});workers.push(worker);const result=new Promise((resolve,reject)=>{worker.on('error',reject);worker.on('message',m=>{if(m.ready)ready();else resolve(m.results);});worker.on('exit',code=>{if(code)reject(Error('Character worker exited '+code));});});return {waiting,result,worker};});
  await Promise.all(jobs.map(j=>j.waiting));jobs.forEach(j=>j.worker.postMessage('create'));const results=(await Promise.all(jobs.map(j=>j.result))).flat();assert.equal(results.filter(r=>r.ok).length,4);assert.equal(results.filter(r=>r.error?.includes('four-character')).length,4);assert.equal(store.listCharacters('owner').length,4);
 }finally{await Promise.all(workers.map(w=>w.terminate()));store.close();rmSync(directory,{recursive:true,force:true});}
});

test('a legitimate capacity reduction can be saved while new carried weight remains blocked',()=>{
 const s=new WorldStore(),c=s.createCharacter('owner',{name:'Cargo Mariner',sex:'male'});s.change('owner',c.id,d=>{d.capacity=1;});const reduced=s.character('owner',c.id);assert.equal(reduced.capacity,1);assert(s.weight(reduced)>1);assert.throws(()=>s.addItem(reduced,2120),/capacity/i);s.close();
});


test('world object queries select nearby live loot by floor and active trades by participant',()=>{const s=new WorldStore();try{for(let i=0;i<100;i++)s.putObject('corpse',{id:'far:'+i,owner:'one',position:{x:1000+i,y:1000,z:1.205},expires:200});for(const [id,x,z,expires,owner]of [['near',10,1.205,200,'one'],['floor',10,2.955,200,'one'],['expired',10,1.205,90,'one'],['other',10,1.205,200,'two']])s.putObject('corpse',{id,owner,position:{x,y:10,z},expires});assert.deepEqual(s.nearObjects('corpse',{x:10,y:10,z:1.205},5,1.2,100).map(o=>o.id).sort(),['near','other']);assert.deepEqual(s.nearObjects('corpse',{x:10,y:10,z:1.205},5,1.2,100,{owner:'one'}).map(o=>o.id),['near']);
 for(const [key,index,params] of [['near','world_object_position',[]],['owned','world_object_owner_position',['one']]]){
  const query=s.nearQueries.get(key).sourceSQL;
  const plan=s.db.prepare('EXPLAIN QUERY PLAN '+query).all('corpse',5,15,5,15,0,2.4,100,...params,64);
  assert.ok(plan.some(row=>row.detail.includes(index)),JSON.stringify(plan));
 }
 for(const [id,status,expires,ids]of [['open','open',200,['one','two']],['closed','closed',200,['one','two']],['old','open',90,['one','two']],['foreign','open',200,['three','four']]])s.putObject('trade',{id,status,expires,parties:ids.map(id=>({id}))});assert.deepEqual(s.activeTrades('one',100).map(o=>o.id),['open']);s.pruneObjects('corpse',100);assert.equal(s.object('expired'),null);assert(s.object('near'));}finally{s.close();}});
