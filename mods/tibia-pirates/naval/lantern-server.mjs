import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {applyHttpPolicy} from '../http-policy.mjs';
import {LanternStore} from './src/lantern/store.mjs';
import {LanternWorld} from './src/lantern/world.mjs';
import {createLanternMap} from './src/lantern/map.mjs';
import {validateHeroLoadout} from './src/hero-loadout.mjs';
import {normalizeCharacter} from './src/tibiaweb-character.mjs';
import {SimulationClock} from './src/simulation-clock.mjs';
import {SnapshotWriter} from './src/snapshot-writer.mjs';
import {SNAPSHOT_PROTOCOL} from './src/snapshot-codec.mjs';
import {PROJECTS,CONTRACTS} from './src/lantern/catalog.mjs';
import {fragmentSnapshot} from './src/lantern/snapshot-fragments.mjs';

const reply=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
class WorldStream extends EventEmitter{
 constructor(response){super();this.response=response;this.serial=0;this.drain=()=>this.emit('drain');response.on('drain',this.drain);response.once('close',()=>{response.off('drain',this.drain);this.emit('close');});}
 get destroyed(){return this.response.destroyed;}
 get writableLength(){return this.response.writableLength;}
 destroy(){this.response.destroy();}
 write(packet){let ready=true;for(const part of fragmentSnapshot(packet,++this.serial))if(!this.response.write(part))ready=false;return ready;}
}
async function body(req){let bytes=0;const chunks=[];for await(const chunk of req){bytes+=chunk.length;if(bytes>8192)throw Object.assign(Error('World command exceeds 8 KiB.'),{status:413});chunks.push(chunk);}const value=JSON.parse(Buffer.concat(chunks).toString()||'{}');if(!value||typeof value!=='object'||Array.isArray(value))throw Error('A command object is required.');return value;}

