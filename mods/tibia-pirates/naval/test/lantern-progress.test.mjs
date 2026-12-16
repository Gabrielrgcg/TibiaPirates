import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {LanternStore} from '../src/lantern/store.mjs';
import {OBJECTIVES,PROJECTS,ACTIVITIES} from '../src/lantern/catalog.mjs';

test('Lantern progress is private, durable, and independent of the existing mode wallets',()=>{
 const directory=mkdtempSync(join(tmpdir(),'lantern-'));let store;
 try{
  store=new LanternStore(join(directory,'world.sqlite'));
  const first=store.load('alice');assert.equal(first.home,'rookgaard');assert.equal(first.boat,null);
  assert.throws(()=>store.complete('alice','sail-bundle'),/first|prerequisite/i);
  store.complete('alice','mara');store.complete('alice','beach-planks');
  assert.equal(store.load('bob').completed.length,0);
  store.close();store=new LanternStore(join(directory,'world.sqlite'));
  assert.ok(store.load('alice').completed.includes('beach-planks'));
  assert.equal(store.load('alice').gold,undefined);
 }finally{store?.close();rmSync(directory,{recursive:true,force:true});}
});
test('guaranteed components complete each project once and cannot be farmed by retrying',()=>{
 const store=new LanternStore();try{
  for(const objective of OBJECTIVES.filter(o=>o.chapter==='rookgaard'))store.complete('alice',objective.id);
  const before=store.load('alice');assert.equal(before.projects.length,5);assert.ok(before.boat);
  assert.deepEqual(store.complete('alice','launch-trial'),before);
  assert.equal(store.load('alice').reputation,before.reputation);
  assert.ok(PROJECTS.every(p=>before.projects.includes(p.id)));
 }finally{store.close();}
});
test('helping a veteran never skips your own prerequisite and defeats retain permanent ownership',()=>{
 const store=new LanternStore();try{
  store.complete('new','mara');assert.throws(()=>store.complete('new','hull-3'),/first|prerequisite/i);
  for(const o of OBJECTIVES.filter(o=>o.chapter==='rookgaard'))store.complete('veteran',o.id);
  store.mutate('veteran',p=>{p.cargo=7;p.collections.push('brass-lantern');});
  const p=store.recover('veteran');assert.equal(p.cargo,0);assert.ok(p.boat);assert.equal(p.projects.length,5);
  assert.ok(p.collections.includes('brass-lantern'));assert.equal(p.location,'rookgaard');
 }finally{store.close();}
});
test('activity admission reserves a safe return and never grants an undiscovered port',()=>{
 const store=new LanternStore();try{
  assert.throws(()=>store.reserve('alice','arcade'),/discover|reach/i);
  store.mutate('alice',p=>{p.ports.push('thais');p.location='thais';p.home='thais';});
  const lease=store.reserve('alice','arcade');assert.equal(lease.activity,'arcade');
  assert.throws(()=>store.reserve('alice','fishing'),/active|return/i);
  const returned=store.returnFromActivity('alice');assert.equal(returned.location,'thais');assert.equal(returned.activity,null);
  assert.deepEqual(Object.keys(ACTIVITIES).sort(),['arcade','fishing','pvp']);
 }finally{store.close();}
});
test('contracts pay once, cool down, and lose only their unsecured delivery on defeat',()=>{
 const store=new LanternStore();try{
  store.mutate('alice',p=>{p.completed.push('thais-arrival');p.location=p.home='thais';p.ports.push('thais');});
  store.acceptContract('alice','lost-cargo',1000);store.contractVisit('alice','thais-clue',1100);
  assert.equal(store.load('alice').cargo,1);store.reserve('alice','arcade');store.returnFromActivity('alice');assert.equal(store.load('alice').cargo,1);
  const before=store.load('alice').salvage;store.contractVisit('alice','elian',1200);assert.equal(store.load('alice').salvage,before+80);
  assert.throws(()=>store.contractVisit('alice','elian',1300),/No active/);assert.throws(()=>store.acceptContract('alice','lost-cargo',1300),/resting/);
  store.acceptContract('alice','lost-cargo',400000);store.contractVisit('alice','thais-clue',400100);store.recover('alice');
  assert.equal(store.load('alice').contract,null);assert.equal(store.load('alice').salvage,before+80);
 }finally{store.close();}
});
test('world shipyard edits are atomic, revisioned separately from position checkpoints, and use only salvage',()=>{
 const store=new LanternStore();try{
  for(const o of OBJECTIVES.filter(o=>o.chapter==='rookgaard'))store.complete('alice',o.id);
  const before=store.load('alice');assert.throws(()=>store.refit('alice',0,[{action:'expand',axis:'length'}]),/salvage/);
  assert.equal(store.load('alice').boat.length,before.boat.length);
  store.mutate('alice',p=>{p.salvage=10000;p.position={x:122,y:54,z:1.205};});
  const result=store.refit('alice',0,[{action:'expand',axis:'length'}]);assert.equal(result.boat.length,8);assert.equal(result.boatRevision,1);assert.ok(result.salvage<10000);
  assert.throws(()=>store.refit('alice',0,[{action:'expand',axis:'length'}]),/changed/);assert.equal(store.load('alice').gold,undefined);
 }finally{store.close();}
});
test('public salvage events reward each eligible captain once without exhausting another captain’s share',()=>{
 const store=new LanternStore();try{
  assert.throws(()=>store.claimEvent('new','floating-salvage',1),/mainland|crossing/);
  for(const id of ['alice','bob'])store.mutate(id,p=>p.completed.push('thais-arrival'));
  store.claimEvent('alice','floating-salvage',1);const amount=store.load('alice').salvage;
  assert.ok(amount>0);assert.throws(()=>store.claimEvent('alice','floating-salvage',1),/already/);
  store.claimEvent('bob','floating-salvage',1);assert.equal(store.load('bob').salvage,amount);
 }finally{store.close();}
});
