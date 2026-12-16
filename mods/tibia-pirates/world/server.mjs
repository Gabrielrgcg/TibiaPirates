import {accountRules} from './account-rules.mjs';
import {SimulationClock} from '../naval/src/simulation-clock.mjs';
import {serveHeldAsset} from './held-assets.mjs';
import http from 'node:http';
import {randomBytes,createHash} from 'node:crypto';
import {applyHttpPolicy} from '../http-policy.mjs';
import {mintWorldTicket,verifyWorldTicket} from './tickets.mjs';
import {SNAPSHOT_SLOTS,worldSnapshotStream} from './wire.mjs';
import {fragmentSnapshot} from '../naval/src/lantern/snapshot-fragments.mjs';

const hash=v=>createHash('sha256').update(v).digest('hex'),nonce=()=>randomBytes(32).toString('hex');
const fail=(message,status=400)=>Object.assign(Error(message),{status});
const reply=(res,value,status=200)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});res.end(JSON.stringify(value));};
const bearer=req=>/^Bearer ([A-Za-z0-9_.-]{16,2048})$/.exec(req.headers.authorization??'')?.[1];
async function body(req){let bytes=0,text='';for await(const chunk of req){bytes+=chunk.length;if(bytes>8192)throw fail('Request is too large.',413);text+=chunk;}const value=JSON.parse(text||'{}');if(!value||typeof value!=='object'||Array.isArray(value))throw fail('Expected an object.');return value;}

export function snapshotSlotDue(slot,first,steps){return (slot-first+SNAPSHOT_SLOTS)%SNAPSHOT_SLOTS<steps;}

