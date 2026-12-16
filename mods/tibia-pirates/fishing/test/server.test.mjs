import test from 'node:test';import assert from 'node:assert/strict';import {createFishingServer,piratesTicketResolver} from '../server.mjs';import * as fishingServer from '../server.mjs';
import http from 'node:http';
async function setup(t,options={}){const app=createFishingServer({resolveHeroUnlocks:async()=>['corsair','cutthroat','buccaneer','marauder','quartermaster'],...options});const address=await app.listen(0);t.after(()=>app.close());const base='http://127.0.0.1:'+address.port;const post=async(path,body={},token,cookie)=>{const r=await fetch(base+'/api/'+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)});return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};};return {app,base,post};}

test('last captain abandoning closes the deployed net without awarding an unfinished voyage',async t=>{
 const {post,app}=await setup(t),session=await post('session',{embark:true,heroId:'buccaneer'}),w=app.rooms.get(session.body.room.code).match,s=w.ships[0];
 w.sternNets.deploy(s);const identity=w.participants[0];
 assert.equal((await post('leave',{abandon:true},session.body.token)).status,200);
 assert.equal(w.phase,'finished');assert.equal(w.result.reason,'cancelled');assert.equal(s.sternNet.phase,'stowed');assert.equal(app.store.load(identity).coins,0);
});

test('first-time fishing prepares a net and preserves an explicitly saved repair utility',async t=>{
 const {post}=await setup(t),first=await post('session',{embark:false});
 assert.equal(first.body.state.crew.find(a=>a.id===first.body.seatId).heroLoadout.itemId,'net');
 await post('hero',{heroId:'corsair',heroLoadout:{cardId:null,itemId:'hammer'}},first.body.token);
 await post('leave',{abandon:true},first.body.token);
 const next=await post('session',{embark:false},undefined,first.cookie);
 assert.equal(next.body.state.crew.find(a=>a.id===next.body.seatId).heroLoadout.itemId,'hammer');
});
test('harbor-first captain casts off once, waits for crewmates, and loadout edits clear readiness',async t=>{
 const {post}=await setup(t),a=await post('session',{embark:false,heroLoadout:{itemId:'net',cardId:null}});
 assert.equal(a.body.state.phase,'harbor');assert.equal(a.body.room.members[0].ready,false);
 const b=await post('session',{roomCode:a.body.room.code,embark:false});
 assert.equal((await post('start',{},a.body.token)).status,400);
 await post('ready',{ready:true},b.body.token);
 const edited=await post('hero',{heroId:'quartermaster',heroLoadout:{itemId:'net',cardId:null}},b.body.token);
 assert.equal(edited.body.room.members.find(m=>m.id===b.body.seatId).ready,false);
 await post('ready',{ready:true},b.body.token);
 const departed=await post('start',{},a.body.token);assert.equal(departed.status,200);assert.equal(departed.body.state.phase,'live');
 assert.equal((await post('hero',{heroId:'corsair'},b.body.token)).status,400);
});

