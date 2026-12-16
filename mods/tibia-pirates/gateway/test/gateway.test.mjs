import {finishSinkingAftermath} from '../../naval/test/helpers/sinking-aftermath.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPiratesGateway } from '../server.mjs';
const member=id=>({id,heroId:'adventurer',heroUnlocks:['corsair','cutthroat','buccaneer','marauder','quartermaster'],loadout:{gold:1000,items:[]},name:`Sailor ${id}`,outfit:{looktype:128,head:1,body:2,legs:3,feet:4,addons:0}});

test('account game reservations remain required after a public match issues its session token',async t=>{
 let valid=true;const id='7'.repeat(32),ticket='8'.repeat(64),player={...member(1),profileId:'game:profile-one'},record={id,mode:'ship-wars',crewSize:1,status:'boarding',teams:[{id:'azure',members:[player]},{id:'coral',members:[member(2)]}]},app=createPiratesGateway({autoTick:false,validateProfileIdentity:(identity,mode)=>valid&&identity===player.profileId&&mode==='ship-wars',store:{authorize:async()=>player,match:async()=>record}});const address=await app.listen(0);t.after(()=>app.close());const base='http://127.0.0.1:'+address.port+'/matches/'+id+'/api/',post=(action,token,body={})=>fetch(base+action,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
 const response=await post('session',ticket);assert.equal(response.status,201);const session=await response.json();valid=false;assert.equal((await post('input',session.token,{sequence:1,input:{moveX:1}})).status,403);assert.equal((await post('session',ticket)).status,403);
});

for(const mode of ['fishing'])test(`${mode} entry applies the chosen hero before boarding and keeps damaged reconnects intact`,async t=>{
  const id='3'.repeat(32),ticket='4'.repeat(64),record={id,mode,crewSize:1,status:'boarding',teams:[{id:'azure',members:[member(1)]},{id:'coral',members:[member(2)]}]};
  const app=createPiratesGateway({autoTick:false,store:{authorize:async()=>member(1),match:async()=>record}});
  const address=await app.listen(0);t.after(()=>app.close());const base=`http://127.0.0.1:${address.port}/matches/${id}/api/`;
  const post=(action,token,data={})=>fetch(base+action,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(data)});
  assert.equal((await post('session',ticket,{heroId:'constructor'})).status,400);
  const joined=await(await post('session',ticket,{heroId:'cutthroat'})).json(),actor=app.active.get(id).match.crew.find(a=>a.id===joined.seatId);
  assert.equal(actor.heroId,'cutthroat');assert.equal(actor.hp,140);assert.equal(joined.state.phase,'boarding');
  assert.equal((await post('hero',joined.token,{heroId:'marauder'})).status,200);assert.equal(actor.hp,85);
  actor.hp=42;
  const rejoined=await(await post('session',ticket,{heroId:'cutthroat'})).json();
  assert.equal(rejoined.seatId,joined.seatId);assert.equal(actor.hp,42);assert.equal(actor.heroId,'marauder');
  assert.equal((await post('hero',rejoined.token,{heroId:'corsair'})).status,409);
});
test('public ticket gateway locks seats, preserves reconnect state, and records once',async t=>{
  let now=100000,completed=0;const id='a'.repeat(32),tokens=['b'.repeat(64),'c'.repeat(64)];
  const record={id,mode:'ship-wars',crewSize:1,status:'boarding',teams:[{id:'azure',members:[member(1)]},{id:'coral',members:[member(2)]}]};
  const app=createPiratesGateway({autoTick:false,now:()=>now,store:{authorize:async(_,token)=>tokens.includes(token)?member(tokens.indexOf(token)+1):null,match:async()=>record,heartbeat:async()=>{},running:async()=>{},complete:async()=>{completed++;}}});
  const address=await app.listen(0);t.after(()=>app.close());const base=`http://127.0.0.1:${address.port}/matches/${id}/api/`;
  const post=(action,token,data={})=>fetch(base+action,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(data)});
  assert.equal((await post('session','forged')).status,401);
  const a=await(await post('session',tokens[0],{team:'coral'})).json();assert.equal(a.team,'azure');assert.equal(a.state.crew.length,2);
  assert.equal((await post('seat',a.token,{team:'coral'})).status,403);
  const actor=app.active.get(id).match.crew.find(c=>c.playerId==='1');actor.hp=42;
  await post('leave',a.token);const rejoined=await(await post('session',tokens[0])).json();assert.equal(rejoined.seatId,a.seatId);assert.equal(actor.hp,42);assert.equal(actor.bot,false);
  const b=await(await post('session',tokens[1])).json();
  const controllers=[];t.after(()=>controllers.forEach(c=>c.abort()));
  for(const token of [rejoined.token,b.token]){const controller=new AbortController();controllers.push(controller);assert.equal((await fetch(base+'events?session='+token,{signal:controller.signal})).status,401,'a session in the query string is refused');const response=await fetch(base+'events',{headers:{Authorization:`Bearer ${token}`},signal:controller.signal});const reader=response.body.getReader();const first=await reader.read();assert.match(new TextDecoder().decode(first.value),/"publicMatch":true/);}
  await app.tick();assert.equal(app.active.get(id).status,'running');
  app.active.get(id).match.finish('azure');finishSinkingAftermath(app.active.get(id).match);await app.tick();await app.tick();assert.equal(completed,1);
});
test('boarding failure cancels without filling missing seats',async t=>{
  let now=100000,result;const id='d'.repeat(32),token='e'.repeat(64);
  const app=createPiratesGateway({autoTick:false,now:()=>now,store:{authorize:async()=>member(1),match:async()=>({id,mode:'fishing',crewSize:1,status:'boarding',teams:[{id:'azure',members:[member(1)]},{id:'coral',members:[member(2)]}]}),heartbeat:async()=>{},running:async()=>{},complete:async r=>{result=r;}}});
  const address=await app.listen(0);t.after(()=>app.close());await fetch(`http://127.0.0.1:${address.port}/matches/${id}/api/session`,{method:'POST',headers:{Authorization:`Bearer ${token}`},body:'{}'});
  now+=30000;await app.tick();assert.equal(result.status,'cancelled');assert.equal(result.reason,'boarding-timeout');assert.equal(app.active.get(id).match.bots,false);assert.equal(app.active.get(id).match.phase,'finished');
});
test('gateway startup recovers interrupted records before advertising health',async t=>{
  const calls=[];const app=createPiratesGateway({autoTick:false,store:{recover:async()=>calls.push('recover'),heartbeat:async()=>calls.push('healthy')}});
  await app.listen(0);t.after(()=>app.close());assert.deepEqual(calls,['recover','healthy']);
});

