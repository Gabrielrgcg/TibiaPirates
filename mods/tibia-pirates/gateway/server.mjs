import {arcadeProfile,profileReadLimit} from '../profile.mjs';
import {loadMainland} from '../naval/mainland.mjs';
import {validateHeroLoadout} from '../naval/src/hero-loadout.mjs';
import {applyHttpPolicy} from '../http-policy.mjs';
import {databaseStore} from '../database.mjs';
export {databaseStore} from '../database.mjs';
import {createArcadeHost} from './arcade.mjs';
import {BountyStore} from '../naval/src/bounty-store.mjs';
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve, dirname, extname, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ShipWarsMatch } from '../naval/src/simulation.mjs';
import { FishingCompetition } from '../fishing/src/competition.mjs';
import { publicShipLayout } from '../naval/src/public-ships.mjs';
import { fittingItem } from '../naval/src/ship-classes.mjs';
import { SimulationClock } from '../naval/src/simulation-clock.mjs';
import { validHeroId } from '../naval/src/heroes.mjs';
import {validBuild} from '../naval/src/pvp-items.mjs';
import {personalSnapshot} from '../naval/src/personal-spotting.mjs';
import { localPiratePath, readPirateAsset } from '../naval/src/hero-assets.mjs';
import {serveOutfitAsset} from '../naval/src/outfit-assets.mjs';

import {SNAPSHOT_PROTOCOL} from '../naval/src/snapshot-codec.mjs';
import {SnapshotWriter} from '../naval/src/snapshot-writer.mjs';