test('choosing an entry hero departs automatically and reconnecting cannot heal or change it',async t=>{
  const {post}=await setup(t);
  assert.equal((await post('session',{embark:true,heroId:'constructor'})).status,400);
  const joined=await post('session',{name:'Runner',heroId:'marauder',embark:true});
  assert.equal(joined.status,200);assert.equal(joined.body.state.phase,'live');
  const a=joined.body.state.crew.find(a=>a.id===joined.body.seatId);assert.equal(a.heroId,'marauder');assert.equal(a.hp,85);
  const resumed=await post('session',{heroId:'cutthroat',embark:true},undefined,joined.cookie);
  assert.equal(resumed.status,200);assert.equal(resumed.body.state.crew.find(a=>a.id===joined.body.seatId).heroId,'marauder');
});
test('deliberate abandonment releases the old voyage so the same captain can choose a new hero and utility',async t=>{
 const {post,app}=await setup(t),first=await post('session',{heroId:'marauder',embark:true,heroLoadout:{cardId:null,itemId:'hammer'}}),old=app.rooms.get(first.body.room.code);
 assert.equal((await post('leave',{abandon:true},first.body.token)).status,200);
 assert.equal((await post('input',{sequence:1,input:{}},first.body.token)).status,401);
 const next=await post('session',{heroId:'buccaneer',embark:true,heroLoadout:{cardId:null,itemId:'net'}},undefined,first.cookie);
 assert.equal(next.status,200);assert.notEqual(next.body.state.id,first.body.state.id);
 const actor=next.body.state.crew.find(a=>a.id===next.body.seatId);assert.equal(actor.heroId,'buccaneer');assert.equal(actor.heroLoadout.itemId,'net');
 assert.ok(!app.rooms.has(old.code),'an empty abandoned expedition must stop');
});
test('abandoning one seat preserves crewmates while removing only that player from reconnect and unpaid rewards',async t=>{
 const {post,app}=await setup(t),a=await post('session'),b=await post('session',{roomCode:a.body.room.code}),room=app.rooms.get(a.body.room.code);
 await post('ready',{},a.body.token);await post('ready',{},b.body.token);await post('start',{},a.body.token);
 const identity=room.match.crew.find(c=>c.id===a.body.seatId).playerId,other=room.match.crew.find(c=>c.id===b.body.seatId).playerId;
 assert.equal((await post('leave',{abandon:true},a.body.token)).status,200);assert.equal(room.match.phase,'live');
 assert.deepEqual(room.match.participants,[other]);assert.ok(!room.match.crew.some(c=>c.playerId===identity));assert.equal(room.captain,other);
 const next=await post('session',{heroId:'buccaneer'},undefined,a.cookie);assert.notEqual(next.body.room.code,room.code);
 room.match.cargo.push({speciesId:'sea-bluefin-tuna',hp:220,value:110});room.match.finish();app.tick();
 assert.equal(app.store.load(identity).coins,0);assert.equal(app.store.load(other).coins,110);
});
test('returning to harbor preserves selected utility and owned cards and permits another hero choice',async t=>{
 const {post,app}=await setup(t),first=await post('session',{heroId:'buccaneer',embark:true,heroLoadout:{cardId:null,itemId:'net'}}),room=app.rooms.get(first.body.room.code),a=room.match.crew.find(a=>a.id===first.body.seatId);
 app.store.marine.grant(a.playerId,'sea-bluefin-tuna');a.cardUnlocks=app.store.marine.unlocks(a.playerId);a.heroLoadout.cardId=a.cardUnlocks[0];
 room.match.finish();app.tick();const returned=await post('restart',{},first.body.token),actor=returned.body.state.crew.find(a=>a.id===first.body.seatId);
 assert.equal(returned.status,200);assert.equal(actor.heroLoadout.itemId,'net');assert.equal(actor.heroLoadout.cardId,a.heroLoadout.cardId);assert.deepEqual(actor.cardUnlocks,a.cardUnlocks);
 const changed=await post('hero',{heroId:'quartermaster',heroLoadout:{cardId:a.heroLoadout.cardId,itemId:'glasses'}},first.body.token);
 assert.equal(changed.status,200);assert.equal(changed.body.state.crew.find(a=>a.id===first.body.seatId).heroId,'quartermaster');
});
test('an active fisher can return to a fresh harbor, change hero and utility, then depart again',async t=>{
 const {post,app}=await setup(t),first=await post('session',{heroId:'marauder',embark:true,heroLoadout:{cardId:null,itemId:'net'}}),token=first.body.token;
 assert.equal((await post('hero',{heroId:'buccaneer'},token)).status,400,'choices remain fixed at sea');
 const harbor=await post('harbor',{},token);assert.equal(harbor.status,200);assert.equal(harbor.body.state.phase,'harbor');assert.notEqual(harbor.body.state.id,first.body.state.id);
 const a=harbor.body.state.crew.find(a=>a.id===harbor.body.seatId);assert.equal(a.heroLoadout.itemId,'net');assert.ok(!app.rooms.has(first.body.room.code));
 const next=await post('hero',{heroId:'buccaneer',heroLoadout:{cardId:null,itemId:'glasses'}},token);assert.equal(next.status,200);
 await post('ready',{},token);const sailed=await post('start',{},token);assert.equal(sailed.body.state.phase,'live');assert.equal(sailed.body.state.crew.find(a=>a.id===harbor.body.seatId).heroId,'buccaneer');assert.equal(sailed.body.state.crew.find(a=>a.id===harbor.body.seatId).heroLoadout.itemId,'glasses');
});
test('abandon validates its flag and keeps already completed rewards without settling an unfinished catch',async t=>{
 const {post,app}=await setup(t),first=await post('session',{heroId:'buccaneer',embark:true}),room=app.rooms.get(first.body.room.code),identity=room.match.crew.find(a=>a.id===first.body.seatId).playerId;
 assert.equal((await post('leave',{abandon:'yes'},first.body.token)).status,400);assert.ok(room.match.reconnect(identity));
 room.match.cargo.push({speciesId:'sea-bluefin-tuna',hp:220,value:110});room.match.finish();
 assert.equal((await post('harbor',{},first.body.token)).status,200);assert.equal(app.store.load(identity).coins,110);app.tick();assert.equal(app.store.load(identity).coins,110);
});
test('owned marine cards are offered again for the returning guest and refreshed at harbor',async t=>{
 const {post,app,base}=await setup(t),s=await post('session',{heroId:'buccaneer',embark:true}),room=app.rooms.get(s.body.room.code),id=room.match.crew.find(a=>a.id===s.body.seatId).playerId;
 app.store.marine.grant(id,'sea-bluefin-tuna');const owned=app.store.marine.unlocks(id);
 const status=await(await fetch(base+'/api/status',{headers:{Cookie:s.cookie}})).json();assert.deepEqual(status.cardUnlocks,owned);
 const harbor=await post('harbor',{},s.body.token);assert.deepEqual(harbor.body.state.crew.find(a=>a.id===harbor.body.seatId).cardUnlocks,owned);
});
test('the transport waits for acknowledged abandonment and retains a usable session on failure',async()=>{
 const {HttpFishingTransport}=await import('../src/client.mjs');const transport=new HttpFishingTransport(),calls=[];transport.token='session';transport.events={close(){calls.push('closed');}};
 let acknowledge;transport.command=(action,body)=>{assert.equal(action,'leave');assert.deepEqual(body,{abandon:true});return new Promise(resolve=>acknowledge=resolve);};
 const leaving=transport.abandon();assert.equal(transport.token,'session');assert.deepEqual(calls,[]);acknowledge({ok:true});await leaving;assert.equal(transport.token,null);assert.deepEqual(calls,['closed']);
 transport.token='retry';transport.command=async()=>{throw Error('Connection interrupted');};await assert.rejects(transport.abandon(),/Connection interrupted/);assert.equal(transport.token,'retry');assert.deepEqual(calls,['closed']);
});