test('a duplicate gateway cannot recover records owned by the listening host',async t=>{
  const first=createPiratesGateway({autoTick:false,store:{}});
  const address=await first.listen(0);t.after(()=>first.close());
  let recoveries=0;
  const second=createPiratesGateway({autoTick:false,store:{recover:async()=>recoveries++}});
  await assert.rejects(second.listen(address.port),{code:'EADDRINUSE'});
  assert.equal(recoveries,0);
});
test('an authority cancellation stops an existing simulation without inventing a result',async t=>{
  let status='boarding',now=100000,writes=0;const id='f'.repeat(32),token='a'.repeat(64);
  const app=createPiratesGateway({autoTick:false,now:()=>now,store:{authorize:async()=>member(1),match:async()=>({id,status,mode:'ship-wars',crewSize:1,teams:[{id:'azure',members:[member(1)]},{id:'coral',members:[member(2)]}]}),heartbeat:async()=>{},complete:async()=>writes++}});
  const address=await app.listen(0);t.after(()=>app.close());await fetch(`http://127.0.0.1:${address.port}/matches/${id}/api/session`,{method:'POST',headers:{Authorization:`Bearer ${token}`},body:'{}'});
  app.active.get(id).match.finish('azure');assert.equal(app.active.get(id).match.phase,'aftermath');
  status='cancelled';now+=1000;await app.tick();assert.equal(app.active.get(id).status,'cancelled');assert.equal(app.active.get(id).match.phase,'finished');assert.equal(writes,0);
});

test('five authenticated crews of five board a shared competition without AI',async t=>{
  const id='1'.repeat(32),tokens=new Map(),teams=Array.from({length:5},(_,n)=>({id:`crew-${n}`,members:Array.from({length:5},(_,seat)=>member(n*5+seat+1))}));
  for(const team of teams)for(const p of team.members)tokens.set(p.id.toString(16).padStart(64,'0'),p);
  const app=createPiratesGateway({autoTick:false,store:{authorize:async(_,token)=>tokens.get(token),match:async()=>({id,mode:'fishing',crewSize:5,status:'boarding',teams}),running:async()=>{}}});
  await app.listen(0);t.after(()=>app.close());const base=`http://127.0.0.1:${app.server.address().port}/matches/${id}/api/`;
  const controllers=[];t.after(()=>controllers.forEach(c=>c.abort()));
  for(const token of tokens.keys()){
    const session=await(await fetch(base+'session',{method:'POST',headers:{Authorization:`Bearer ${token}`},body:'{}'})).json();
    const controller=new AbortController();controllers.push(controller);
    const events=await fetch(base+'events',{headers:{Authorization:`Bearer ${session.token}`},signal:controller.signal});await events.body.getReader().read();
  }
  await app.tick();const entry=app.active.get(id);
  assert.equal(entry.status,'running');assert.equal(entry.match.ships.length,5);assert.equal(entry.match.crew.length,25);
  assert.ok(entry.match.crew.every(a=>a.playerId&&!a.bot));assert.equal(entry.match.snapshot().standings.length,5);
});

