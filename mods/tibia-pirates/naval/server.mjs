import {MarineStore} from './src/marine-store.mjs';
import {loadMainland} from './mainland.mjs';
import {validateHeroLoadout} from './src/hero-loadout.mjs';
import {applyHttpPolicy} from '../http-policy.mjs';
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { localPiratePath, readPirateAsset } from './src/hero-assets.mjs';
import {serveOutfitAsset} from './src/outfit-assets.mjs';
import { resolve, dirname, extname, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID,randomInt } from 'node:crypto';
import { validateLayout, catalog } from './src/fitting-rules.mjs';
import { ShipWarsMatch, MODE } from './src/simulation.mjs';
import { normalizeCharacter } from './src/tibiaweb-character.mjs';
import { SimulationClock } from './src/simulation-clock.mjs';
import { createOceanScenario, OCEAN_SCENARIO_DEFAULTS } from './src/ocean-scenarios.mjs';
import {SNAPSHOT_PROTOCOL,prepareSnapshot} from './src/snapshot-codec.mjs';
import {SnapshotWriter} from './src/snapshot-writer.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const MIME={'.woff2':'font/woff2','.wav':'audio/wav', '.glb': 'model/gltf-binary', '.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp', '.aseprite': 'application/octet-stream', '.svg': 'image/svg+xml' };
const json = (res, status, body) => { res.writeHead(status, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
async function body(req) {
  let bytes = 0, chunks = [];
  for await (const chunk of req) { bytes += chunk.length; if (bytes > 8192) throw Object.assign(new Error('Request too large'), { status: 413 }); chunks.push(chunk); }
  try { const value = JSON.parse(Buffer.concat(chunks).toString() || '{}'); if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error(); return value; }
  catch { throw Object.assign(new Error('Invalid JSON'), { status: 400 }); }
}

/** Independent service: no TFS, account DB or Docker required. A host can supply its own authenticated identity. */
export function createShipWarsServer({ matchOptions = {}, matchFactory = null, entryPage = '/web/index.html', authenticate = null, resolveHeroUnlocks = async()=>[],resolveProfileIdentity=()=>null,validateProfileIdentity=()=>true,marineStore=null,resolveCardUnlocks=null, allowRestart = true, resumeCampaign = false, oceanSandbox = false, snapshotRate=MODE.tickRate, tibiaAssets = resolve(ROOT, '../../../assets/client/860'), pirateAssets,mainland=null } = {}) {
  if(!Number.isFinite(snapshotRate)||snapshotRate<=0||snapshotRate>MODE.tickRate)throw new RangeError('Snapshot rate must be positive and at most the physics rate.');
  if (oceanSandbox && authenticate) throw Error('Ocean scenarios require a guest local sandbox.');
  if(mainland)matchOptions={...matchOptions,coastalMap:mainland.profile};
  let oceanScenario = { ...OCEAN_SCENARIO_DEFAULTS };
  const makeMatch = () => matchFactory ? matchFactory(matchOptions) : oceanSandbox ? createOceanScenario(oceanScenario).match : new ShipWarsMatch({seed:randomInt(1,2147483647),...matchOptions});
  let match = makeMatch(), cleanupAt = Date.now();
  const clock = new SimulationClock(MODE.tickRate, performance.now());
  const marine=marineStore??new MarineStore();
  const sessions = new Map();
  function broadcast() {
    let prepared;
    for (const session of sessions.values()) if (session.stream && !session.stream.destroyed) {
      prepared??=prepareSnapshot(match.snapshot({immutableMetadata:true}));
      session.writer.send(prepared);
    }
  }
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'");
    try {
      const url = new URL(req.url, `http://${req.headers.host}`);
      if (oceanSandbox && (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
        || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))) return json(res, 403, { error: 'Ocean scenarios are available on localhost only.' });
      if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) return json(res, 403, { error: 'Same-origin access required' });
      if(mainland&&await mainland.serve(req,res))return;
      if (url.pathname === '/api/status') return json(res, 200, { mode: MODE, humans: sessions.size, phase: match.phase, map: match.map, accountRequired: Boolean(authenticate), oceanSandbox,heroUnlocks:await resolveHeroUnlocks(req),cardUnlocks:resolveCardUnlocks?await resolveCardUnlocks(req):marine.unlocks(resolveProfileIdentity(req)??'') });
      if (url.pathname === '/api/session' && req.method === 'POST') {
        if(match.campaignCommand&&!resumeCampaign&&sessions.size)return json(res,409,{error:'This expedition already has a hunter.'});
        const options = await body(req), identity = authenticate ? await authenticate(req, options, res) : null;
        if (authenticate && !identity) return json(res, 401, { error: 'Please sign in to the host game' });
        if ((!match.campaignCommand||!resumeCampaign) && sessions.size === 0) { match = makeMatch(); clock.reset(performance.now()); }
        if(match.campaignCommand&&resumeCampaign&&identity){
          if(match.identity&&match.identity!==String(identity.playerId))return json(res,409,{error:'This expedition already has a hunter.'});
          for(const [key,old]of sessions)if(old.actorId===String(identity.playerId)){old.stream?.end();sessions.delete(key);}
        }else if(match.campaignCommand&&sessions.size)return json(res,409,{error:'This expedition already has a hunter.'});
        const character = identity ? normalizeCharacter(identity.character, true) : normalizeCharacter(options.character);
        const token = randomUUID(), actorId = match.campaignCommand&&resumeCampaign ? String(identity?.playerId??token) : token;
        const collectionId=String(identity?.playerId??resolveProfileIdentity(req)??actorId),cardUnlocks=resolveCardUnlocks?await resolveCardUnlocks(req,identity):marine.unlocks(collectionId);
        const heroLoadout=validateHeroLoadout(options.heroLoadout??marine.loadout(collectionId),cardUnlocks);
        const actor = match.join(actorId, { ...options,cardUnlocks,heroLoadout, heroUnlocks:await resolveHeroUnlocks(req,identity),character, profileId: identity?.playerId == null ? null : String(identity.playerId), ...(identity ? { name: identity.name } : {}) });
        if (!actor) return json(res, 409, { error: match.campaignCommand ? 'This expedition already has a hunter.' : 'This crew is full. Choose the other team.' });
        match.heroLocked=!match.campaignCommand;
        sessions.set(token, { token, actorId,collectionId, stream: null, seen: Date.now(), sequence: -1, count: 0, window: Date.now() });
        return json(res, 201, { token, seatId: actor.id, team: actor.team, role: actor.role, state: match.snapshot(), ...(oceanSandbox ? { oceanScenario } : {}) });
      }
      if (url.pathname.startsWith('/api/')) {
        // L1: the session is only accepted from the Authorization header; a token in the URL would land in access logs.
        const token = url.searchParams.has('session') ? null : req.headers.authorization?.replace(/^Bearer /, '');
        const session = sessions.get(token);
        if (!session||!validateProfileIdentity(session.collectionId)) return json(res, 401, { error: 'Session expired. Rejoin the match.' });
        session.seen = Date.now();
        if (Date.now() - session.window > 1000) { session.window = Date.now(); session.count = 0; }
        if (++session.count > 65) return json(res, 429, { error: 'Too many commands' });
        if (url.pathname === '/api/events' && req.method === 'GET') {
          session.stream?.end();
          session.writer=new SnapshotWriter(res,{delta:req.headers['x-naval-snapshots']===SNAPSHOT_PROTOCOL,maxBuffer:256*1024});
          res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
          session.writer.send(match.snapshot()); session.stream = res;
          req.on('close', () => { if (session.stream === res) session.stream = null; session.seen = Date.now(); });
          return;
        }
        if (req.method !== 'POST') return json(res, 405, { error: 'POST required' });
        const payload = await body(req);
        if (url.pathname === '/api/campaign' && match.campaignCommand) {
          const result=match.campaignCommand(session.actorId,payload);
          if(!result.ok)return json(res,409,{error:result.error});
          broadcast();return json(res,200,{...result,state:match.snapshot()});
        }
        if (url.pathname === '/api/hero') {
          if(!match.campaignCommand)return json(res,409,{error:'Hero and loadout are frozen at boarding.'});
          if(match.campaignCommand&&!['intro','reward','defeat','complete'].includes(match.campaignPhase))return json(res,409,{error:'Return to port to change your hero loadout.'});
          const current=match.crew.find(a=>a.playerId===session.actorId);
          const heroLoadout=validateHeroLoadout(payload.heroLoadout??current.heroLoadout,current.cardUnlocks??[]);
          const result = match.selectHero(session.actorId, payload.heroId);
          if (!result.ok) return json(res, result.status, { error: result.error });
          current.heroLoadout=heroLoadout;marine.equip(session.collectionId,heroLoadout,current.cardUnlocks??[]);
          broadcast(); return json(res, 200, { ...result, state: match.snapshot() });
        }
        if (url.pathname === '/api/ocean-scenario' && oceanSandbox) {
          const replacement = createOceanScenario(payload);
          const humans = match.crew.filter(c => !c.bot).map(c => ({ id: c.playerId, team: c.team, role: c.role, name: c.name, character: c.character, heroId: c.heroId,heroUnlocks:c.heroUnlocks,cardUnlocks:c.cardUnlocks,heroLoadout:c.heroLoadout }));
          for (const human of humans) replacement.match.join(human.id, human);
          match = replacement.match; oceanScenario = replacement.scenario; clock.reset(performance.now());
          broadcast(); return json(res, 200, { ok: true, scenario: oceanScenario, state: match.snapshot() });
        }
        if (url.pathname === '/api/input') {
          if (!Number.isSafeInteger(payload.sequence) || payload.sequence <= session.sequence) return json(res, 409, { error: 'Stale command' });
          session.sequence = payload.sequence;
          match.input(session.actorId, payload.input, payload.sequence); return json(res, 200, { ok: true });
        }
        if (url.pathname === '/api/preview-loadout') {
          if(match.campaignCommand)return json(res,403,{error:'Campaign encounter equipment is fixed.'});
          if (oceanSandbox) return json(res,403,{error:'Use the ocean scenario hull selector in this sandbox.'});
          if (authenticate) return json(res,403,{error:'Testing loadouts are available only in the guest sandbox.'});
          const checked=validateLayout(payload.layout,[...catalog.items.map(i=>i.id),...catalog.classes.map(c=>c.id)]);
          if(!checked.ok)return json(res,409,{error:checked.error});
          const team=match.crew.find(c=>c.playerId===session.actorId)?.team;
          matchOptions={...matchOptions,shipLoadouts:{...matchOptions.shipLoadouts,[team]:{layout:checked.layout,revision:payload.revision??0}}};
          const humans=match.crew.filter(c=>!c.bot).map(c=>({id:c.playerId,team:c.team,role:c.role,name:c.name,character:c.character,heroId:c.heroId,heroUnlocks:c.heroUnlocks,cardUnlocks:c.cardUnlocks,heroLoadout:c.heroLoadout}));
          match=makeMatch();clock.reset(performance.now());for(const human of humans)match.join(human.id,human);
          broadcast();return json(res,200,{ok:true});
        }
        if (url.pathname === '/api/fittings' || url.pathname === '/api/anchor') {
          const result = url.pathname === '/api/fittings' ? match.refitCommand(session.actorId, payload) : match.anchorCommand(session.actorId, payload.action);
          if (!result.ok) return json(res, 409, { error: result.error });
          broadcast(); return json(res, 200, result);
        }
        if (url.pathname === '/api/seat') {
          const actor = match.switchSeat(session.actorId, payload);
          if (!actor) return json(res, 409, { error: 'That station is occupied by another player.' });
          return json(res, 200, { seatId: actor.id, team: actor.team, role: actor.role });
        }
        if (url.pathname === '/api/leave') { session.stream?.end(); sessions.delete(token); if (match.campaignCommand) {match.input(session.actorId, {});if(match.campaignCommand)match.campaignCommand(session.actorId,{action:'pause'});} else match.leave(session.actorId); return json(res, 200, { ok: true }); }
        if (url.pathname === '/api/restart' && allowRestart) {
          const humans = match.crew.filter(c => !c.bot).map(c => ({ id: c.playerId, team: c.team, role: c.role, name: c.name, character: c.character, heroId: c.heroId,heroUnlocks:c.heroUnlocks,cardUnlocks:c.cardUnlocks,heroLoadout:c.heroLoadout }));
          match = makeMatch();
          clock.reset(performance.now());
          for (const human of humans) match.join(human.id, human);
          broadcast(); return json(res, 200, { ok: true });
        }
        return json(res, 404, { error: 'Unknown command' });
      }
      if (!['GET', 'HEAD'].includes(req.method)) return json(res, 405, { error: 'Read only' });
      if(await serveOutfitAsset(req,res,url.pathname))return;
      const modulePath = decodeURIComponent(url.pathname).replace(/^\/modules\//, '/');
      if (/^\/naval\/(src|vendor|assets)\//.test(modulePath)) {
        res.writeHead(302, { Location: modulePath.slice('/naval'.length), 'Cache-Control': 'no-cache' }); return res.end();
      }
      if (/^\/(naval|fishing)\/(src|vendor|assets)\//.test(modulePath)) {
        const mods = resolve(ROOT, '..'), path = resolve(mods, '.' + modulePath);
        if (!path.startsWith(mods + sep) || modulePath.split('/').some(p => p === '..' || p === '.') || path.includes(sep + '.') || !MIME[extname(path)]) return json(res, 404, { error: 'Not found' });
        const pirate = localPiratePath(modulePath.replace(/^\/naval\//, '/'), pirateAssets);
        const file = await readFile(pirate ?? path);
        res.writeHead(200, { 'Content-Type': MIME[extname(path)], 'Cache-Control': 'private, no-cache' });
        return res.end(req.method === 'HEAD' ? undefined : file);
      }
      const pirate = localPiratePath(url.pathname, pirateAssets);
      if (pirate) {
        const file = await readPirateAsset(url.pathname,pirateAssets);
        res.writeHead(200, { 'Content-Type': 'model/gltf-binary', 'Cache-Control': 'private, no-cache' });
        return res.end(req.method === 'HEAD' ? undefined : file);
      }
      if (['/assets/tibiaweb/Tibia.dat', '/assets/tibiaweb/Tibia.spr','/assets/860/Tibia.dat','/assets/860/Tibia.spr'].includes(url.pathname)) {
        const path = resolve(tibiaAssets, url.pathname.endsWith('.dat') ? 'Tibia.dat' : 'Tibia.spr'), size = (await stat(path)).size;
        let start = 0, end = size - 1, status = 200;
        if (req.headers.range) {
          const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range);
          if (!range || Number(range[1]) >= size || (range[2] && Number(range[2]) < Number(range[1]))) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
          start = Number(range[1]); end = range[2] ? Math.min(size - 1, Number(range[2])) : size - 1; status = 206;
        }
        res.writeHead(status, { 'Content-Type': 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1, 'Cache-Control': 'private, max-age=3600', ...(status === 206 ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}) });
        if (req.method === 'HEAD') return res.end();
        return createReadStream(path, { start, end }).on('error', () => res.destroy()).pipe(res);
      }
      const path = resolve(ROOT, '.' + decodeURIComponent(url.pathname === '/' ? entryPage : url.pathname));
      if (!path.startsWith(ROOT + sep) || path.includes(`${sep}.`) || !MIME[extname(path)]) return json(res, 404, { error: 'Not found' });
      const file = await readFile(path);
      res.writeHead(200, { 'Content-Type': MIME[extname(path)], 'Cache-Control': 'no-cache' }); res.end(req.method === 'HEAD' ? undefined : file);
    } catch (error) { if (!res.headersSent) json(res, error.status ?? (error.code === 'ENOENT' ? 404 : 500), { error: error.status ? error.message : 'Request could not be completed' }); else res.end(); }
  });
  applyHttpPolicy(server);
  let timer,snapshotSteps=0;
  function tick() {
    const steps = clock.advance(performance.now(), resumeCampaign ? [...sessions.values()].some(s=>s.stream&&!s.stream.destroyed) : sessions.size > 0);
    for (let n = 0; n < steps; n++) match.step(1 / MODE.tickRate);
    snapshotSteps+=steps;
    if(snapshotSteps>=MODE.tickRate/snapshotRate){snapshotSteps%=MODE.tickRate/snapshotRate;broadcast();}
    if (Date.now() - cleanupAt >= 1000) {
      cleanupAt = Date.now();
      for (const [token, session] of sessions) if (!session.stream && Date.now() - session.seen > 20000) { sessions.delete(token); if (resumeCampaign&&match.campaignCommand){match.input(session.actorId, {});match.campaignCommand(session.actorId,{action:'pause'});}else match.leave(session.actorId); }
    }
    timer = setTimeout(tick, clock.delayAt(performance.now())); timer.unref();
  }
  timer = setTimeout(tick, clock.delay); timer.unref();
  return { server,leaveIdentity(identity){for(const [key,s]of sessions)if(s.collectionId===identity){s.stream?.end();if(match.campaignCommand){match.input(s.actorId,{});match.campaignCommand(s.actorId,{action:'pause'});}else match.leave(s.actorId);sessions.delete(key);}}, get connected(){return [...sessions.values()].some(s=>s.stream&&!s.stream.destroyed);}, get match() { return match; },
    async listen(port = 8787, host = '127.0.0.1') {
      if (oceanSandbox && !['127.0.0.1', '::1', 'localhost'].includes(host)) throw Error('Ocean sandbox must bind to localhost.');
      await new Promise((ok, fail) => { server.once('error', fail); server.listen(port, host, ok); }); return server.address();
    },
    async close() { if(!marineStore)marine.close();clearTimeout(timer); for (const s of sessions.values()) s.stream?.end(); server.closeAllConnections(); await new Promise(ok => server.close(ok)); } };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const oceanSandbox = process.argv.includes('--ocean-sandbox');
  const app = createShipWarsServer({ oceanSandbox, authenticate:null,mainland:loadMainland({enabled:process.env.TW_PIRATES_MAINLAND==='on'}) }), port = Number(process.env.SHIP_WARS_PORT || 8787);
  app.listen(port).then(() => console.log(`Ship Wars ready: http://127.0.0.1:${port}\n${oceanSandbox ? 'Local ocean scenarios enabled; opposing AI is idle.' : '5v5 authoritative match; bots fill empty stations.'} Ctrl+C stops this local service.`)).catch(e => { console.error(`Cannot start Ship Wars: ${e.message}`); process.exit(1); });
}