test('automatic departure waits for the captain and every human choice',async t=>{
  const {app,post}=await setup(t),captain=await post('session'),friend=await post('session',{roomCode:captain.body.room.code});
  const ready=await post('hero',{heroId:'quartermaster',embark:true},friend.body.token);
  assert.equal(ready.body.state.phase,'harbor','a friend cannot force departure');
  const departed=await post('hero',{heroId:'cutthroat',embark:true},captain.body.token);
  assert.equal(departed.body.state.phase,'live');assert.equal(app.rooms.get(captain.body.room.code).match.participants.length,2);
});

test('pirate hero selection is authenticated, validates health and survives harbor refitting',async t=>{
  const {app,post}=await setup(t),joined=await post('session',{name:'Shipwright',heroId:'buccaneer'}),session=joined.body;
  assert.equal(session.state.crew.find(a=>a.id===session.seatId).heroId,'buccaneer');
  assert.equal((await post('hero',{heroId:'quartermaster'})).status,401);
  assert.equal((await post('hero',{heroId:'constructor'},session.token)).status,400);
  const changed=await post('hero',{heroId:'quartermaster',hp:99999},session.token);
  assert.equal(changed.status,200);assert.equal(changed.body.state.crew.find(a=>a.id===session.seatId).hp,95);
  const equipped=await post('equip',{loadout:session.career.loadout},session.token);
  assert.equal(equipped.status,200);assert.equal(equipped.body.state.crew.find(a=>a.id===session.seatId).heroId,'quartermaster');
  const actor=app.rooms.get(session.room.code).match.crew.find(a=>a.id===session.seatId);actor.hp-=1;
  assert.equal((await post('hero',{heroId:'cutthroat'},session.token)).status,409);assert.equal(actor.hp,94);
});
test('real HTTP guests form a room, ready up, freeze departure, and reject forged commands',async t=>{const {post,app}=await setup(t),a=await post('session',{name:'Captain'}),b=await post('session',{name:'Friend',roomCode:a.body.room.code});assert.equal(b.status,200);assert.equal(b.body.state.ships.length,1);assert.equal((await post('start',{},b.body.token)).status,400);assert.equal((await post('start',{},a.body.token)).status,400);await post('ready',{},a.body.token);await post('ready',{},b.body.token);assert.equal((await post('start',{},a.body.token)).status,200);assert.equal((await post('session',{roomCode:a.body.room.code})).status,409);assert.equal((await post('input',{sequence:1,input:{hp:999999,x:99999}},a.body.token)).status,200);assert.equal((await post('input',{sequence:1,input:{}},a.body.token)).status,409);assert.equal((await post('purchase',{itemId:'galleon'},a.body.token)).status,400);assert.equal((await post('development',{action:'sink'},a.body.token)).status,404);assert.equal(app.rooms.get(a.body.room.code).match.ships[0].hp,1200);});
test('guest cookies resume their own seat; joining a room preserves authenticated identity',async t=>{const {post}=await setup(t),a=await post('session',{name:'A'}),b=await post('session',{name:'B'}),joined=await post('join',{roomCode:a.body.room.code},b.body.token);assert.equal(joined.status,200);assert.equal(joined.body.room.code,a.body.room.code);const resumed=await post('session',{},undefined,b.cookie);assert.equal(resumed.body.room.code,a.body.room.code);assert.equal(resumed.body.seatId,joined.body.seatId);assert.equal((await post('ready',{},b.body.token)).status,401);});
test('account mode binds careers and appearances to server-verified identity and rejects guests',async t=>{const character={name:'Owned',level:20,outfit:{type:128,head:78,body:69,legs:58,feet:76}};const {post}=await setup(t,{authenticate:async req=>req.headers.authorization==='Bearer trusted'?{accountId:42,character}:null});assert.equal((await post('session',{accountId:42})).status,401);const a=await post('session',{name:'Forged',character:{name:'Forged'}},'trusted');assert.equal(a.status,200);assert.equal(a.body.accountBound,true);assert.equal(a.body.state.crew.find(c=>c.id===a.body.seatId).name,'Owned');assert.ok(!JSON.stringify(a.body.state).includes('trusted'));});
test('static module dependencies, original assets, and the guest page are served independently',async t=>{const {base}=await setup(t);for(const path of ['/','/modules/fishing/src/index.mjs','/modules/naval/src/naval-core.mjs','/modules/fishing/assets/creatures.json','/modules/naval/src/surface-compat.mjs'])assert.equal((await fetch(base+path)).status,200,path);assert.equal((await fetch(base+'/modules/fishing/server.mjs')).status,404);assert.equal((await fetch(base+'/api/input',{method:'POST',headers:{Origin:'http://evil.example'}})).status,403);});
test('timeout pays all participants including disconnected crew exactly once',async t=>{const {app,post}=await setup(t),a=await post('session'),b=await post('session',{roomCode:a.body.room.code});await post('ready',{},a.body.token);await post('ready',{},b.body.token);await post('start',{},a.body.token);const room=app.rooms.get(a.body.room.code);await post('leave',{},b.body.token);room.match.cargo.push({speciesId:'sea-bluefin-tuna',hp:220,value:110});room.match.finish();app.tick();const careers=room.match.participants.map(id=>app.store.load(id));assert.deepEqual(careers.map(c=>c.coins),[55,55]);app.tick();assert.equal(app.store.load(room.match.participants[0]).coins,55);});
// M2 (review of codex/guild-wars-modes): Deepwater authenticates with the TFS-issued Harbor expedition ticket only.
// The player's master account token never reaches this service, and it never calls the account API.
const TICKET='a'.repeat(64),LEASE={id:7,accountId:42,name:'Owned',level:20,outfit:{looktype:128,head:1,body:2,legs:3,feet:4,addons:0}};
const harborStub=(lease=LEASE)=>({calls:[],async authorizeExpedition(t){this.calls.push(t);return t===TICKET?{...lease}:null;},async touchExpedition(t){return t===TICKET;}});
test('the master-token account adapter is gone',()=>{assert.equal(fishingServer.accountResolver,undefined);});
test('the Harbor ticket resolver binds the TFS lease identity and never forwards other bearers',async()=>{const store=harborStub(),resolve=piratesTicketResolver(store);const auth=await resolve({headers:{authorization:'Bearer '+TICKET}},{characterName:'Forged'});assert.equal(auth.accountId,42);assert.equal(auth.character.name,'Owned');for(const bad of ['tw1.'+Buffer.from('{"sub":42}').toString('base64url')+'.sig','A'.repeat(64),'',undefined])assert.equal(await resolve({headers:bad===undefined?{}:{authorization:'Bearer '+bad}},{}),null,String(bad));assert.deepEqual(store.calls,[TICKET]);assert.equal(await piratesTicketResolver(harborStub({...LEASE,accountId:0}))({headers:{authorization:'Bearer '+TICKET}},{}),null);});
test('Harbor mode admits the ticket holder as the leased character and refuses a master account token',async t=>{const store=harborStub(),{post}=await setup(t,{authenticate:piratesTicketResolver(store),piratesAuthority:store});const master='tw1.'+Buffer.from('{"sub":42}').toString('base64url')+'.sig';assert.equal((await post('session',{piratesTicket:TICKET},master)).status,401);const ok=await post('session',{piratesTicket:TICKET,name:'Forged',character:{name:'Forged'}},TICKET);assert.equal(ok.status,200);assert.equal(ok.body.accountBound,true);assert.equal(ok.body.state.crew.find(c=>c.id===ok.body.seatId).name,'Owned');assert.ok(!JSON.stringify(ok.body).includes(TICKET));});
// L92 training: a TFS lease marked training opens a private bot-crewed voyage that never touches the career.
test('a training lease opens a private voyage that pays, buys and equips nothing',async t=>{
  const store=harborStub({...LEASE,training:true}),{post,app}=await setup(t,{authenticate:piratesTicketResolver(store),piratesAuthority:store});
  const a=await post('session',{piratesTicket:TICKET},TICKET);assert.equal(a.status,200);assert.equal(a.body.training,true);
  const room=app.rooms.get(a.body.room.code);assert.equal(room.training,true);
  const before=JSON.stringify(app.store.load('account:42'));
  assert.equal((await post('purchase',{itemId:'reinforced-rope'},a.body.token)).status,400);
  assert.equal((await post('equip',{loadout:{}},a.body.token)).status,400);
  const guest=await post('session',{name:'Guest',roomCode:a.body.room.code});assert.notEqual(guest.status,200);
  await post('ready',{},a.body.token);assert.equal((await post('start',{},a.body.token)).status,200);
  room.match.cargo.push({speciesId:'sea-bluefin-tuna',hp:220,value:110});room.match.finish('timeout');app.tick();app.tick();
  assert.equal(JSON.stringify(app.store.load('account:42')),before,'training must not settle coins, catches or discoveries');
});
test('a guest preview may train too, and training never settles',async t=>{
  const {post,app}=await setup(t),a=await post('session',{name:'Trainee',training:true});assert.equal(a.body.training,true);
  const id=[...app.rooms.values()][0].match.crew.find(c=>c.playerId)?.playerId;const before=JSON.stringify(app.store.load(id));
  await post('ready',{},a.body.token);await post('start',{},a.body.token);const room=app.rooms.get(a.body.room.code);room.match.cargo.push({speciesId:'sea-bluefin-tuna',hp:220,value:110});room.match.finish('timeout');app.tick();
  assert.equal(JSON.stringify(app.store.load(id)),before);
  const b=await post('session',{name:'Other'});assert.equal((await post('join',{roomCode:a.body.room.code},b.body.token)).status,400);
});
// L1: the stream session travels in the Authorization header; a token in the URL would land in access logs.
test('the event stream takes the session from the Authorization header and refuses ?session=',async t=>{const {post,base}=await setup(t),a=await post('session',{name:'Captain'});const url=base+'/api/events';
  assert.equal((await fetch(url+'?session='+encodeURIComponent(a.body.token))).status,401);
  const controller=new AbortController();t.after(()=>controller.abort());const r=await fetch(url,{headers:{Authorization:'Bearer '+a.body.token},signal:controller.signal});assert.equal(r.status,200);
  const first=await r.body.getReader().read();assert.match(new TextDecoder().decode(first.value),/event: snapshot/);});