// L92 training: a full five-seat bot crew per ship; the trainee takes the shipwright's seat so a bot keeps the helm.
const TRAINING_CREW=5,TRAINING_ROLE='engineer';
const MODS=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const MIME={'.woff2':'font/woff2','.wav':'audio/wav','.glb':'model/gltf-binary','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.webp':'image/webp','.aseprite':'application/octet-stream','.svg':'image/svg+xml'};
const reply=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
async function body(req){const chunks=[];let length=0;for await(const chunk of req){length+=chunk.length;if(length>8192)throw Error('Request exceeds 8 KiB.');chunks.push(chunk);}const value=JSON.parse(Buffer.concat(chunks).toString()||'{}');if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid request.');return value;}
function appearanceLayout(mode,size,team){
  const base=publicShipLayout(mode,size),appearances={};
  for(const f of base.fittings){const offer=team.cosmetics?.[fittingItem(f.model)?.kind];if(offer&&fittingItem(offer.model)?.kind===fittingItem(f.model)?.kind)appearances[f.id]=offer.model;}
  if(team.cosmetics?.decoration)appearances.decoration=team.cosmetics.decoration.model;
  return publicShipLayout(mode,size,appearances);
}
export function createPiratesGateway({store,now=Date.now,autoTick=true,arcadeEnabled=false,campaignStore=null,campaignPath=':memory:',arcadeSlots=1,forcePrototype=process.env.TW_FISHING_FORCE_PROTOTYPE==='on',mainland=null,validateProfileIdentity=()=>true}={}){
  if(!store)throw Error('An authoritative naval match store is required.');
  const allowProfileRead=profileReadLimit();
  const ownLedger=arcadeEnabled&&!campaignStore;
  const ledger=arcadeEnabled?(campaignStore??new BountyStore(campaignPath)):null;
  const arcade=arcadeEnabled?createArcadeHost({authority:store,ledger,slots:arcadeSlots,now}):null;
  let arcadeTickAt=0;
  const active=new Map(),creating=new Map();let timer,healthAt=0,healthBusy=false,closed=false;
  async function instance(id){
    if(active.has(id))return active.get(id);
    if(creating.has(id))return creating.get(id);
    if(active.size>=64)throw Error('All public naval arenas are busy.');
    const pending=(async()=>{
      const record=await store.match(id);
      if(!record||!['boarding','running'].includes(record.status)||!['ship-wars','fishing'].includes(record.mode))throw Error('This match is unavailable.');
      const teams=record.teams.map(t=>t.id),training=record.training===true,size=training?TRAINING_CREW:record.crewSize;
      // L92 training: TFS approves exactly one human on the first ship; both ships are otherwise crewed by bots.
      if(training){if(record.mode!=='ship-wars'||teams.length!==2||record.teams[0].members.length!==1||record.teams[1].members.length!==0)throw Error('Invalid training roster.');}
      else if(!Number.isInteger(size)||size<1||size>5||teams.length<2||teams.length>(record.mode==='ship-wars'?2:5)||record.teams.some(t=>t.members.length!==size))throw Error('Invalid approved roster.');
      const loadouts=Object.fromEntries(record.teams.map(t=>[t.id,{layout:appearanceLayout(record.mode,size,t)}]));
      const seed=record.seed??randomBytes(4).readUInt32LE(0);
      const match=record.mode==='ship-wars'?new ShipWarsMatch({seed,crewSize:size,teams,bots:training,shipLoadouts:loadouts,coastalMap:mainland?.profile}):new FishingCompetition({id,seed,forcePrototype,crewSize:size,teams,coastalMap:mainland?.profile,appearances:Object.fromEntries(teams.map(t=>[t,loadouts[t].layout.appearances]))});
      for(const team of record.teams)for(const [index,member]of team.members.entries()){
        if(record.mode==='ship-wars'&&!training&&!validHeroId(member.heroId))throw Error('The approved roster has no locked hero.');
        if(record.mode==='ship-wars'&&!training&&!validBuild(member.loadout))throw Error('The approved roster has no valid frozen build.');
        const actor=match.join(String(member.id),{team:team.id,role:training?TRAINING_ROLE:match.crew.filter(c=>c.team===team.id)[index].role,character:{...member,accountBound:true},name:member.name,heroId:member.heroId,heroUnlocks:member.heroUnlocks??[],cardUnlocks:member.cardUnlocks??[]});
        if(actor&&record.mode==='ship-wars'&&!training){actor.loadout=structuredClone(member.loadout);actor.heroLoadout=validateHeroLoadout({cardId:member.loadout.cardId,itemId:member.loadout.items[0]??'hammer'},member.cardUnlocks??[]);}
        if(!actor)throw Error('An approved crew seat could not be prepared.');actor.disconnected=true;
      }
      const entry={record,training,humans:record.teams.reduce((n,t)=>n+t.members.length,0),match,sessions:new Map(),joined:new Set(),created:record.boardingAt?record.boardingAt*1000:now(),lastActive:Object.fromEntries(teams.map(t=>[t,now()])),clock:new SimulationClock(30,performance.now()),status:'boarding',writing:false,recorded:false};
      active.set(id,entry);return entry;
    })();creating.set(id,pending);
    try{return await pending;}finally{creating.delete(id);}
  }
  const wire=(entry,seatId,snapshot)=>entry.record.mode==='fishing'?{state:state(entry,seatId,snapshot)}:state(entry,seatId,snapshot);
  const state=(entry,seatId,snapshot=entry.match.snapshot())=>{
    const filtered=entry.record.mode==='ship-wars'&&!entry.training?personalSnapshot(snapshot,seatId):snapshot;
    return {...filtered,...(entry.record.mode==='fishing'&&filtered.result?{result:{...filtered.result,personal:entry.receipts?.[entry.match.crew.find(a=>a.id===seatId)?.playerId]??null}}:{}),phase:entry.status==='boarding'?'boarding':entry.match.phase,crewSize:entry.record.crewSize,publicMatch:true,heroLocked:entry.record.mode==='ship-wars'&&!entry.training,...(entry.training?{training:true}:{}),cancelled:entry.status==='cancelled',reason:entry.reason,boardingRemaining:Math.max(0,30-(now()-entry.created)/1000)};
  };
  function broadcast(entry){
    if(now()-(entry.broadcastAt??0)<100)return;entry.broadcastAt=now();
    let snapshot;
    for(const session of entry.sessions.values())if(session.stream&&!session.stream.destroyed){
      snapshot??=entry.match.snapshot({immutableMetadata:true});session.writer.send(wire(entry,session.seatId,snapshot));
    }
  }
  async function complete(entry,status='finished',reason){
    if(entry.writing||entry.recorded)return;entry.writing=true;
    try{
      const snapshot=entry.match.snapshot(),standings=snapshot.standings;
      const record={...entry.record,...(entry.training?{training:true,ranked:false}:{}),status,reason,finishedAt:Math.floor(now()/1000),winner:snapshot.winner,standings,ships:snapshot.ships,participants:snapshot.crew.map(a=>({playerId:a.playerId,team:a.team,seatId:a.id})),teams:entry.record.teams.map(t=>({...t,sinks:snapshot.score[t.id],hull:snapshot.ships.find(s=>s.team===t.id)?.hp,...standings?.find(s=>s.team===t.id)}))};
      if(entry.record.mode==='fishing'&&!entry.training&&status==='finished'&&entry.match.result)await store.publishFishingResult?.({...entry.match.result,accountIds:Object.fromEntries(entry.record.teams.flatMap(t=>t.members).filter(p=>p.accountId).map(p=>[String(p.id),p.accountId]))});
      await store.complete(record);entry.recorded=true;entry.finishedAt=now();entry.status=status;entry.reason=reason;
      if(status==='cancelled'){if(entry.record.mode==='fishing')entry.match.finish('cancelled');else entry.match.finish('draw',{immediate:true});}
    }finally{entry.writing=false;}
  }
  async function tick(){
    if(closed)return;
    if(arcade&&now()-arcadeTickAt>=1000){
      arcadeTickAt=now();await arcade.tick();
      // Guest/local identities stay local; never remap their progress into a website character.
      if(store.publishHeroUnlock)await ledger.publishUnlocks(row=>/^[1-9][0-9]*$/.test(row.identity)?store.publishHeroUnlock(row):Promise.resolve());
    }
    if(now()-healthAt>=3000&&!healthBusy){healthBusy=true;try{await store.heartbeat?.();healthAt=now();}catch{}finally{healthBusy=false;}}
    for(const [id,entry] of active){
      for(const [token,s]of entry.sessions)if(s.profileId&&!validateProfileIdentity(s.profileId,entry.record.mode)){s.stream?.end();entry.match.input(s.playerId,{});entry.sessions.delete(token);}
      if(entry.recorded&&entry.record.mode==='fishing'&&!entry.receipts&&now()-(entry.receiptAt??0)>1000){entry.receiptAt=now();entry.receipts=await store.fishingReceipts?.(id);}
      if(!entry.recorded&&now()-(entry.authorityAt??0)>=1000){
        entry.authorityAt=now();const approved=await store.match(id);
        if(!approved||approved.status==='cancelled'){
          entry.recorded=true;entry.status='cancelled';entry.finishedAt=now();entry.reason=approved?.reason??'Match interrupted';
          if(entry.record.mode==='fishing')entry.match.finish('cancelled');else entry.match.finish('draw',{immediate:true});
        }
      }
      if(entry.status==='boarding'&&!entry.writing){
        if(now()-entry.created>=30000)await complete(entry,'cancelled','boarding-timeout');
        else if(entry.joined.size===entry.humans&&[...entry.sessions.values()].filter(s=>s.stream&&!s.stream.destroyed).length===entry.joined.size){entry.writing=true;try{await store.running(id);entry.status='running';entry.match.start?.();entry.clock.reset(performance.now());}finally{entry.writing=false;}}
      }
      if(entry.status==='running'){
        const disconnected=[];
        for(const team of entry.record.teams){
          if(!team.members.length)continue;
          if([...entry.sessions.values()].some(s=>s.team===team.id&&(s.stream&&!s.stream.destroyed||now()-s.seen<1000)))entry.lastActive[team.id]=now();
          if(now()-entry.lastActive[team.id]>=60000){
            disconnected.push(team.id);
            if(entry.record.mode==='fishing')entry.match.withdraw(team.id);
          }
        }
        if(entry.training&&disconnected.length){await complete(entry,'cancelled','training-abandoned');continue;}
        if(entry.record.mode==='ship-wars'&&disconnected.length)entry.match.finish(disconnected.length===2?'draw':entry.record.teams.find(t=>t.id!==disconnected[0]).id);
        for(let n=0,steps=entry.clock.advance(performance.now(),true);n<steps;n++)entry.match.step(1/30);
        if(entry.match.phase==='finished')await complete(entry);
      }
      if(entry.recorded)entry.match.step(1/30);
      broadcast(entry);
      if(entry.recorded&&now()-entry.finishedAt>300000){for(const s of entry.sessions.values())s.stream?.end();active.delete(id);}
    }
  }
  const server=http.createServer(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
    try{
      const url=new URL(req.url,'http://'+req.headers.host);
      if(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)return reply(res,403,{error:'Same-origin access required.'});
      if(mainland&&await mainland.serve(req,res))return;
      if(url.pathname==='/profile'){if(!allowProfileRead(req))return reply(res,429,{error:'Wait a moment before refreshing your captain profile.'});if(req.method!=='GET'||url.search)return reply(res,405,{error:'Use a read-only profile request with a header ticket.'});const owner=await store.authorizeProfile?.(req.headers.authorization?.replace(/^Bearer /,''));if(!owner)return reply(res,403,{error:'Refresh the harbor to read your captain profile.'});return reply(res,200,{arcade:arcadeProfile(ledger,String(owner.id))});}
      if(url.pathname.startsWith('/arcade/')){if(!arcade)return reply(res,404,{error:'Solo Arcade is disabled.'});if(await arcade.handle(req,res,url))return;}
      if(url.pathname==='/health'){const ok=now()-healthAt<10000;return reply(res,ok?200:503,{ok});}
      const pirate=localPiratePath(url.pathname);
      if(await serveOutfitAsset(req,res,url.pathname))return;
      if(pirate&&['GET','HEAD'].includes(req.method)){const content=await readPirateAsset(url.pathname);res.writeHead(200,{'Content-Type':'model/gltf-binary','Cache-Control':'private, no-cache'});return res.end(req.method==='HEAD'?undefined:content);}
      if(url.pathname.startsWith('/modules/')){
        const path=decodeURIComponent(url.pathname.slice('/modules'.length));
        if(path.includes('\\')||path.includes('\0')||path.split('/').some(p=>p==='..'||p==='.'))return reply(res,404,{error:'Not found.'});
        if(!/^\/(?:(naval|fishing)\/(src|vendor|assets|web)\/|world\/(?:web\/|rules\.mjs$))/.test(path)||!['GET','HEAD'].includes(req.method))return reply(res,404,{error:'Not found.'});
        const file=resolve(MODS,'.'+path);if(!file.startsWith(MODS+sep)||file.includes(sep+'.')||!MIME[extname(file)])return reply(res,404,{error:'Not found.'});
        const content=await readFile(file);res.writeHead(200,{'Content-Type':MIME[extname(file)],'Cache-Control':'no-cache'});return res.end(req.method==='HEAD'?undefined:content);
      }
      const route=/^\/matches\/([a-f0-9]{32})\/api\/([a-z-]+)$/.exec(url.pathname);
      if(!route)return reply(res,404,{error:'Enter through Tibia Pirates.'});
      const [,id,action]=route,token=url.searchParams.has('session')?null:req.headers.authorization?.replace(/^Bearer /,'');
      if(action==='status'&&req.method==='GET'){
        const approved=await store.authorize(id,token),existing=active.get(id),session=existing?.sessions.get(token);
        if(!approved&&!session)return reply(res,401,{error:'An approved ticket is required.'});
        const identity=approved?.profileId??session?.profileId,mode=existing?.record.mode??(await store.match(id))?.mode;if(identity&&!validateProfileIdentity(identity,mode))return reply(res,403,{error:'Enter through your account Games page.'});
        const actor=existing?.match.crew.find(a=>a.id===session?.seatId);
        return reply(res,200,{cardUnlocks:approved?.cardUnlocks??actor?.cardUnlocks??[],heroUnlocks:approved?.heroUnlocks??actor?.heroUnlocks??[],experimentalCameras:Boolean(mainland)});
      }
      if(action==='session'&&req.method==='POST'){
        const options=await body(req);if(!/^[a-f0-9]{64}$/.test(token??''))return reply(res,401,{error:'An approved match ticket is required.'});
        if(Object.keys(options).some(k=>!['team','name','characterName','character','heroId','roomCode','piratesTicket','embark','heroLoadout'].includes(k)))return reply(res,403,{error:'The approved equipment cannot be replaced.'});
        const member=await store.authorize(id,token);if(!member)return reply(res,403,{error:'Invalid or expired naval ticket.'});
        if(options.heroId!==undefined&&!validHeroId(options.heroId))return reply(res,400,{error:'Choose one of the five pirate heroes.'});
        const approvedRecord=await store.match(id);if(member.profileId&&!validateProfileIdentity(member.profileId,approvedRecord?.mode))return reply(res,403,{error:'Enter through your account Games page.'});
        const entry=await instance(id),team=entry.record.teams.find(t=>t.members.some(m=>m.id===member.id));
        if(!team)return reply(res,403,{error:'You are not in this crew.'});if(member.profileId&&!validateProfileIdentity(member.profileId,entry.record.mode))return reply(res,403,{error:'Enter through your account Games page.'});
        if(entry.record.mode==='ship-wars'&&!entry.training&&options.heroId!==undefined&&options.heroId!==member.heroId)return reply(res,403,{error:'Your PvP hero was locked during selection.'});
        const playerId=String(member.id),role=entry.training?TRAINING_ROLE:entry.match.crew.filter(c=>c.team===team.id)[team.members.findIndex(m=>m.id===member.id)].role;
        for(const [key,old]of entry.sessions)if(old.playerId===playerId){old.stream?.end();entry.sessions.delete(key);}
        const actor=entry.match.reconnect?.(playerId)??entry.match.join(playerId,{team:team.id,role,character:{...member,accountBound:true},name:member.name});
        if(!actor)return reply(res,409,{error:'Your assigned seat is unavailable.'});
        if(options.heroLoadout){if(entry.record.mode==='ship-wars'&&!entry.training)return reply(res,403,{error:'Your PvP loadout was frozen during selection.'});if(entry.joined.has(playerId))return reply(res,403,{error:'Your loadout was frozen at boarding.'});actor.heroLoadout=validateHeroLoadout(options.heroLoadout,member.cardUnlocks??[]);}
        if(!entry.joined.has(playerId)&&options.heroId){const result=entry.match.selectHero(playerId,options.heroId);if(!result.ok)return reply(res,result.status,{error:result.error});}
        actor.bot=false;actor.disconnected=false;const sessionToken=randomBytes(32).toString('hex');
        entry.joined.add(playerId);entry.sessions.set(sessionToken,{playerId,profileId:member.profileId,seatId:actor.id,team:team.id,seen:now(),stream:null,sequence:0,count:0,window:now()});
        return reply(res,201,{token:sessionToken,seatId:actor.id,team:actor.team,role:actor.role,accountBound:true,state:state(entry,actor.id),career:{coins:0,owned:[],loadout:{}},room:{members:team.members,code:'',captain:team.captain===member.id}});
      }
      const entry=active.get(id),session=entry?.sessions.get(token);
      if(!session)return reply(res,401,{error:'Reconnect through Tibia Pirates.'});
      if(session.profileId&&!validateProfileIdentity(session.profileId,entry.record.mode)){session.stream?.end();entry.sessions.delete(token);return reply(res,403,{error:'This account game reservation ended.'});}
      session.seen=now();if(now()-session.window>1000){session.window=now();session.count=0;}if(++session.count>65)return reply(res,429,{error:'Too many commands.'});
      if(action==='events'&&req.method==='GET'){
        session.stream?.end();res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store','X-Accel-Buffering':'no'});session.stream=res;
        session.writer=new SnapshotWriter(res,{delta:req.headers['x-naval-snapshots']===SNAPSHOT_PROTOCOL});session.writer.send(wire(entry,session.seatId));
        req.on('close',()=>{if(session.stream===res){session.stream=null;session.seen=now();entry.match.input(session.playerId,{});}});return;
      }
      if(req.method!=='POST')return reply(res,405,{error:'POST required.'});
      const payload=await body(req);
      if(action==='hero'){if(entry.status==='running')return reply(res,403,{error:'Hero and loadout are frozen at departure.'});if(entry.record.mode==='ship-wars'&&!entry.training)return reply(res,403,{error:'Your PvP hero is locked for this match.'});const result=entry.match.selectHero(session.playerId,payload.heroId);if(!result.ok)return reply(res,result.status,{error:result.error});broadcast(entry);return reply(res,200,{...result,state:state(entry,session.seatId)});}
      if(action==='input'){
        if(!Number.isSafeInteger(payload.sequence)||payload.sequence<=session.sequence)return reply(res,409,{error:'Stale input.'});session.sequence=payload.sequence;
        if(entry.status==='running')entry.match.input(session.playerId,payload.input,payload.sequence);return reply(res,200,{ok:true});
      }
      if(action==='anchor'){const result=entry.match.anchorCommand(session.playerId,payload.action);return reply(res,result.ok?200:409,result);}
      if(action==='dock'&&entry.record.mode==='fishing'&&entry.match.prototype){entry.match.prototype.dock(session.playerId);broadcast(entry);return reply(res,200,{state:state(entry,session.seatId)});}
      if(action==='release'&&entry.record.mode==='fishing'){entry.match.releaseCatch(payload.creatureId,session.team);return reply(res,200,{state:state(entry,session.seatId)});}
      if(action==='leave'){session.stream?.end();entry.sessions.delete(token);entry.match.input(session.playerId,{});if(entry.training&&!entry.recorded)await complete(entry,'cancelled','training-ended');return reply(res,200,{ok:true});}
      return reply(res,403,{error:'The match roster and equipment are locked.'});
    }catch(error){if(!res.headersSent)reply(res,error.code==='ENOENT'?404:409,{error:error.code==='ENOENT'?'File not found.':error.message});else res.end();}
  });applyHttpPolicy(server);
  return {server,active,arcade,tick,async listen(port=8794,host='127.0.0.1'){await new Promise((ok,fail)=>{server.once('error',fail);server.listen(port,host,ok);});try{await store.recover?.();await store.heartbeat?.();}catch(error){await new Promise(ok=>server.close(ok));throw error;}healthAt=now();if(autoTick){timer=setInterval(()=>void tick().catch(()=>{}),1000/30);timer.unref();}return server.address();},async close(){closed=true;clearInterval(timer);await arcade?.close();if(ownLedger)ledger.close();for(const e of active.values())for(const s of e.sessions.values())s.stream?.end();server.closeAllConnections();await new Promise(ok=>server.close(ok));}};
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){const store=await databaseStore(),app=createPiratesGateway({store,mainland:loadMainland({enabled:process.env.TW_PIRATES_MAINLAND==='on',publicPrefix:'/pirates'}),arcadeEnabled:process.env.TW_PIRATES_ARCADE==='on',arcadeSlots:Number(process.env.PIRATES_ARCADE_SLOTS??1),campaignPath:resolve(process.env.PIRATES_DATA_DIR??'build/pirates','campaign.sqlite')});await app.listen(Number(process.env.PIRATES_PORT??8794),process.env.PIRATES_HOST??'127.0.0.1');console.log('Tibia Pirates gateway ready.');for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>void app.close().then(()=>store.close()).then(()=>process.exit()));}