/** Local adapter. Hosted enablement requires a verified scoped-ticket adapter, never an account bearer. */
export function createLanternServer({mainland=null,atlas=createLanternMap({mainland}),store=new LanternStore(),resolveIdentity=()=>null,resolveUnlocks=()=>({heroUnlocks:[],cardUnlocks:[]}),now=()=>Date.now(),autoTick=true}={}){
 const world=new LanternWorld({store,atlas,now}),sessions=new Map(),peers=new Map(),crewCodes=new Map();
 const clock=new SimulationClock(30,performance.now());let publishAt=0;
 const state=session=>{
  const value=world.snapshot({immutableMetadata:true});
  // Clients use the revisioned collision stream. The large immutable coast grid stays on the server.
  value.map={...value.map,coast:{...value.map.coast,rects:[],props:[]}};
  const {sites,cities,projects,contracts,...journal}=world.journal(session.identity);
  return {...value,lantern:journal};
 };
 const send=session=>{
  if(!session.stream||session.stream.destroyed)return;
  if(session.stream.writableLength>128*1024){session.stream.end();session.stream=null;return;}
  session.writer.send(state(session));
 };
 function tick(){
  for(let i=0,n=clock.advance(performance.now(),sessions.size>0);i<n;i++)world.step(1/30);
  if(performance.now()>=publishAt){publishAt=performance.now()+100;for(const session of sessions.values())send(session);}
  for(const [token,session]of sessions)if(now()-session.seen>90000&&!session.stream){world.leave(session.identity);sessions.delete(token);}
  for(const [peer,rate]of peers)if(now()-rate.at>60000)peers.delete(peer);
 }
 const timer=autoTick?setInterval(tick,1000/30):null;
 const server=http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
  try{
   const url=new URL(req.url,'http://'+req.headers.host);
   if(url.searchParams.has('token')||url.searchParams.has('session'))return reply(res,400,{error:'Credentials belong in a header.'});
   if(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)return reply(res,403,{error:'Same-origin access required.'});
   if(url.pathname.startsWith('/coastal-native/')&&atlas.serve&&await atlas.serve(req,res))return;
   if(url.pathname.startsWith('/coastal-native/mainland/')){
    const name=url.pathname.split('/').at(-1);if(!['land-index.json','land-sectors.bin'].includes(name)||url.search!=='?v='+atlas.index.revision)return reply(res,404,{error:'Unknown collision revision.'});
    if(!['GET','HEAD'].includes(req.method))return reply(res,405,{error:'Read-only collision.'});
    res.setHeader('Cache-Control','private, max-age=31536000, immutable');
    if(name==='land-index.json'){const data=Buffer.from(JSON.stringify(atlas.index));res.writeHead(200,{'Content-Type':'application/json','Content-Length':data.length});res.end(req.method==='HEAD'?undefined:data);return;}
    const range=/^bytes=(\d+)-(\d+)$/.exec(req.headers.range??''),start=Number(range?.[1]),end=Number(range?.[2]);
    if(!range||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end||end>=atlas.bytes.length||end-start+1>1048576)return reply(res,416,{error:'Choose one bounded collision sector.'});
    const data=atlas.bytes.subarray(start,end+1);res.writeHead(206,{'Content-Type':'application/octet-stream','Content-Length':data.length,'Content-Range':`bytes ${start}-${end}/${atlas.bytes.length}`});res.end(req.method==='HEAD'?undefined:data);return;
   }
   const peer=req.socket.remoteAddress,rate=peers.get(peer)??{at:now(),count:0};if(now()-rate.at>1000){rate.at=now();rate.count=0;}peers.set(peer,rate);
   if(++rate.count>160)return reply(res,429,{error:'Too many world requests.'});
   if(url.pathname==='/api/status'&&req.method==='GET')return reply(res,200,{mode:'lantern-sea',...await resolveUnlocks(req),capacity:10,humans:sessions.size});
   if(url.pathname==='/api/session'&&req.method==='POST'){
    const identity=await resolveIdentity(req);if(!identity)return reply(res,401,{error:'Choose your local captain before entering the world.'});
    const options=await body(req),unlocks=await resolveUnlocks(req),character=normalizeCharacter(options.character),heroLoadout=validateHeroLoadout(options.heroLoadout,unlocks.cardUnlocks??[]);
    let existing=[...sessions].find(([,s])=>s.identity===identity);
    if(existing){existing[1].stream?.end();sessions.delete(existing[0]);}
    if(sessions.size>=10)return reply(res,409,{error:'This world is full. Ten captains can explore at once.'});
    const current=store.load(identity);if(current.activity)store.returnFromActivity(identity);
    const crew=[...crewCodes].find(([,code])=>code===options.crew)?.[0];
    const actor=world.join(identity,{profileId:identity,character,heroId:options.heroId,heroLoadout,...unlocks,crew});
    if(!actor)return reply(res,409,{error:'Both ships have captains. Join a friend using their crew code.'});
    const code=crewCodes.get(identity)??randomUUID().slice(0,8);crewCodes.set(identity,code);
    const token=randomUUID(),session={identity,token,sequence:-1,seen:now(),stream:null};sessions.set(token,session);
    return reply(res,201,{token,seatId:actor.id,team:actor.team,role:actor.role,state:state(session),crewCode:crewCodes.get(world.teamOwners.get(actor.team))??code});
   }
   const token=req.headers.authorization?.replace(/^Bearer /,''),session=sessions.get(token);
   if(!session)return reply(res,401,{error:'World session expired. Rejoin your captain.'});
   if(await resolveIdentity(req)!==session.identity)return reply(res,403,{error:'This session belongs to another captain.'});
   session.seen=now();
   if(url.pathname==='/api/chart'&&req.method==='GET')return reply(res,200,{sites:atlas.sites,cities:atlas.cities,projects:PROJECTS,contracts:CONTRACTS});
   if(url.pathname==='/api/events'&&req.method==='GET'){
    session.stream?.end();session.writer=new SnapshotWriter(new WorldStream(res),{delta:req.headers['x-naval-snapshots']===SNAPSHOT_PROTOCOL,maxBuffer:128*1024});res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform','X-Accel-Buffering':'no',Connection:'keep-alive'});session.stream=res;send(session);
    req.on('close',()=>{if(session.stream===res){session.stream=null;session.seen=now();}});return;
   }
   if(url.pathname==='/api/state'&&req.method==='GET')return reply(res,200,{state:state(session)});
   if(req.method!=='POST')return reply(res,405,{error:'POST required.'});
   const payload=await body(req);
   if(url.pathname==='/api/input'){
    if(!Number.isSafeInteger(payload.sequence)||payload.sequence<=session.sequence)return reply(res,409,{error:'Stale input sequence.'});session.sequence=payload.sequence;
    world.input(session.identity,payload.input,payload.sequence);return reply(res,200,{ok:true});
   }
   if(url.pathname==='/api/world'){
    const result=world.command(session.identity,payload);return reply(res,result.ok?200:409,{...result,state:state(session)});
   }
   if(url.pathname==='/api/hero'){
    const a=world.crew.find(a=>a.playerId===session.identity),p=store.load(session.identity),city=atlas.cities.find(c=>c.id===p.location);
    if(!world.near(a,city?.point,12))return reply(res,409,{error:'Change heroes at a safe port.'});
    const loadout=validateHeroLoadout(payload.heroLoadout,a.cardUnlocks),result=world.selectHero(session.identity,payload.heroId);
    if(result.ok){a.heroLoadout=loadout;world.saveActor(a);}return reply(res,result.ok?200:409,{...result,state:state(session)});
   }
   if(url.pathname==='/api/leave'){session.stream?.end();world.leave(session.identity);sessions.delete(token);return reply(res,200,{ok:true});}
   if(url.pathname==='/api/anchor'){const result=world.anchorCommand(session.identity,payload.action);return reply(res,result.ok?200:409,result);}
   return reply(res,404,{error:'This command is unavailable in the open world.'});
  }catch(error){if(!res.headersSent)reply(res,error.status??400,{error:error.message});else res.end();}
 });
 applyHttpPolicy(server);
 return {server,world,store,atlas,tick,snapshotFor:identity=>state({identity}),async listen(port=0){await new Promise((ok,fail)=>{server.once('error',fail);server.listen(port,'127.0.0.1',ok);});return server.address();},async close(){if(timer)clearInterval(timer);for(const session of sessions.values()){world.leave(session.identity);session.stream?.end();}server.closeAllConnections();if(server.listening)await new Promise(ok=>server.close(ok));store.close();}};
}
