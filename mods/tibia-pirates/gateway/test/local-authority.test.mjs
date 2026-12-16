import test from 'node:test';import assert from 'node:assert/strict';
import {createLocalAuthority} from '../../local/authority.mjs';

test('local reservations exclude matchmaking, expire, and reject forged website commands',async t=>{
  let now=100000;const app=await createLocalAuthority({now:()=>now});t.after(()=>app.close());const captain=app.createGuest();
  assert.throws(()=>app.command('forged','pirates.get'));
  assert.throws(()=>app.command(captain.token,'cb.queue'));
  assert.throws(()=>app.command(captain.token,'pirates.hero',{matchId:'bad',heroId:'captain-veyr',lock:true}));
  app.command(captain.token,'pirates.arcade',{active:true});
  assert.throws(()=>app.command(captain.token,'pirates.create',{mode:'ship-wars',crewSize:1}));
  assert.throws(()=>app.command(captain.token,'pirates.expedition',{active:true}));
  now+=61000;app.tick();app.command(captain.token,'pirates.create',{mode:'ship-wars',crewSize:1});
  assert.equal(app.command(captain.token,'pirates.get').d.crew.status,'forming');
});

test('local wardrobe validates the complete outfit, isolates captains and locks active voyages',async t=>{
 const app=await createLocalAuthority();t.after(()=>app.close());const a=app.createGuest(),b=app.createGuest();
 const outfit={looktype:147,head:78,body:94,legs:58,feet:38,addons:3};
 assert.throws(()=>app.setOutfit('forged',outfit),/captain/i);
 for(const bad of [{...outfit,looktype:999},{...outfit,head:133},{...outfit,addons:4}])assert.throws(()=>app.setOutfit(a.token,bad),/outfit|palette|addon/i);
 assert.deepEqual(app.setOutfit(a.token,outfit).outfit,outfit);assert.equal(app.guest(b.token).outfit.looktype,134);
 app.command(a.token,'pirates.expedition',{active:true});assert.throws(()=>app.setOutfit(a.token,{...outfit,body:0}),/voyage|harbor/i);
 app.command(a.token,'pirates.expedition',{active:false});assert.equal(app.setOutfit(a.token,{...outfit,body:0}).outfit.body,0);
});
test('new crews can all use the standard player and cannot claim locked pirate heroes',async t=>{
 const app=await createLocalAuthority();t.after(()=>app.close());const captains=Array.from({length:4},(_,i)=>app.createGuest('game:'+i));
 const command=(c,type,data={})=>app.command(c.token,type,data).d;
 for(const [lead,mate]of [[captains[0],captains[1]],[captains[2],captains[3]]]){const state=command(lead,'pirates.create',{mode:'ship-wars',crewSize:2});command(mate,'pirates.join',{code:state.crew.code});}
 for(const c of captains)command(c,'pirates.ready',{ready:true});for(const c of [captains[0],captains[2]])command(c,'pirates.queue');
 const match=command(captains[0],'pirates.get').match;for(const c of captains)command(c,'pirates.accept',{accept:true});
 assert.throws(()=>command(captains[0],'pirates.hero',{matchId:match.id,heroId:'corsair',lock:true}),/unlock/i);
 for(const c of captains)command(c,'pirates.hero',{matchId:match.id,heroId:'adventurer',lock:true});
 const state=command(captains[0],'pirates.get');assert.equal(state.match.status,'boarding');assert.ok(Object.values(state.match.heroes).every(id=>id==='adventurer'));assert.throws(()=>app.leaveProfile('game:0'),/locked/);assert.equal(command(captains[0],'pirates.get').match.id,match.id);
});

test('a proven game profile keeps one coordinator identity across repeated entry',async t=>{const app=await createLocalAuthority();t.after(()=>app.close());const first=app.createGuest('game:one'),second=app.createGuest('game:one');assert.equal(first.character.id,second.character.id);assert.equal(app.guests.size,1);});

test('returning a training profile uses ordinary coordinator cancellation',async t=>{const app=await createLocalAuthority();t.after(()=>app.close());const captain=app.createGuest('game:training');app.command(captain.token,'pirates.training',{mode:'ship-wars'});app.leaveProfile('game:training');assert.equal(app.command(captain.token,'pirates.get').d.crew,undefined);});