/** The world consumes scoped tickets only. Account sessions terminate at the account adapter. */
export function createWorldService({world,accounts=null,browserSessions=false,guestAccess=false,ticketSecret,local=false,allowedOrigin=null,gameEntry=null,legacyProof=null,now=Date.now,monotonic=()=>performance.now(),autoTick=true}={}){
 if(!ticketSecret||ticketSecret.length<32)throw Error('A world ticket secret is required.');
 const sessions=new Map(),rates=new Map(),streams=new Set(),store=world.store;let timer,broadcastTick=0,streamSerial=0,closed=false,frame=0,pruneAt=0;
 const nowSec=()=>Math.floor(now()/1000),clock=new SimulationClock(30,monotonic());
 const issue=(account,scope,characterId)=>{const token='ww1.'+nonce();sessions.set(hash(token),{account,scope,characterId,expires:nowSec()+900,lastSeen:nowSec(),stream:null});return token;};
 const auth=(req,scope)=>{const s=sessions.get(hash(bearer(req)??''));if(!s||s.expires<=nowSec()||s.scope!==scope)throw fail('Your world session expired. Enter through your account.',401);s.lastSeen=nowSec();s.expires=nowSec()+900;if(s.rateAt!==nowSec()){s.rateAt=nowSec();s.requests=0;}if(++s.requests>65)throw fail('Too many character requests.',429);return s;};
 const consume=(ticket,scope)=>{const claims=verifyWorldTicket(ticket,ticketSecret,nowSec());if(!claims||claims.scope!==scope||!store.consumeTicket(claims.nonce,claims.exp,nowSec()))throw fail('World ticket is expired, invalid or already used.',401);return claims;};
 const route=async(req,res)=>{
  const url=new URL(req.url,'http://localhost'),path=url.pathname;if(!path.startsWith('/world/')&&!path.startsWith('/account/'))return false;
  try{
   const origin=req.headers.origin;if(origin&&(allowedOrigin?origin!==allowedOrigin:new URL(origin).host!==req.headers.host))throw fail('Same-origin access required.',403);
   if(local&&!['127.0.0.1','localhost','[::1]'].includes(new URL('http://'+req.headers.host).hostname))throw fail('Local accounts require loopback access.',403);
   if(url.search)throw fail('Credentials and commands must not travel in URLs.');
   const key=req.socket.remoteAddress??'local',rate=rates.get(key)??{at:nowSec(),count:0,logins:0};if(nowSec()-rate.at>=60){rate.at=nowSec();rate.count=rate.logins=0;}rates.set(key,rate);if(++rate.count>40000)throw fail('Too many requests.',429);
   if(path.startsWith('/world/held-items/')&&await serveHeldAsset(req,res,path))return true;
   if(path==='/world/api/status'){if(req.method!=='GET')throw fail('Method not allowed.',405);reply(res,{enabled:true,local,players:world.crew.length,capacity:25,version:1});return true;}
   if(path.startsWith('/account/')){
    if(!local||!accounts)throw fail('Use the shared TibiaCamp account service.',404);
    if(req.method!=='POST'&&!(path==='/account/session'&&['GET','DELETE'].includes(req.method)))throw fail('Method not allowed.',405);
    if(path==='/account/session'&&req.method==='GET'){reply(res,accounts.authenticate(bearer(req)));return true;}
    if(path==='/account/session'&&req.method==='DELETE'){accounts.logout(bearer(req));if(browserSessions)res.setHeader('Set-Cookie','pirates_login=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');reply(res,{ok:true});return true;}
    const data=await body(req);let value;
    if(['/account/create','/account/session'].includes(path)&&++rate.logins>60)throw fail('Too many login attempts.',429);
    if(path==='/account/create')value={account:await accounts.create(data)};
    else if(path==='/account/session')value=await accounts.login(data);
    else if(path==='/account/refresh')value=accounts.refresh(bearer(req));
    else if(path==='/account/world-ticket'){const account=accounts.authenticate(bearer(req));if(Object.keys(data).some(k=>!['scope','characterId','profileId'].includes(k))||!['manage','world','game'].includes(data.scope)||[data.characterId,data.profileId].some(s=>s!==undefined&&(typeof s!=='string'||s.length>100)))throw fail('Invalid ticket scope.');value={ticket:mintWorldTicket({account:account.subject,...data},ticketSecret,nowSec()),expiresIn:90};}
    else throw fail('Not found.',404);
    if(browserSessions&&value.token){
     res.setHeader('Set-Cookie','pirates_login='+value.token+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=900');
     value={expiresAt:value.expiresAt};
    }
    reply(res,value);return true;
   }
   if(path==='/world/api/manage'){if(req.method!=='POST')throw fail('Method not allowed.',405);const d=await body(req),claims=consume(d.ticket,'manage');reply(res,{token:issue(claims.account,'manage'),expiresIn:900});return true;}
   if(path==='/world/api/manage-end'){if(req.method!=='POST')throw fail('Method not allowed.',405);const s=auth(req,'manage');for(const [key,v]of sessions)if(v.account===s.account&&v.scope==='manage')sessions.delete(key);reply(res,{ok:true});return true;}
   if(path==='/world/api/guest'&&guestAccess&&local){
    if(req.method!=='POST'||!origin||req.headers['transfer-encoding']||Number(req.headers['content-length']??0)!==0)throw fail('Use the local game launcher.',403);
    if(++rate.logins>30)throw fail('Too many local entries.',429);
    const previous=/(?:^|;\s*)pirates_island=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie??'')?.[1];
    const cookie=previous??nonce(),account='island:'+hash(cookie);
    let character=store.listCharacters(account)[0];
    if(!character){
     let name;do{name=accountRules.generateCharacterName();}while(store.db.prepare('SELECT 1 FROM world_characters WHERE name=? AND deleted=0').get(name));
     character=store.createCharacter(account,{name,sex:'male'});
    }
    if(!previous)res.setHeader('Set-Cookie','pirates_island='+cookie+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000');
    for(const [key,s] of sessions)if(s.account===account){s.stream?.end();sessions.delete(key);}
    if(world.accounts.has(account))world.disconnect(character.id);
    const actor=world.join(account,character.id,{resume:true});
    reply(res,{characterId:actor.id,token:issue(account,'world',actor.id),island:world.atlas.profile.id==='saltwind'});return true;
   }
   if(path==='/world/api/enter'){if(req.method!=='POST')throw fail('Method not allowed.',405);const d=await body(req),claims=consume(d.ticket,'world');if(!claims.characterId)throw fail('Choose a character.');const actor=world.join(claims.account,claims.characterId,{resume:true});for(const [key,s]of sessions)if(s.scope==='world'&&s.account===claims.account&&s.characterId===actor.id){s.stream?.end();sessions.delete(key);}reply(res,{token:issue(claims.account,'world',actor.id),characterId:actor.id});return true;}
   if(['/world/api/characters','/world/api/appearance','/world/api/delete','/world/api/profiles','/world/api/link','/world/api/game','/world/api/return','/world/api/entry-ticket'].includes(path)){
    const s=auth(req,'manage');
    if(path==='/world/api/characters'&&req.method==='GET'){reply(res,{characters:store.listCharacters(s.account).map(({id,name,sex,outfit,level,location,createdAt})=>({id,name,sex,outfit,level,location,createdAt})),limit:4,outfits:store.outfits()});return true;}
    if(path==='/world/api/profiles'&&req.method==='GET'){reply(res,{profiles:['arcade','ship-wars','fishing'].map(kind=>{const p=store.profile(s.account,kind);return {id:p.id,kind,linked:Boolean(p.legacy),career:store.object('game-choice:'+s.account+':'+kind)?.identity===p.id?'account':p.legacy?'legacy':'account'};})});return true;}
    if(req.method!=='POST')throw fail('Method not allowed.',405);const data=await body(req);
    if(path==='/world/api/entry-ticket'){
     if(Object.keys(data).length!==1||typeof data.characterId!=='string'||data.characterId.length>100)throw fail('Choose a Pirates character.');
     const character=store.character(s.account,data.characterId);
     reply(res,{ticket:mintWorldTicket({account:s.account,scope:'world',characterId:character.id},ticketSecret,nowSec())});return true;
    }
    if(path==='/world/api/characters'){reply(res,{character:store.createCharacter(s.account,data)});return true;}
    if(path==='/world/api/appearance'){const c=store.appearance(s.account,data.characterId,data.outfit);reply(res,{ok:true,outfit:c.outfit});return true;}
    if(path==='/world/api/delete'){const c=store.character(s.account,data.characterId);if(data.name!==c.name)throw fail('Type the character name to confirm deletion.');const ship=world.ships.find(v=>v.owner===c.id);if(world.characters.has(c.id)||ship&&world.fleet.occupants(ship).length||c.boat?.combatUntil>world.epoch())throw fail('Log out and bring your crew clear of the vessel before deleting this character.');store.deleteCharacter(s.account,c.id,world.epoch());if(c.boat){world.fleet.forget(c.boat.id);world.ships=world.ships.filter(v=>v.id!==c.boat.id);world.anchorFleet.delete(c.boat.id);}reply(res,{ok:true});return true;}
    if(path==='/world/api/link'){if(!legacyProof)throw fail('Legacy linking is unavailable here.');const identity=await legacyProof(req,data.kind);if(!identity)throw fail('Open your existing career in this browser before linking it.');const p=store.bindProfile(s.account,data.kind,identity);reply(res,{id:p.id,kind:p.kind,linked:true});return true;}
    if(path==='/world/api/game'){
     if(!gameEntry)throw fail('Game gateway is unavailable.');const p=store.profile(s.account,data.kind),active=world.accounts.get(s.account);if(data.career!==undefined&&!['account','legacy'].includes(data.career)||data.career==='legacy'&&!p.legacy)throw fail('Choose one of your own game careers.');const identity=data.career==='account'?p.id:p.legacy??p.id;
     if(active){const a=world.active(active),c=world.character(active);if(!world.safe(a)||c.combatUntil>world.epoch()||a.water||a.flight)throw fail('Reach a safe town and leave combat before entering a separate game.');world.leave(active);}
     const old=store.db.prepare('SELECT * FROM world_leases WHERE account=?').get(s.account);if(old?.expires>world.epoch()&&old.activity!=='game:'+data.kind)throw fail('Finish your current game first.');
     store.acquire(s.account,null,'game:'+data.kind,world.epoch());try{const entry=await gameEntry({account:s.account,profile:{...p,identity},characterId:data.characterId,req,res});reply(res,{...entry,profile:{id:p.id,kind:p.kind},returnCharacter:active??data.characterId??null});}catch(error){if(!old||old.expires<=world.epoch())store.release(s.account,null);throw error;}return true;
    }
    if(path==='/world/api/return'){if(gameEntry)await gameEntry({account:s.account,returning:true,req,res});store.release(s.account,null);reply(res,{ok:true,characters:store.listCharacters(s.account).map(c=>({id:c.id,name:c.name}))});return true;}
   }
   const session=auth(req,'world'),id=session.characterId;if(!world.characters.has(id))throw fail('This character has left the world.',401);
   if(path==='/world/api/events'&&req.method==='GET'){
    session.stream?.end();res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store','Connection':'keep-alive','X-Accel-Buffering':'no'});res.flushHeaders();const stream={res,session,...worldSnapshotStream(streamSerial++)};streams.add(stream);session.stream=res;res.once('close',()=>{streams.delete(stream);if(session.stream===res)session.stream=null;});send(stream,Math.ceil((broadcastTick-stream.slot)/SNAPSHOT_SLOTS));return true;
   }
   if(req.method!=='POST')throw fail('Method not allowed.',405);const data=await body(req);
   if(path==='/world/api/input'){if(!world.input(id,data.input,data.sequence))throw fail('Input is stale.');reply(res,{ok:true});return true;}
   if(path==='/world/api/items'){if(!Array.isArray(data.types)||data.types.length>48)throw fail('Choose at most 48 item types.');reply(res,{items:data.types.map(type=>{if(!['string','number'].includes(typeof type))throw fail('Invalid item type.');return store.catalogue.get(type);})});return true;}
   if(path==='/world/api/command'){reply(res,world.command(id,data));return true;}
   if(path==='/world/api/logout'){world.disconnect(id);sessions.delete(hash(bearer(req)));session.stream?.end();reply(res,{ok:true});return true;}
   throw fail('Not found.',404);
  }catch(error){if(!res.headersSent)reply(res,{error:error.message},error.status??400);else res.end();return true;}
 };
 function send(stream,round){try{if(stream.res.writableLength>256*1024){stream.res.destroy();return;}const packet=stream.encoder.encode(world.snapshot(stream.session.characterId),round);for(const part of fragmentSnapshot('event: '+packet.event+'\ndata: '+packet.data+'\n\n',++frame)){if(Buffer.byteLength(part)>=24*1024)throw Error('Wire event budget exceeded.');stream.res.write(part);}}catch{stream.res.end();streams.delete(stream);}}
 const server=http.createServer(async(req,res)=>{if(!await route(req,res))reply(res,{error:'Not found.'},404);});applyHttpPolicy(server,{connectionsPerIp:64});
 function advance(steps){if(closed)return;for(let n=0;n<steps;n++)world.step(1/30);if(steps){
  const last=broadcastTick+steps-1;
  for(const stream of streams)if(snapshotSlotDue(stream.slot,broadcastTick%SNAPSHOT_SLOTS,steps))send(stream,Math.floor((last-stream.slot)/SNAPSHOT_SLOTS));
  broadcastTick+=steps;
 }
  for(const [key,s]of sessions)if(s.expires<=nowSec()||s.scope==='world'&&!s.stream&&nowSec()-s.lastSeen>20){if(s.scope==='world'&&world.characters.has(s.characterId))world.disconnect(s.characterId);s.stream?.end();sessions.delete(key);}if(nowSec()>=pruneAt){store.pruneTickets(nowSec());pruneAt=nowSec()+60;}for(const [key,rate]of rates)if(nowSec()-rate.at>120)rates.delete(key);
 }
 function tick(){advance(1);}
 function pump(){if(closed)return;advance(clock.advance(monotonic(),world.crew.length>0));timer=setTimeout(pump,clock.delayAt(monotonic()));timer.unref();}
 return {server,world,route,tick,async listen(port=0,host='127.0.0.1'){await new Promise((ok,no)=>{server.once('error',no);server.listen(port,host,ok);});if(autoTick){clock.reset(monotonic());timer=setTimeout(pump,clock.delay);timer.unref();}return server.address();},async close(){closed=true;clearTimeout(timer);for(const stream of streams)stream.res.end();world.close();server.closeAllConnections();if(server.listening)await new Promise(ok=>server.close(ok));}};
}
