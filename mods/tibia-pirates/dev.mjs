import {arcadeProfile,fishingProfile} from './profile.mjs';
import {existsSync} from 'node:fs';
import {loadMainland,MAINLAND_DIRECTORY} from './naval/mainland.mjs';
import {MarineStore} from './naval/src/marine-store.mjs';
import http from 'node:http';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomBytes,randomUUID} from 'node:crypto';
import {createShipWarsServer} from './naval/server.mjs';
import {createLanternServer} from './naval/lantern-server.mjs';
import {LanternStore} from './naval/src/lantern/store.mjs';
import {loadLanternMainland} from './naval/src/lantern/map.mjs';
import {createBountyCampaignServer} from './naval/bounties-server.mjs';
import {BountyStore} from './naval/src/bounty-store.mjs';
import {createFishingServer} from './fishing/server.mjs';
import {createPiratesGateway} from './gateway/server.mjs';
import {createLocalAuthority} from './local/authority.mjs';
import {browserAccess} from './local/browser-access.mjs';
import {createLocalLobby} from './local/lobby.mjs';
import {applyHttpPolicy} from './http-policy.mjs';

const html=(res,content)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end(content);};
const page=(title,content,camp)=>`<!doctype html><html lang="en" ${camp?'data-mainland':'data-standalone'}><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · Tibia Pirates</title><link rel="icon" href="data:,"><style>html,body,#game{margin:0;width:100%;height:100%;background:#071c27;color:#e9dec0;font:16px Georgia,serif}a{color:#dfb96b}body>main{max-width:1100px;margin:auto;padding:8vh 24px}h1{font-size:54px;font-weight:400}nav{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:24px}nav a{padding:30px;text-decoration:none;background:#102934;border:1px solid #8c7850}nav h2{margin:0 0 20px}p{line-height:1.7}</style>${content}${camp?'<script type="module" src="/account.mjs"></script>':''}</html>`;
/** A loopback-only playable mod preview. Hosted matchmaking uses the authoritative TibiaCamp adapter. */
export async function createPiratesDev({camp=null,guestWorld=false,directory=resolve(import.meta.dirname,'../../build/pirates-dev'),mainland=null,worldAtlasDirectory,editorProject,lanternMainland=null,worldEnabled=process.env.TW_PIRATES_WORLD==='on',lanternEnabled=process.env.TW_PIRATES_LANTERN==='on',forcePrototype=process.env.TW_FISHING_FORCE_PROTOTYPE==='on',local=true,ticketSecret,allowedOrigin}={}){
  if(lanternEnabled&&!mainland)throw Error('Lantern Sea requires the private mainland export. Run npm run fishing:mainland:build, then npm run pirates:lantern.');
  await mkdir(directory,{recursive:true});
  let worldRuntime=null,gameProfiles=null;
  const marine=new MarineStore(resolve(directory,'fishing.sqlite'));
  const legacyProfile=req=>{const token=/\btw_bounty=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie??'')?.[1];return ledger.guest(token);};
  const profile=req=>{const s=gameProfiles?.session(req);return s?gameProfiles.identity(req,s.kind):legacyProfile(req);};
  const ledger=new BountyStore(resolve(directory,'campaign.sqlite'));
  const lobby=await createLocalLobby({privateWorld:Boolean(camp)}),authority=await createLocalAuthority({heroUnlocks:p=>ledger.heroUnlocks(gameProfiles?.entitlement(p.profileId,'arcade')??p.profileId),cardUnlocks:p=>marine.unlocks(gameProfiles?.entitlement(p.profileId,'fishing')??p.profileId)});
  const guestUnlocks=req=>{const identity=profile(req);return identity?ledger.heroUnlocks(gameProfiles?.entitlement(identity,'arcade')??identity):[];};
  const arcade=createBountyCampaignServer({enabled:true,store:ledger,marineStore:marine,resolveProfileIdentity:req=>gameProfiles?.identity(req,'arcade')??legacyProfile(req),validateProfileIdentity:id=>gameProfiles?.valid(id,'arcade')??true});
  const naval=createShipWarsServer({tibiaAssets:camp?.client,resolveHeroUnlocks:guestUnlocks,marineStore:marine,resolveProfileIdentity:req=>gameProfiles?.identity(req,'ship-wars')??legacyProfile(req),validateProfileIdentity:id=>gameProfiles?.valid(id,'ship-wars')??true,mainland});
  const fishing=createFishingServer({dataPath:resolve(directory,'fishing.sqlite'),resolveHeroUnlocks:guestUnlocks,resolveIdentity:req=>gameProfiles?.identity(req,'fishing')??null,validateProfileIdentity:id=>gameProfiles?.valid(id,'fishing')??true,mainland,forcePrototype});
  const fishingGuestIdentity=req=>{const token=/\bdeepwater_guest=([a-f0-9-]+)/.exec(req.headers.cookie??'')?.[1];return token?fishing.store.db.prepare('SELECT identity FROM guests WHERE token=?').get(token)?.identity:null;};
  authority.store.publishFishingResult=async result=>{const record=await authority.store.match(result.id),identities=new Map(record.teams.flatMap(t=>t.members).map(p=>[String(p.id),p.profileId??String(p.id)]));const map=id=>identities.get(String(id))??String(id);fishing.store.settle({...result,participants:result.participants.map(map),teams:result.teams.map(t=>({...t,participants:t.participants.map(map)}))});};
  authority.store.fishingReceipts=async id=>{const record=await authority.store.match(id),receipts=Object.fromEntries(fishing.store.db.prepare('SELECT identity,result FROM settlements WHERE voyage=?').all(id).map(r=>[r.identity,JSON.parse(r.result)]));return Object.fromEntries(record.teams.flatMap(t=>t.members).map(p=>[String(p.id),receipts[p.profileId??String(p.id)]]));};
  const assets=createPiratesGateway({store:authority.store,mainland,forcePrototype,validateProfileIdentity:(id,kind)=>gameProfiles?.valid(id,kind)??true});
  if(worldEnabled){
    if(!mainland)throw Error('The persistent world needs the all-floor native mainland export.');
    const {createWorldRuntime}=await import('./world/runtime.mjs'),{GameProfiles}=await import('./world/game-profiles.mjs');
    worldRuntime=await createWorldRuntime({standalone:Boolean(camp),directory:resolve(directory,'world'),atlasDirectory:worldAtlasDirectory,local,ticketSecret,allowedOrigin,
      legacyProof:(req,kind)=>kind==='fishing'?fishingGuestIdentity(req):legacyProfile(req),
      gameEntry:async({account,profile:gameProfile,returning,req,res})=>{
        const previous=gameProfiles.session(req),identity=gameProfile&&(gameProfile.identity??gameProfile.legacy??gameProfile.id);
        if(previous&&(returning||previous.identity!==identity)){if(previous.account!==account)throw Error('This game reservation belongs to another account.');authority.leaveProfile(previous.identity);if(previous.kind==='fishing')fishing.leaveIdentity?.(previous.identity);else if(previous.kind==='arcade')arcade.leaveIdentity?.(previous.identity);else naval.leaveIdentity?.(previous.identity);gameProfiles.end(req,res,account);}
        if(returning)return {ok:true};
        const captain=authority.createGuest(identity,{id:gameProfiles.captainId(identity)});gameProfiles.begin(account,gameProfile,res);
        return {path:gameProfile.kind==='arcade'?'/solo':gameProfile.kind==='fishing'?'/deepwater':camp?'/training':'/games/crew?activity=pvp',captain};
      }});gameProfiles=new GameProfiles(worldRuntime.store,{secure:!local});for(const record of worldRuntime.store.objects('game-match'))authority.records.set(record.id,record);const complete=authority.store.complete;authority.store.complete=async record=>{await complete(record);if(!record.training)worldRuntime.store.putObject('game-match',record);};
  }
  if(guestWorld){
    const {createGuestWorld}=await import('./world/guest.mjs');
    worldRuntime=await createGuestWorld(resolve(directory,'island'),worldAtlasDirectory);
  }
  const lantern=lanternEnabled&&!worldEnabled&&mainland?createLanternServer({mainland:lanternMainland??loadLanternMainland(),store:new LanternStore(resolve(directory,'lantern-native.sqlite')),resolveIdentity:profile,resolveUnlocks:req=>({heroUnlocks:guestUnlocks(req),cardUnlocks:[...new Set([...marine.unlocks(profile(req)??''),...marine.unlocks(fishingGuestIdentity(req)??'')])]})}):null;
  const children=[arcade,naval,fishing,assets,...(lantern?[lantern]:[]),...(worldRuntime?[worldRuntime]:[])];
  try{for(const child of children)await child.listen(0,'127.0.0.1');}catch(error){await Promise.allSettled(children.map(child=>child.close()));marine.close();ledger.close();authority.close();throw error;}
  let worldEditor = null;
  if (local && mainland && !guestWorld && !camp) {
    const {createWorldEditor} = await import('./local/world-editor.mjs');
    worldEditor = createWorldEditor({directory: worldAtlasDirectory ?? MAINLAND_DIRECTORY, enabled: true, project: editorProject});
  }
  const access=camp&&browserAccess({accounts:worldRuntime.accounts,profiles:gameProfiles,lobby});
  const home=local?'/':'/world/';const rates=new Map(),timer=setInterval(()=>authority.tick(),250);
  const server=http.createServer(async(req,res)=>{try{
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
    const url=new URL(req.url,'http://localhost');if(!local&&url.pathname.startsWith('/world-fishing/')){req.url=req.url.replace('/world-fishing/','/fishing/');url.pathname=url.pathname.replace('/world-fishing/','/fishing/');}if(!local&&/^\/(modules|matches|coastal-native)\//.test(url.pathname)){req.url='/pirates'+req.url;url.pathname='/pirates'+url.pathname;}
    if(local&&!['127.0.0.1','localhost','[::1]'].includes(new URL('http://'+req.headers.host).hostname)||req.headers.origin&&(allowedOrigin?req.headers.origin!==allowedOrigin:new URL(req.headers.origin).host!==req.headers.host)){res.writeHead(403);res.end('Same-origin loopback access required.');return;}
    if(access&&await access(req,res,url))return;
    if(camp&&await camp.serve(req,res,url))return;
    if(camp&&/^\/assets\/(860|tibiaweb)\/Tibia\.(dat|spr)$/.test(url.pathname)){naval.server.emit('request',req,res);return;}
    if(guestWorld&&['/world','/world/'].includes(url.pathname)){await lobby(req,res,url);return;}
    if(worldEditor&&await worldEditor(req,res,url))return;
    if(worldRuntime){if(await worldRuntime.portal?.(req,res,url))return;if(await worldRuntime.route(req,res))return;}
    if(url.pathname==='/lantern/status'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({enabled:Boolean(lantern)}));return;}
    if(url.pathname==='/lantern'){
      if(worldRuntime){res.writeHead(302,{Location:home});res.end();return;}
      if(!lantern)return html(res,page('The Lantern Sea','<main><h1>The Lantern Sea</h1><p>Start the local open world with <code>npm run pirates:lantern</code>. It requires the private mainland export.</p><a href="/">Return to Pirates</a></main>'));
      if(!profile(req)){const token=randomBytes(32).toString('hex');ledger.addGuest(token,'guest:'+randomUUID());res.setHeader('Set-Cookie',`tw_bounty=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`);}
      return html(res,page('The Lantern Sea',`<div id="game"></div><script type="module">import {mountLanternSea} from '/pirates/modules/naval/src/lantern/client.mjs';const character=JSON.parse(sessionStorage.getItem('pirates.local.captain')??'null')?.character;mountLanternSea({element:document.getElementById('game'),character}).catch(e=>{document.getElementById('game').textContent=e.message;});</script>`));
    }
    if(url.pathname.startsWith('/lantern/')&&lantern){req.url=req.url.slice('/lantern'.length);lantern.server.emit('request',req,res);return;}
    if(mainland&&await mainland.serve(req,res))return;
    if(mainland&&url.pathname.startsWith('/pirates/coastal-native/')){const original=req.url;req.url=req.url.slice('/pirates'.length);try{if(await mainland.serve(req,res))return;}finally{req.url=original;}}
    if(['/harbor','/pirates'].includes(url.pathname)&&worldRuntime){res.writeHead(302,{Location:home});res.end();return;}
    if(['/harbor','/pirates'].includes(url.pathname)){res.writeHead(302,{Location:home});res.end();return;}
    if(url.pathname.startsWith('/local/')&&!url.pathname.startsWith('/local/ui/')){
      if(req.method!=='POST'){res.writeHead(405);res.end();return;}
      let data='',bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>2048)throw Error('Command is too large.');data+=chunk;}
      const payload=JSON.parse(data||'{}'),token=req.headers['x-pirates-guest'];
      if(!payload||Array.isArray(payload)||typeof payload!=='object')throw Error('Invalid command.');
      if(['/local/command','/local/profile','/local/outfit'].includes(url.pathname)&&!authority.guest(token)){res.writeHead(401,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'Choose a local captain again.'}));return;}
      const peer=token??req.socket.remoteAddress,rate=rates.get(peer)??{at:Date.now(),count:0};if(Date.now()-rate.at>1000){rate.at=Date.now();rate.count=0;}rates.set(peer,rate);if(++rate.count>30){res.writeHead(429);res.end(JSON.stringify({error:'Too many commands.'}));return;}
      let value;if(local&&url.pathname==='/local/duel')value=authority.createGuest();
      else if(url.pathname==='/local/captain'){
        const scoped=gameProfiles?.session(req);if(scoped){const identity=gameProfiles.identity(req,scoped.kind);value=authority.createGuest(identity,{id:gameProfiles.captainId(identity)});}else{if(!local)throw Error('Enter this game through the account Games page.');let cookie=/\btw_bounty=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie??'')?.[1],identity=ledger.guest(cookie);
        if(!identity){cookie=randomBytes(32).toString('hex');identity=ledger.addGuest(cookie,'guest:'+randomUUID());res.setHeader('Set-Cookie',`tw_bounty=${cookie}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`);}
        value=authority.createGuest(identity,gameProfiles?{id:gameProfiles.captainId(identity)}:{});}
      }
      else if(url.pathname==='/local/profile'){
        const owner=authority.guest(token);if(!owner.profileId||owner.profileId!==profile(req))throw Error('Choose your own local captain again.');
        const fishingId=fishingGuestIdentity(req);
        value={arcade:arcadeProfile(ledger,gameProfiles?.entitlement(owner.profileId,'arcade')??owner.profileId),fishing:fishingProfile(fishing.store,gameProfiles?.entitlement(owner.profileId,'fishing')??fishingId??owner.profileId)};
      }
      else if(url.pathname==='/local/command'){gameProfiles?.authorizeCommand(req,authority.guest(token).profileId,payload.t,payload.d??{});value=authority.command(token,payload.t,payload.d??{});}
      else if(url.pathname==='/local/outfit')value=authority.setOutfit(token,payload.outfit);
      else{res.writeHead(404);res.end();return;}
      res.setHeader('Content-Type','application/json');res.end(JSON.stringify(value));return;
    }
    if(gameProfiles&&['/games/crew','/games/legacy'].includes(url.pathname)){const session=gameProfiles.session(req);if(url.pathname==='/games/crew'&&(!session||!gameProfiles.valid(session.identity,session.kind))){res.writeHead(302,{Location:home+'#games'});res.end();return;}res.setHeader('X-Pirates-Account-Game',session?.kind??'');await lobby(req,res,new URL('/'+url.search+(session?'&account-game='+session.kind:''),url));return;}
    if(await lobby(req,res,url))return;
    if(/^\/assets\/860\/Tibia\.(dat|spr)$/.test(url.pathname)){req.url=url.pathname.replace('/assets/860/','/assets/tibiaweb/');arcade.server.emit('request',req,res);return;}
    if(url.pathname.startsWith('/pirates/matches/')){req.url=req.url.slice('/pirates'.length);assets.server.emit('request',req,res);return;}
    if(url.pathname.startsWith('/pirates/modules/')){
      req.url=req.url.slice('/pirates'.length);assets.server.emit('request',req,res);return;
    }
    const routes=[['/arcade',arcade],['/naval',naval],['/fishing',fishing]];
    for(const [prefix,child]of routes)if(url.pathname.startsWith(prefix+'/')){req.url=req.url.slice(prefix.length);child.server.emit('request',req,res);return;}
    const scripts={
      '/solo':`import {mountBountyCampaign} from '/pirates/modules/naval/src/arcade-client.mjs';mountBountyCampaign({element:document.getElementById('game'),transport:{base:'/arcade'},character,onExit:()=>location.assign(new URLSearchParams(location.search).has('lantern')?'/lantern?return=1':'${home}')});`,
      '/training':`import {mountShipWars,HttpShipWarsTransport} from '/pirates/modules/naval/src/avatar-client.mjs';mountShipWars({element:document.getElementById('game'),transport:new HttpShipWarsTransport('/naval',{credentials:'same-origin'}),character,onExit:()=>location.assign('${home}')}).catch(e=>{const root=document.getElementById('game');root.textContent=e.message;const back=document.createElement('button');back.textContent='Return to Pirates';back.onclick=()=>location.assign('${home}');root.append(back);});`,
      '/deepwater':`import {mountFishing,HttpFishingTransport} from '/pirates/modules/fishing/src/client.mjs';await mountFishing({element:document.getElementById('game'),transport:new HttpFishingTransport('${local?'/fishing':'/world-fishing'}',{credentials:'same-origin'}),character,onExit:()=>location.assign(new URLSearchParams(location.search).has('lantern')?'/lantern?return=1':'${home}')}).catch(e=>{document.getElementById('game').textContent=e.message;});document.body.dataset.ready='true';`,
    };
    if(scripts[url.pathname]&&!local&&!gameProfiles.session(req))throw Error('Enter this game through the account Games page.');
    if(scripts[url.pathname]&&!profile(req)){const token=randomBytes(32).toString('hex');ledger.addGuest(token,'guest:'+randomUUID());res.setHeader('Set-Cookie',`tw_bounty=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`);}
    if(scripts[url.pathname])return html(res,page('Local voyage',`<div id="game"></div><script type="module">const character=JSON.parse(sessionStorage.getItem('pirates.local.captain')??'null')?.character;${scripts[url.pathname]}</script>`,camp));
    res.writeHead(404);res.end('Not found');
  }catch(error){if(!res.headersSent)res.writeHead(400,{'Content-Type':'application/json'});res.end(JSON.stringify({error:error.message}));}});
  applyHttpPolicy(server);
  return {server,authority,gateway:assets,lantern,world:worldRuntime,async listen(port=8787,host='127.0.0.1'){await new Promise((ok,fail)=>{server.once('error',fail);server.listen(port,host,ok);});return server.address();},async close(){clearInterval(timer);server.closeAllConnections();if(server.listening)await new Promise(ok=>server.close(ok));for(const child of children)await child.close();marine.close();ledger.close();authority.close();}};
}