test('a fully disconnected crew forfeits after sixty seconds',async t=>{
  let now=100000,outcome;const id='2'.repeat(32),tokens=['3'.repeat(64),'4'.repeat(64)],teams=[{id:'azure',members:[member(1)]},{id:'coral',members:[member(2)]}];
  const app=createPiratesGateway({autoTick:false,now:()=>now,store:{authorize:async(_,token)=>member(tokens.indexOf(token)+1),match:async()=>({id,mode:'ship-wars',crewSize:1,status:'boarding',teams}),running:async()=>{},complete:async record=>{outcome=record;}}});
  await app.listen(0);t.after(()=>app.close());const base=`http://127.0.0.1:${app.server.address().port}/matches/${id}/api/`,sessions=[],controllers=[];
  t.after(()=>controllers.forEach(c=>c.abort()));
  for(const token of tokens){const session=await(await fetch(base+'session',{method:'POST',headers:{Authorization:`Bearer ${token}`},body:'{}'})).json();sessions.push(session);const controller=new AbortController();controllers.push(controller);const events=await fetch(base+'events',{headers:{Authorization:`Bearer ${session.token}`},signal:controller.signal});await events.body.getReader().read();}
  await app.tick();await fetch(base+'leave',{method:'POST',headers:{Authorization:`Bearer ${sessions[0].token}`},body:'{}'});
  now+=59999;await app.tick();assert.equal(outcome,undefined);
  now++;await app.tick();assert.equal(outcome,undefined);assert.equal(app.active.get(id).match.winner,'coral');
  finishSinkingAftermath(app.active.get(id).match);await app.tick();assert.equal(outcome.winner,'coral');assert.equal(outcome.status,'finished');
});

// L92 training: one human against a bot fleet, no rating, no history, no rewards.
test('a TFS-approved training match seats one human, fills both ships with bots and records an unranked outcome',async t=>{
  let now=100000,outcome,running=0;const id='9'.repeat(32),token='8'.repeat(64);
  const record={id,mode:'ship-wars',training:true,crewSize:1,status:'boarding',teams:[{id:'azure',members:[member(1)]},{id:'coral',members:[]}]};
  const app=createPiratesGateway({autoTick:false,now:()=>now,store:{authorize:async(_,tk)=>tk===token?member(1):null,match:async()=>record,heartbeat:async()=>{},running:async()=>{running++;},complete:async r=>{outcome=r;}}});
  await app.listen(0);t.after(()=>app.close());const base=`http://127.0.0.1:${app.server.address().port}/matches/${id}/api/`;
  const session=await(await fetch(base+'session',{method:'POST',headers:{Authorization:`Bearer ${token}`},body:'{}'})).json();
  assert.equal(session.state.training,true);assert.equal(session.team,'azure');
  const entry=app.active.get(id);assert.equal(entry.match.bots,true);assert.equal(entry.match.crew.length,10);
  assert.equal(entry.match.crew.filter(a=>!a.bot).length,1);
  const controller=new AbortController();t.after(()=>controller.abort());
  const events=await fetch(base+'events',{headers:{Authorization:'Bearer '+session.token},signal:controller.signal});await events.body.getReader().read();
  await app.tick();assert.equal(entry.status,'running');assert.equal(running,1);
  entry.match.finish('azure');finishSinkingAftermath(entry.match);await app.tick();
  assert.equal(outcome.training,true);assert.equal(outcome.ranked,false);assert.equal(outcome.status,'finished');
});
test('a forged training roster with two humans or a fishing training record is refused',async t=>{
  const id='7'.repeat(32),token='6'.repeat(64);let record;
  const app=createPiratesGateway({autoTick:false,store:{authorize:async()=>member(1),match:async()=>record,heartbeat:async()=>{}}});
  await app.listen(0);t.after(()=>app.close());const url=`http://127.0.0.1:${app.server.address().port}/matches/${id}/api/session`;
  record={id,mode:'ship-wars',training:true,crewSize:1,status:'boarding',teams:[{id:'azure',members:[member(1)]},{id:'coral',members:[member(2)]}]};
  assert.equal((await fetch(url,{method:'POST',headers:{Authorization:`Bearer ${token}`},body:'{}'})).status,409);
  record={...record,mode:'fishing',teams:[{id:'azure',members:[member(1)]},{id:'coral',members:[]}]};
  assert.equal((await fetch(url,{method:'POST',headers:{Authorization:`Bearer ${token}`},body:'{}'})).status,409);
});
test('quitting training ends it at once as cancelled, without a winner',async t=>{
  let outcome;const id='5'.repeat(32),token='4'.repeat(64);
  const record={id,mode:'ship-wars',training:true,crewSize:1,status:'boarding',teams:[{id:'azure',members:[member(1)]},{id:'coral',members:[]}]};
  const app=createPiratesGateway({autoTick:false,store:{authorize:async()=>member(1),match:async()=>record,heartbeat:async()=>{},running:async()=>{},complete:async r=>{outcome=r;}}});
  await app.listen(0);t.after(()=>app.close());const base=`http://127.0.0.1:${app.server.address().port}/matches/${id}/api/`;
  const session=await(await fetch(base+'session',{method:'POST',headers:{Authorization:`Bearer ${token}`},body:'{}'})).json();
  assert.equal((await fetch(base+'leave',{method:'POST',headers:{Authorization:`Bearer ${session.token}`},body:'{}'})).status,200);
  assert.equal(outcome.status,'cancelled');assert.equal(outcome.reason,'training-ended');assert.equal(outcome.training,true);assert.equal(outcome.winner??null,null);
});
