import {fishingProfile,profileReadLimit} from '../profile.mjs';
import {validateHeroLoadout} from '../naval/src/hero-loadout.mjs';
import {applyHttpPolicy} from '../http-policy.mjs';
import http from 'node:http';import {readFile,stat} from 'node:fs/promises';import {createReadStream} from 'node:fs';
import { localPiratePath, readPirateAsset } from '../naval/src/hero-assets.mjs';
import {serveOutfitAsset} from '../naval/src/outfit-assets.mjs';
import {resolve,dirname,extname,sep} from 'node:path';import {fileURLToPath,pathToFileURL} from 'node:url';import {randomUUID,randomInt} from 'node:crypto';
import {FishingExpedition,FISHING_MODE} from './src/simulation.mjs';import {CareerStore} from './src/career-store.mjs';import {GEAR,SPECIES,DEFAULT_FISHING_HERO_LOADOUT} from './src/catalog.mjs';
import {normalizeCharacter} from '../naval/src/tibiaweb-character.mjs';
import {validHeroId} from '../naval/src/heroes.mjs';
import {setupKrakenReview} from './src/development-kraken.mjs';
import {loadMainland} from '../naval/mainland.mjs';
import {setupLeviathanReview} from './src/development-leviathan.mjs';
import {SNAPSHOT_PROTOCOL,prepareSnapshot} from '../naval/src/snapshot-codec.mjs';
import {SnapshotWriter} from '../naval/src/snapshot-writer.mjs';
const ROOT=dirname(fileURLToPath(import.meta.url)),MODS=dirname(ROOT);
const MIME={'.webp':'image/webp','.woff2':'font/woff2','.wav':'audio/wav','.glb':'model/gltf-binary','.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.svg':'image/svg+xml'};
const json=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
async function payload(req){let length=0,data='';for await(const b of req){length+=b.length;if(length>8192)throw Error('Request is too large.');data+=b;}const result=JSON.parse(data||'{}');if(!result||Array.isArray(result)||typeof result!=='object')throw Error('Invalid request.');return result;}
export function createFishingServer({dataPath=':memory:',authenticate=null,piratesAuthority=null,resolveHeroUnlocks=async()=>[],resolveIdentity=()=>null,validateProfileIdentity=()=>true,development=false,experimentalCameras=false,forcePrototype=process.env.TW_FISHING_FORCE_PROTOTYPE==='on',tibiaAssets=resolve(ROOT,'../../../assets/client/860'),pirateAssets,expeditionFactory=options=>new FishingExpedition(options),developmentAction,mainland=null}={}){
  if(experimentalCameras&&!development&&!mainland)throw Error('Experimental cameras require the private development preview.');
  if(mainland)experimentalCameras=true;
  if(mainland){const create=expeditionFactory;expeditionFactory=options=>create({...options,coastalMap:mainland.profile});}
  const allowProfileRead=profileReadLimit();
  const store=new CareerStore(dataPath),rooms=new Map(),sessions=new Map();let timer;
  const guestIdentity=req=>{const cookie=/(?:^|;\s*)deepwater_guest=([a-f0-9-]+)/.exec(req.headers.cookie??'')?.[1];return resolveIdentity(req)??(cookie?store.db.prepare('SELECT identity FROM guests WHERE token=?').get(cookie)?.identity:null);};
  const roomState=(room,identity,state=room.match.snapshot())=>({...(room.training?{training:true}:{}),state:{...state,...(state.result?{result:{...state.result,personal:store.receipt(state.id,identity)}}:{})},room:{code:room.code,captain:room.captain===identity,ready:[...room.ready],members:room.match.crew.filter(a=>a.playerId).map(a=>({id:a.id,name:a.name,ready:room.ready.has(a.playerId),connected:!a.bot}))},career:store.load(identity)});
  const broadcast=room=>{let state,prepared;for(const session of sessions.values())if(session.room===room&&session.stream&&!session.stream.destroyed){
    state??=room.match.snapshot({immutableMetadata:true});prepared??=prepareSnapshot(state);
    session.writer.send(prepareSnapshot(roomState(room,session.identity,state),{state:prepared}));
  }};
  function freezeGear(room){room.match.captainId=room.captain;room.match.ships[0].reinforcedNetRope=store.load(room.captain).owned.includes('reinforced-rope');for(const actor of room.match.crew.filter(a=>a.playerId)){const career=store.load(actor.playerId);actor.netQuality=career.owned.includes('net-superior')?'superior':career.owned.includes('net-reinforced')?'reinforced':'basic';}}
  function reboard(match,actors){for(const a of actors)match.join(a.playerId,{name:a.name,character:a.character,heroId:a.heroId,heroUnlocks:a.heroUnlocks,cardUnlocks:a.cardUnlocks,heroLoadout:a.heroLoadout});}
  function newRoom(identity,training){return {code:randomUUID().slice(0,6).toUpperCase(),captain:identity,ready:new Set(),match:expeditionFactory({forcePrototype,id:randomUUID(),seed:randomInt(1,2147483647),loadout:store.load(identity).loadout}),training,settled:false,departure:null,lastTick:performance.now(),created:Date.now()};}
  function abandonSeat(session){
    const room=session.room,actor=room.match.crew.find(a=>a.playerId===session.identity);settle(room);
    session.stream?.end();session.stream=null;session.writer=null;room.match.leave(session.identity);room.ready.delete(session.identity);
    if(!room.match.result)room.match.participants=room.match.participants.filter(id=>id!==session.identity);
    if(actor){actor.playerId=null;actor.disconnected=true;}
    const next=[...sessions.values()].find(s=>s!==session&&s.room===room);
    if(room.captain===session.identity&&next)room.captain=next.identity;
    if(!next){if(!room.match.result)room.match.finish('cancelled');rooms.delete(room.code);}else broadcast(room);
  }
  function embark(room,identity){
    if(room.match.phase!=='harbor')return;
    room.ready.add(identity);if(room.captain===identity)room.autoDepart=true;
    if(room.autoDepart&&room.match.crew.every(a=>!a.playerId||room.ready.has(a.playerId))){freezeGear(room);room.match.start();room.departure=Date.now();room.lastTick=performance.now();}
  }
  // L92: a training voyage never settles: no coins, discoveries or best catches.
  function settle(room){if(room.training){room.settled=true;return;}if(room.match.result&&!room.settled){store.settle(room.match.result);for(const actor of room.match.crew.filter(a=>a.playerId))actor.cardUnlocks=store.marine.unlocks(actor.playerId);room.settled=true;}}
  const server=http.createServer(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'");
    try{
      const url=new URL(req.url,'http://'+req.headers.host),path=url.pathname;
      if(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)return json(res,403,{error:'Same-origin access required.'});
      if(mainland&&await mainland.serve(req,res))return;
      if(path==='/api/profile'){if(!allowProfileRead(req))return json(res,429,{error:'Wait a moment before refreshing your captain profile.'});if(req.method!=='GET'||url.search)return json(res,405,{error:'Use a read-only profile request with a header ticket.'});const owner=piratesAuthority?await piratesAuthority.authorizeProfile?.(req.headers.authorization?.replace(/^Bearer /,'')):null;const identity=piratesAuthority?owner?.id:guestIdentity(req);if(!identity)return json(res,403,{error:'Refresh the harbor to read your fishing career.'});return json(res,200,{fishing:fishingProfile(store,String(identity))});}
      if(path==='/api/status'){
        const lease=piratesAuthority?await piratesAuthority.authorizeExpedition(req.headers.authorization?.replace(/^Bearer /,'')):null;
        return json(res,200,{mode:FISHING_MODE,accountRequired:Boolean(authenticate),development,experimentalCameras,forcePrototype,cardUnlocks:lease?await piratesAuthority.cardUnlocks?.(lease.id)??[]:store.marine.unlocks(guestIdentity(req)??''),heroUnlocks:lease?await piratesAuthority.heroUnlocks?.(lease.id)??[]:await resolveHeroUnlocks(req)});
      }
      if(path==='/api/session'&&req.method==='POST'){
        const body=await payload(req);let identity,character,training=false,characterId=null,accountId=null;
        if(body.embark===true&&!validHeroId(body.heroId))return json(res,400,{error:'Choose one of the five pirate heroes.'});
        if(authenticate){const auth=await authenticate(req,body);if(!auth?.accountId||!auth.character)return json(res,401,{error:'Sign in and choose an owned character.'});accountId=auth.accountId;if(piratesAuthority){const lease=await piratesAuthority.authorizeExpedition(body.piratesTicket);if(!lease||lease.accountId!==auth.accountId||lease.name!==auth.character.name)return json(res,403,{error:'Enter an expedition through Harbor.'});training=lease.training===true;characterId=lease.id;}else training=auth.character.training===true;identity=characterId?String(characterId):'account:'+auth.accountId;character=normalizeCharacter(auth.character,true);if(!character)return json(res,401,{error:'Invalid owned character.'});}
        else{const cookie=/(?:^|;\s*)deepwater_guest=([a-f0-9-]+)/.exec(req.headers.cookie??'')?.[1],old=cookie&&store.db.prepare('SELECT identity FROM guests WHERE token=?').get(cookie);let token=cookie;if(old)identity=old.identity;else{token=randomUUID();identity='guest:'+randomUUID();store.db.prepare('INSERT INTO guests VALUES(?,?)').run(token,identity);}identity=resolveIdentity(req)??identity;res.setHeader('Set-Cookie',`deepwater_guest=${token}; HttpOnly; SameSite=Strict; Path=/`);character=normalizeCharacter(body.character);training=body.training===true;}
        if(characterId)store.bindCharacter(identity,accountId);
        let room=[...rooms.values()].find(r=>r.match.phase!=='finished'&&r.match.crew.some(a=>a.playerId===identity));
        if(body.roomCode){const wanted=rooms.get(String(body.roomCode).toUpperCase());if(!wanted)return json(res,404,{error:'Crew room not found.'});if(room&&room!==wanted)return json(res,409,{error:'Leave your current voyage first.'});if(wanted.training||training)return json(res,409,{error:'Training voyages are private.'});room=wanted;}
        if(room&&Boolean(room.training)!==training)return json(res,409,{error:'Finish your current voyage first.'});
        if(!room){if(rooms.size>=32)return json(res,503,{error:'The harbor is full.'});room=newRoom(identity,training);rooms.set(room.code,room);}
        const heroUnlocks=authenticate&&piratesAuthority?await piratesAuthority.heroUnlocks?.(characterId)??[]:await resolveHeroUnlocks(req);
        const cardUnlocks=piratesAuthority?await piratesAuthority.cardUnlocks?.(characterId)??[]:store.marine.unlocks(identity);
        const heroLoadout=validateHeroLoadout(body.heroLoadout??store.marine.loadout(identity,DEFAULT_FISHING_HERO_LOADOUT),cardUnlocks);
        const actor=room.match.reconnect(identity)??room.match.join(identity,{name:character?.name??body.name,character,heroId:body.heroId,heroUnlocks,cardUnlocks,heroLoadout});if(!actor)return json(res,409,{error:'The crew is full or this hero is locked. Defeat the boss in the campaign.'});
        actor.netQuality=store.load(identity).owned.includes('net-superior')?'superior':store.load(identity).owned.includes('net-reinforced')?'reinforced':'basic';
        for(const [key,old]of sessions)if(old.identity===identity){old.stream?.end();sessions.delete(key);}
        const token=randomUUID(),session={identity,room,piratesTicket:body.piratesTicket,leaseSeen:Date.now(),seatId:actor.id,sequence:0,stream:null,lastSeen:Date.now(),window:Date.now(),requests:0};sessions.set(token,session);
        if(body.embark===true)embark(room,identity);broadcast(room);
        return json(res,200,{token,seatId:actor.id,accountBound:Boolean(authenticate),...roomState(room,identity),gear:GEAR,species:SPECIES});
      }
      if(path.startsWith('/api/')){
        const token=req.headers.authorization?.replace(/^Bearer /,''),session=url.searchParams.has('session')?null:sessions.get(token);
        if(!session||!validateProfileIdentity(session.identity))return json(res,401,{error:'Session expired. Reconnect to the pirates.'});
        if(piratesAuthority&&Date.now()-(session.leaseSeen??0)>5000){if(!await piratesAuthority.touchExpedition(session.piratesTicket))return json(res,403,{error:'Your expedition reservation expired. Return to Harbor.'});session.leaseSeen=Date.now();}session.lastSeen=Date.now();const room=session.room;
        if(path==='/api/events'&&req.method==='GET'){session.stream?.end();session.writer=new SnapshotWriter(res,{delta:req.headers['x-naval-snapshots']===SNAPSHOT_PROTOCOL});res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store',Connection:'keep-alive'});session.stream=res;const value=roomState(room,session.identity);session.writer.send(value);req.on('close',()=>{if(session.stream===res){session.stream=null;session.writer=null;session.lastSeen=Date.now();}});return;}
        if(req.method!=='POST')return json(res,405,{error:'POST required.'});
        if(Date.now()-session.window>1000){session.window=Date.now();session.requests=0;}if(++session.requests>70)return json(res,429,{error:'Too many commands.'});
        const body=await payload(req),captain=room.captain===session.identity;
        if(path==='/api/input'){if(!Number.isSafeInteger(body.sequence)||body.sequence<=session.sequence)return json(res,409,{error:'Stale input.'});session.sequence=body.sequence;room.match.input(session.identity,body.input,body.sequence);return json(res,200,{ok:true});}
        if(path==='/api/hero'){if(room.match.phase!=='harbor')throw Error('Hero and loadout are frozen at departure.');const current=room.match.crew.find(a=>a.playerId===session.identity);current.cardUnlocks=piratesAuthority?await piratesAuthority.cardUnlocks?.(session.identity)??[]:store.marine.unlocks(session.identity);const next=validateHeroLoadout(body.heroLoadout??current.heroLoadout,current.cardUnlocks??[]);const result=room.match.selectHero(session.identity,body.heroId);if(!result.ok)return json(res,result.status,{error:result.error});current.heroLoadout=next;room.ready.delete(session.identity);store.marine.equip(session.identity,next,current.cardUnlocks??[]);if(body.embark===true)embark(room,session.identity);broadcast(room);return json(res,200,{...result,...roomState(room,session.identity)});}
        if(path==='/api/harbor'){
          if(room.match.phase==='harbor')return json(res,200,{seatId:session.seatId,...roomState(room,session.identity)});
          settle(room);const current=room.match.crew.find(a=>a.playerId===session.identity);
          const cardUnlocks=piratesAuthority?await piratesAuthority.cardUnlocks?.(session.identity)??[]:store.marine.unlocks(session.identity);
          if(rooms.size>=32&&[...sessions.values()].some(s=>s!==session&&s.room===room))return json(res,503,{error:'The harbor is full. Your current voyage is unchanged.'});
          const next=newRoom(session.identity,room.training);
          reboard(next.match,[{...current,cardUnlocks}]);const actor=next.match.crew.find(a=>a.playerId===session.identity);if(!actor)throw Error('Your harbor seat is unavailable.');
          abandonSeat(session);rooms.set(next.code,next);session.room=next;session.seatId=actor.id;
          return json(res,200,{seatId:actor.id,...roomState(next,session.identity)});
        }
        if(path==='/api/join'){
          const target=rooms.get(String(body.roomCode??'').toUpperCase());if(!target)throw Error('Crew room not found.');
          if(room.match.phase!=='harbor'||target.match.phase!=='harbor')throw Error('Join crews before departure.');if(room.training||target.training)throw Error('Training voyages are private.');
          if(target===room)return json(res,200,{seatId:session.seatId,...roomState(room,session.identity)});
          const prior=room.match.crew.find(a=>a.playerId===session.identity),actor=target.match.join(session.identity,{name:prior.name,character:prior.character,heroId:prior.heroId,heroUnlocks:prior.heroUnlocks,cardUnlocks:prior.cardUnlocks,heroLoadout:prior.heroLoadout});if(!actor)throw Error('That crew is full.');
          room.match.leave(session.identity);room.ready.delete(session.identity);session.room=target;session.seatId=actor.id;session.stream?.end();session.stream=null;
          const remaining=[...sessions.values()].find(s=>s.room===room);if(room.captain===session.identity&&remaining)room.captain=remaining.identity;if(!remaining)rooms.delete(room.code);
          broadcast(room);broadcast(target);return json(res,200,{seatId:actor.id,...roomState(target,session.identity)});
        }
        if(path==='/api/ready'){if(room.match.phase!=='harbor')throw Error('Already at sea.');if(body.ready===false)room.ready.delete(session.identity);else room.ready.add(session.identity);}
        else if(path==='/api/start'){if(!captain)throw Error('Only the captain can depart.');if(room.match.phase!=='harbor')throw Error('Already at sea.');if(room.match.crew.some(a=>!a.bot&&a.playerId!==session.identity&&!room.ready.has(a.playerId)))throw Error('Every crewmate must be ready.');room.ready.add(session.identity);freezeGear(room);room.match.start();room.departure=Date.now();room.lastTick=performance.now();}
        else if(path==='/api/order'){if(!captain)throw Error('Only the captain assigns crew jobs.');room.match.assignBot(body.actorId,body.order);}
        else if(path==='/api/anchor'){const result=room.match.anchorCommand(session.identity,body.action);if(!result.ok)throw Error(result.error);}
        else if(path==='/api/release'){if(!captain)throw Error('Only the captain can release a shared catch.');room.match.releaseCatch(body.creatureId);}
        else if(path==='/api/purchase'){if(room.training)throw Error('Training changes nothing in your career.');if(room.match.phase==='live')throw Error('Visit the harbor to buy equipment.');store.purchase(session.identity,body.itemId);room.ready.delete(session.identity);}
        else if(path==='/api/equip'){if(room.training)throw Error('Training changes nothing in your career.');if(room.match.phase!=='harbor')throw Error('Equipment is frozen during the voyage.');store.equip(session.identity,body.loadout);room.ready.delete(session.identity);if(captain){const old=room.match;room.match=expeditionFactory({forcePrototype,id:old.id,seed:old.seed,loadout:store.load(session.identity).loadout});reboard(room.match,old.crew.filter(a=>!a.bot));room.ready.clear();}}
        else if(path==='/api/dock'){if(!room.match.prototype||!captain)throw Error('Only the prototype captain can dock.');room.match.prototype.dock(session.identity);settle(room);}
        else if(path==='/api/restart'){if(!captain||room.match.phase!=='finished')throw Error('The captain can return after the voyage.');settle(room);const old=room.match;room.match=expeditionFactory({forcePrototype,id:randomUUID(),seed:randomInt(1,2147483647),loadout:store.load(session.identity).loadout});reboard(room.match,old.crew.filter(a=>a.playerId));room.ready.clear();room.autoDepart=false;room.settled=false;room.departure=null;}
        else if(path==='/api/leave'){
          if(body.abandon!==undefined&&typeof body.abandon!=='boolean')throw Error('Choose a boolean abandon state.');
          if(body.abandon===true)abandonSeat(session);
          else{session.stream?.end();room.match.leave(session.identity);room.ready.delete(session.identity);const next=[...sessions.values()].find(s=>s!==session&&s.room===room);if(captain&&next)room.captain=next.identity;}
          sessions.delete(token);broadcast(room);
          return json(res,200,{ok:true});
        }
        else if(path==='/api/development'&&development&&['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)){const c=room.match.creatures.find(c=>c.id===body.creatureId)||room.match.creatures[0];if(body.action==='hook'){room.match.environment.sample=()=>({wind:{x:0,y:0},current:{x:0,y:0}});const a=room.match.crew.find(a=>a.playerId===session.identity),ship=room.match.ships[0],w=ship.harpoons[0];const obj=(await import('../naval/src/naval-core.mjs')).objectById(w.id,ship);a.local={...obj.stand};if(a.stationId!==w.id)room.match.interact(session.identity,w.id);c.x=ship.x+9;c.y=ship.y-1;c.vx=c.vy=0;room.match.hookCreature(c,w.id);}
          else if(body.action==='exhaust'){const ship=room.match.ships[0];c.stamina=0;c.x=ship.x+5;c.y=ship.y-1;c.vx=ship.vx;c.vy=ship.vy;c.heading=0;for(const t of room.match.cables.filter(t=>t.targetId===c.id)){const {localToWorld}=await import('../naval/src/naval-core.mjs');const a=localToWorld(ship,t.mount),b=localToWorld(c,t.anchor);t.length=Math.hypot(a.x-b.x,a.y-b.y);}}
          else if(body.action==='leviathan'){setupLeviathanReview(room.match,body.stage);room.developmentPaused=true;}
          else if(body.action==='kraken'){setupKrakenReview(room.match,body.stage);room.developmentPaused=true;}
          else if(body.action==='pause'){if(typeof body.paused!=='boolean')throw Error('Choose a boolean pause state.');room.developmentPaused=body.paused;room.lastTick=performance.now();}
          else if(body.action==='inspect'){}else if(body.action==='finish')room.match.finish('timeout');else if(body.action==='sink')room.match.damageShip(99999);else if(!developmentAction?.(room,session,body))throw Error('Unknown development action.');settle(room);}
        else return json(res,404,{error:'Unknown command.'});
        broadcast(room);return json(res,200,roomState(room,session.identity));
      }
      if(!['GET','HEAD'].includes(req.method))return json(res,405,{error:'Read only.'});
      if(await serveOutfitAsset(req,res,path))return;
      if(['/assets/860/Tibia.dat','/assets/860/Tibia.spr'].includes(path)){
        const file=resolve(tibiaAssets,path.endsWith('.dat')?'Tibia.dat':'Tibia.spr'),size=(await stat(file)).size;let start=0,end=size-1,status=200;
        if(req.headers.range){const m=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range);if(!m||Number(m[1])>=size||m[2]&&Number(m[2])<Number(m[1])){res.writeHead(416,{'Content-Range':`bytes */${size}`});return res.end();}start=Number(m[1]);end=m[2]?Math.min(size-1,Number(m[2])):size-1;status=206;}
        res.writeHead(status,{'Content-Type':'application/octet-stream','Accept-Ranges':'bytes','Content-Length':end-start+1,...(status===206?{'Content-Range':`bytes ${start}-${end}/${size}`}:{})});if(req.method==='HEAD')return res.end();return createReadStream(file,{start,end}).on('error',()=>res.destroy()).pipe(res);
      }
      const pirate=localPiratePath(path,pirateAssets);
      if(pirate&&['GET','HEAD'].includes(req.method)){const content=await readPirateAsset(url.pathname,pirateAssets);res.writeHead(200,{'Content-Type':'model/gltf-binary','Cache-Control':'private, no-cache'});return res.end(req.method==='HEAD'?undefined:content);}
      const decoded=decodeURIComponent(path),module=/^\/modules\/(fishing|naval)\/(src|vendor|assets|web)\//.test(decoded),file=module?resolve(MODS,'.'+decoded.slice('/modules'.length)):resolve(ROOT,'web',decoded==='/'?'index.html':'.'+decoded);
      if(!(module?file.startsWith(MODS+sep):file.startsWith(resolve(ROOT,'web')+sep))||file.includes(sep+'.')||!MIME[extname(file)])return json(res,404,{error:'Not found.'});
      const content=await readFile(file);res.writeHead(200,{'Content-Type':MIME[extname(file)],'Cache-Control':'no-cache'});res.end(req.method==='HEAD'?undefined:content);
    }catch(error){if(!res.headersSent)json(res,error.code==='ENOENT'?404:400,{error:error.code==='ENOENT'?'File not found.':error.message});else res.end();}
  });
  applyHttpPolicy(server);
  let publishing=false,publishAt=0;
  function tick(){if(piratesAuthority?.publishMarineCard&&!publishing&&Date.now()-publishAt>1000){publishing=true;publishAt=Date.now();void (async()=>{for(const result of await piratesAuthority.pendingFishingResults?.()??[]){for(const [id,accountId]of Object.entries(result.accountIds??{}))store.bindCharacter(id,accountId);store.settle(result);await piratesAuthority.acknowledgeFishingResult(result.id,Object.fromEntries(result.participants.map(id=>[id,store.receipt(result.id,id)])));}await store.marine.publish(row=>piratesAuthority.publishMarineCard(row));})().catch(error=>console.error('Marine card publication pending:',error.message)).finally(()=>{publishing=false;});}if(piratesAuthority)for(const [token,s]of sessions)if(s.stream&&Date.now()-(s.leaseSeen??0)>20000&&!s.leasePending){s.leasePending=true;void piratesAuthority.touchExpedition(s.piratesTicket).then(ok=>{if(ok)s.leaseSeen=Date.now();else{s.stream?.end();s.room.match.leave(s.identity);sessions.delete(token);}}).catch(()=>{}).finally(()=>{s.leasePending=false;});}const now=performance.now();for(const room of rooms.values()){
    if(['live','aftermath'].includes(room.match.phase)){if(development&&room.developmentPaused){room.lastTick=now;room.departure=Date.now()-room.match.time*1000;}else{let steps=Math.min(12,Math.floor((now-room.lastTick)/(1000/30)));room.lastTick+=steps*1000/30;for(let n=0;n<steps;n++)room.match.step(1/30);if(Date.now()-room.departure>=600000&&room.match.phase==='live')room.match.finish('timeout');}settle(room);}
    if(room.match.phase==='finished')room.match.step(1/30);
    settle(room);broadcast(room);
    if(room.match.phase!=='live'&&Date.now()-room.created>300000&&![...sessions.values()].some(s=>s.room===room&&(s.stream||Date.now()-s.lastSeen<20000))){rooms.delete(room.code);for(const [token,s]of sessions)if(s.room===room)sessions.delete(token);}
  }
    for(const session of sessions.values())if(!session.stream&&Date.now()-session.lastSeen>20000){const a=session.room.match.crew.find(a=>a.playerId===session.identity);if(a&&!a.bot){session.room.match.leave(session.identity);if(session.room.captain===session.identity){const next=[...sessions.values()].find(s=>s.room===session.room&&s.stream);if(next)session.room.captain=next.identity;}}}
  }
  return {server,rooms,store,tick,leaveIdentity(identity){for(const [key,s]of sessions)if(s.identity===identity){abandonSeat(s);sessions.delete(key);}},listen(port=8789,host='127.0.0.1'){if(experimentalCameras&&!['127.0.0.1','::1','localhost'].includes(host))return Promise.reject(Error('Experimental cameras bind to loopback only.'));return new Promise((ok,fail)=>{server.once('error',fail);server.listen(port,host,()=>{server.removeListener('error',fail);timer=setInterval(tick,1000/30);ok(server.address());});});},async close(){clearInterval(timer);for(const s of sessions.values())s.stream?.end();await new Promise(ok=>server.close(ok));store.close();}};
}
// Review M2: the only identity is the TFS-issued Harbor expedition ticket (naval_expeditions, created by
// glue/pirates.lua for the logged-in sender). The player's master account token is never accepted or forwarded.
export function piratesTicketResolver(authority){return async req=>{const ticket=req.headers.authorization?.replace(/^Bearer /,'');if(!/^[a-f0-9]{64}$/.test(ticket??''))return null;const lease=await authority.authorizeExpedition(ticket);if(!lease||!Number.isSafeInteger(lease.accountId)||lease.accountId<1||typeof lease.name!=='string')return null;return {accountId:lease.accountId,character:lease};};}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){const dataDir=process.env.FISHING_DATA_DIR??resolve(process.env.XDG_DATA_HOME??resolve(process.env.HOME??process.env.USERPROFILE??'.','.local/share'),'deepwater');if(process.env.FISHING_ACCOUNT_API)throw Error('FISHING_ACCOUNT_API was removed (review M2): set FISHING_PIRATES_AUTH=on, Deepwater accepts only Pirates expedition tickets.');const piratesAuthority=process.env.FISHING_PIRATES_AUTH==='on'?await (await import('../database.mjs')).databaseStore():null;const app=createFishingServer({mainland:loadMainland({enabled:process.env.TW_PIRATES_MAINLAND==='on',publicPrefix:piratesAuthority?'/fishing':''}),piratesAuthority,dataPath:resolve(dataDir,'career.sqlite'),authenticate:piratesAuthority?piratesTicketResolver(piratesAuthority):null,development:process.env.FISHING_DEVELOPMENT==='1'});app.listen(Number(process.env.FISHING_PORT??8789),process.env.FISHING_HOST??'127.0.0.1').then(a=>console.log(`Deepwater ready: http://127.0.0.1:${a.port}`)).catch(error=>{console.error(error.code==='EADDRINUSE'?'Port is occupied. Use Pirates-Start.bat or set FISHING_PORT.':error.message);process.exitCode=1;});for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>app.close().then(()=>process.exit()));}
