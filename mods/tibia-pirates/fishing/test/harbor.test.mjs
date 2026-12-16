import test from 'node:test';
import assert from 'node:assert/strict';
import * as harbor from '../src/harbor.mjs';
const captain={seatId:'captain'},mate={seatId:'mate'};
const room={captain:true,members:[{id:'captain',name:'Captain',ready:false,connected:true},{id:'mate',name:'Mira',ready:false,connected:true}]};
test('departure names waiting crewmates and keeps a Ready control visible for the captain',()=>{
 const markup=harbor.harborDeparture({room,session:captain,escape:s=>s});
 assert.match(markup,/data-action="ready"/);assert.match(markup,/Mira/);assert.match(markup,/data-action="start"[^>]*disabled/);
});
test('crewmates have an explicit readiness action and cannot cast off',()=>{
 const markup=harbor.harborDeparture({room:{...room,captain:false},session:mate,escape:s=>s});
 assert.match(markup,/data-action="ready"/);assert.doesNotMatch(markup,/data-action="start"/);
});
test('disconnected humans are visibly absent and do not block a bot-crewed captain',()=>{
 const markup=harbor.harborDeparture({room:{...room,members:[room.members[0],{...room.members[1],connected:false}]},session:captain,escape:s=>s});
 assert.doesNotMatch(markup,/data-action="start"[^>]*disabled/);assert.match(markup,/confirms your readiness/);
});
test('one cast-off action confirms readiness before requesting departure on the existing server contract',async()=>{
 const calls=[];const result=await harbor.departExpedition({command:async(action,body)=>{calls.push([action,body]);return {state:{phase:action==='start'?'live':'harbor'}};}});
 assert.deepEqual(calls,[['ready',{ready:true}],['start',{}]]);assert.equal(result.state.phase,'live');
});
test('a failed readiness confirmation never sends start or retries a submission',async()=>{
 const calls=[];await assert.rejects(harbor.departExpedition({command:async action=>{calls.push(action);throw Error('Connection lost');}}),/Connection lost/);assert.deepEqual(calls,['ready']);
});
test('departure failure keeps the authoritative restriction and never resubmits',async()=>{
 const calls=[];await assert.rejects(harbor.departExpedition({command:async action=>{calls.push(action);if(action==='start')throw Error('Mira is not ready.');return {};}}),/Mira is not ready/);assert.deepEqual(calls,['ready','start']);
});