test('the browser transport subscribes with the Authorization header (L1)',async t=>{const {post,base}=await setup(t),a=await post('session',{name:'Captain'});const {HttpFishingTransport}=await import('../src/client.mjs');const transport=new HttpFishingTransport(base);transport.token=a.body.token;t.after(()=>{transport.events?.close();});
  const state=await new Promise(resolve=>transport.subscribe(resolve));assert.ok(state.room);});

test('local Kraken review controls require development mode and do not accept damage through ordinary input',async t=>{
 for(const development of [false,true]){
  const {post,app}=await setup(t,{development}),s=await post('session',{name:'Reviewer'}),token=s.body.token;
  await post('ready',{ready:true},token);await post('start',{},token);
  const result=await post('development',{action:'kraken',stage:'tentacles'},token);
  if(!development){assert.equal(result.status,404);continue;}
  assert.equal(result.status,200);const encounter=result.body.state.encounters.find(e=>e.phase==='tentacles');assert.equal(encounter.arms.length,3);
  const input=await post('input',{sequence:1,input:{damageTentacle:encounter.arms[0].id,hp:0}},token);
  assert.equal(input.status,200);
  const room=[...app.rooms.values()][0];assert.equal(room.match.krakens.get(encounter.creatureId).arms[0].hp,15);
  const time=room.match.time;room.lastTick-=1000;app.tick();assert.equal(room.match.time,time);
  assert.equal((await post('development',{action:'pause',paused:'yes'},token)).status,400);
  await post('development',{action:'pause',paused:false},token);room.lastTick-=50;app.tick();assert.ok(room.match.time>time);
 }
});

test('the harbor serves original WebP illustrations and its licensed display font',async t=>{const {base}=await setup(t);for(const [path,type] of [['/modules/naval/assets/tibiapirates/introduction/intro-departure.webp','image/webp'],['/modules/naval/assets/ui/grenze-gotisch-latin-700-normal.woff2','font/woff2']]){const response=await fetch(base+path);assert.equal(response.status,200,path);assert.equal(response.headers.get('content-type'),type);assert.ok((await response.arrayBuffer()).byteLength>1000);}});
