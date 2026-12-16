import {test} from 'node:test';import assert from 'node:assert/strict';
import {createLocalAuthority} from '../../local/authority.mjs';
test('draft shop is authoritative, refundable and frozen with hero readiness',async t=>{
 let now=100000;const a=await createLocalAuthority({now:()=>now});t.after(()=>a.close());
 const p=a.createGuest(),q=a.createGuest(),cmd=(p,type,data={})=>a.command(p.token,'pirates.'+type,data).d;
 for(const c of [p,q]){cmd(c,'create',{mode:'ship-wars',crewSize:1});cmd(c,'ready',{ready:true});cmd(c,'queue');}
 cmd(p,'accept',{accept:true});let state=cmd(q,'accept',{accept:true});const matchId=state.match.id;
 assert.equal(state.match.builds[String(q.character.id)].gold,1000);
 cmd(p,'item',{matchId,itemId:'hammer',buy:true});assert.throws(()=>cmd(p,'item',{matchId,itemId:'net',buy:true}),/one utility/i);
 state=cmd(p,'item',{matchId,itemId:'hammer',buy:false});assert.equal(state.match.builds[String(p.character.id)].gold,1000);
 state=cmd(p,'item',{matchId,itemId:'glasses',buy:true});assert.equal(state.match.builds[String(p.character.id)].gold,400);
 assert.throws(()=>cmd(p,'hero',{matchId,heroId:'nix',lock:false}),/defeat|unlock/i);
 cmd(p,'hero',{matchId,heroId:'adventurer',lock:true});
 assert.throws(()=>cmd(p,'item',{matchId,itemId:'hammer',buy:true}),/locked|ready/i);
 now+=46000;a.tick();state=cmd(q,'get');assert.equal(state.match.status,'boarding');
 const record=await a.store.match(matchId),members=record.teams.flatMap(team=>team.members);
 const buyer=members.find(m=>m.id===p.character.id),fallback=members.find(m=>m.id===q.character.id);
 assert.deepEqual(buyer.loadout,{gold:400,items:['glasses']});assert.deepEqual(fallback.loadout,{gold:600,items:['hammer']});
 assert.ok(fallback.heroId);assert.throws(()=>cmd(q,'item',{matchId,itemId:'hammer',buy:true}),/ended/i);
});
test('marine cards are ownership checked and freeze with the selected hero',async t=>{const a=await createLocalAuthority({cardUnlocks:()=>['sea-bluefin-tuna']});t.after(()=>a.close());const p=a.createGuest(),q=a.createGuest(),cmd=(p,type,data={})=>a.command(p.token,'pirates.'+type,data).d;for(const c of [p,q]){cmd(c,'create',{mode:'ship-wars',crewSize:1});cmd(c,'ready',{ready:true});cmd(c,'queue');}cmd(p,'accept',{accept:true});const state=cmd(q,'accept',{accept:true}),matchId=state.match.id;assert.doesNotThrow(()=>cmd(p,'hero',{matchId,heroId:'adventurer',cardId:'',lock:false}));assert.throws(()=>cmd(p,'hero',{matchId,heroId:'adventurer',cardId:'sea-kraken',lock:false}),/not owned/i);const picked=cmd(p,'hero',{matchId,heroId:'adventurer',cardId:'sea-bluefin-tuna',lock:true});assert.equal(picked.match.builds[String(p.character.id)].cardId,'sea-bluefin-tuna');assert.throws(()=>cmd(p,'hero',{matchId,heroId:'adventurer',cardId:'',lock:false}),/locked/i);});
