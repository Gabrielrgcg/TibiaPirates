import test from 'node:test';
import assert from 'node:assert/strict';
import {collectionSpecies,captureAdvice,rewardPresentation} from '../src/presentation.mjs';
import {CareerStore} from '../src/career-store.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {join,resolve,sep} from 'node:path';
import {tmpdir} from 'node:os';

test('collection is ordered by length with stable name ties, filters ownership and search',()=>{
 const counts=[{speciesId:'sea-leviathan',count:1},{speciesId:'sea-ocean-sunfish',count:2}];
 assert.deepEqual(collectionSpecies(counts).map(s=>s.id),['sea-ocean-sunfish','sea-leviathan']);
 assert.equal(collectionSpecies(counts,{search:'LEVI',descending:true})[0].length,28);
 assert.equal(collectionSpecies(counts,{all:true}).length,20);
 assert.ok(captureAdvice({length:2}).includes('full health'));
 assert.ok(captureAdvice({length:8}).includes('25%'));
});
test('reward presentation waits for personal receipts and suppresses training and failed voyages',()=>{
 assert.equal(rewardPresentation({phase:'finished',competition:true,result:{}}).status,'pending');
 for(const reason of ['sunk','cancelled'])assert.equal(rewardPresentation({phase:'finished',result:{reason}}).status,'empty');
 assert.equal(rewardPresentation({phase:'finished',result:{personal:{coins:0,chests:[]}}},true).status,'training');
 assert.equal(rewardPresentation({phase:'finished',result:{personal:{coins:3,chests:[{coins:3}]}}}).status,'ready');
});
test('collection counts full receipt history, stays character scoped across legacy wallets and caches reads',()=>{
 const store=new CareerStore();try{
  store.load('account:42');store.bindCharacter('7',42);store.bindCharacter('8',42);
  for(let i=0;i<105;i++)store.settle({id:'v'+i,participants:['7'],catches:[{creatureId:'c'+i,speciesId:'sea-ocean-sunfish',value:10}]},()=>1);
  const first=store.load('7');assert.equal(first.chests.length,100);assert.deepEqual(first.catchCollection,[{speciesId:'sea-ocean-sunfish',count:105}]);
  assert.equal(store.load('7').catchCollection,first.catchCollection);
  assert.deepEqual(store.load('8').catchCollection,[]);
  store.settle({id:'v104',participants:['7'],catches:[{creatureId:'c104',speciesId:'sea-ocean-sunfish',value:10}]},()=>0);
  assert.deepEqual(store.load('7').catchCollection,first.catchCollection);
 }finally{store.close();}
});
test('chest receipts remember first unlock versus duplicate copies and never reroll',()=>{
 const store=new CareerStore();try{
  const result=i=>({id:'v'+i,participants:['a','b'],catches:[{creatureId:'fish'+i,speciesId:'sea-bluefin-tuna',value:11}]});
  store.settle(result(1),()=>0);store.settle(result(2),()=>0);
  assert.equal(store.receipt('v1','a').chests[0].newCard,true);
  assert.equal(store.receipt('v2','a').chests[0].copies,2);
  assert.equal(store.receipt('v2','a').chests[0].newCard,false);
  store.settle(result(2),()=>{throw Error('must not reroll');});
  assert.deepEqual(store.load('b').catchCollection,[{speciesId:'sea-bluefin-tuna',count:2}]);
 }finally{store.close();}
});
test('collection cache observes other SQLite connections, restart and rolled-back receipts',()=>{
 const directory=mkdtempSync(join(tmpdir(),'pirates-collection-')),path=join(directory,'career.sqlite');let a=new CareerStore(path),b=new CareerStore(path);
 try{
  assert.deepEqual(a.load('player').catchCollection,[]);
  b.settle({id:'external',participants:['player'],catches:[{creatureId:'fish',speciesId:'sea-bluefin-tuna',value:12}]},()=>1);
  assert.deepEqual(a.load('player').catchCollection,[{speciesId:'sea-bluefin-tuna',count:1}]);
  assert.throws(()=>a.transaction(()=>{a.marine.chest('rollback',{creatureId:'other',speciesId:'sea-ocean-sunfish'},'player',4,()=>0);assert.equal(a.load('player').catchCollection.length,2);throw Error('rollback');}),/rollback/);
  assert.deepEqual(a.load('player').catchCollection,[{speciesId:'sea-bluefin-tuna',count:1}]);
  assert.equal(a.load('player').cards.length,0);a.close();a=new CareerStore(path);
  assert.deepEqual(a.load('player').catchCollection,[{speciesId:'sea-bluefin-tuna',count:1}]);
 }finally{a.close();b.close();assert.ok(resolve(directory).startsWith(resolve(tmpdir())+sep));rmSync(directory,{recursive:true,force:true});}
});
