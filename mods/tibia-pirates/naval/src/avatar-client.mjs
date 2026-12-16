import {pixelContext} from './pixel-canvas.mjs';
import {equippedUtility} from './hero-loadout.mjs';
import {mountVoyageLoading} from './voyage-loading.mjs';
import {mountVoyageHud,crewRosterChanged} from './voyage-hud.mjs';
import {mountGameAudio} from './audio-session.mjs';
import {mountItemSelector} from './item-selector.mjs';
import {mountHeroControls} from './hero-controls.mjs';
import {mountMouseLook} from './mouse-look.mjs';
import {mountP45Controls} from './p45-controls.mjs';
import {allWeapons} from './weapon-profile.mjs';
import {extractionSites} from './deck-damage.mjs';
import { heroById } from './heroes.mjs';
import { createHeroPicker, enterWithHero } from './hero-picker.mjs';
import {MythicMarineRenderer as MarineRenderer} from './mythic-renderer.mjs';
import {NATURE_CALL_FORMS} from './nature-call.mjs';
import { loadShipModels } from './renderer.mjs';
import { TEAM_NAMES, clamp, worldToLocal, shipObjects } from './simulation.mjs';
import { loadHeroAppearances, actorAppearance } from './hero-appearance.mjs';
import { createRefitClient } from './refit-client.mjs';
import { scrollZoom, HudSchedule, LocalWalker } from './client-motion.mjs';
import { startFrameLoop } from './frame-loop.mjs';
import {createInputScheduler} from './input-scheduler.mjs';
import { openEventStream } from './event-stream.mjs';
import { SNAPSHOT_PROTOCOL, snapshotReceiver,hydrateSnapshot } from './snapshot-codec.mjs';
import { mountCameraSettings } from './camera-settings-ui.mjs';
import { componentOperational } from './component-damage.mjs';
import { canReachObject, interactionStatus, interactionTarget } from './interaction.mjs';
import { TrainingCoach } from './training-tips.mjs';
import { oceanStateLabel } from './ocean-effects.mjs';

const WHEEL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 1v8m0 6v8M1 12h8m6 0h8M4 4l6 6m4 4 6 6M4 20l6-6m4-4 6-6"/></svg>';

export class HttpShipWarsTransport {
  constructor(base = '', { accountToken = null, requestTimeout = 3000, credentials = 'omit' } = {}) { this.base = base; this.accountToken = accountToken; this.requestTimeout = requestTimeout; this.credentials = credentials; this.sequence = 0; this.token = null; this.events = null; this.requests = new Set(); }
  async request(path, payload = {}, auth = true) {
    const bearer = auth ? this.token : this.accountToken, controller = new AbortController();
    this.requests.add(controller);
    const timer = setTimeout(() => controller.abort(Object.assign(new Error(path==='input'?'Game controls timed out. Retrying automatically.':'The game server response timed out. Please try again.'),{code:'GAME_RESPONSE_TIMEOUT',operation:path})), this.requestTimeout);
    try {
      const response = await fetch(this.base + '/api/' + path, { method: 'POST', credentials: this.credentials, redirect: 'error', signal: controller.signal, headers: { 'Content-Type': 'application/json', ...(bearer ? { Authorization: 'Bearer ' + bearer } : {}) }, body: JSON.stringify(payload) });
      const data = await response.json(); if (!response.ok) throw Error(data.error || 'Connection failed'); return data.state?{...data,state:hydrateSnapshot(data.state)}:data;
    } catch(error) {
      if(controller.signal.reason?.code==='GAME_RESPONSE_TIMEOUT')throw controller.signal.reason;
      throw error;
    } finally { clearTimeout(timer); this.requests.delete(controller); }
  }
  async connect(options = {}) { const value = await this.request('session', options, false); this.token = value.token; this.accountToken = null; return value; }
  async capabilities(){const response=await fetch(this.base+'/api/status',{credentials:this.credentials,headers:this.accountToken?{Authorization:'Bearer '+this.accountToken}:{}});if(!response.ok)return {heroUnlocks:[]};return response.json();}
  subscribe(onState, onConnection) {
    this.events?.close();
    this.events = openEventStream(this.base + '/api/events', { token: this.token, credentials:this.credentials, headers:{'X-Naval-Snapshots':SNAPSHOT_PROTOCOL}, onConnection: up => onConnection?.(up), onEvent: snapshotReceiver(onState) });
  }
  input(input) { return this.request('input', { sequence: ++this.sequence, input }); }
  seat(options) { return this.request('seat', options); }
  restart() { return this.request('restart'); }
  fittings(command) { return this.request('fittings', command); }
  anchor(action) { return this.request('anchor', { action }); }
  dispose() { this.events?.close(); this.events = null; for (const request of this.requests) request.abort(); this.requests.clear(); if (this.token) fetch(this.base + '/api/leave', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + this.token }, body: '{}', keepalive: true }).catch(() => {}); this.token = null; this.accountToken = null; }
}

/** Character-first mode: locomotion belongs to the avatar; controls belong to nearby physical objects. */
export async function mountShipWars({ element, transport = new HttpShipWarsTransport(), modelsUrl, outfitPainter, tibiaAssetsUrl, characterName, character, requireAccount = false, team = 'azure', name = 'Adventurer',presentation=null,maxFps=60,lockedHero=false,onExit=()=>{},onReturnToCrew=onExit } = {}) {
  if (!element) throw Error('mountShipWars needs a container element');
  const style = document.createElement('link'); style.rel = 'stylesheet'; style.href = new URL('../web/styles.css', import.meta.url).href; document.head.append(style);
  const root = document.createElement('main'); root.className = 'shipwars sw-character-mode'; root.setAttribute('aria-label', 'Tibia Pirates naval combat');
  root.innerHTML = `
    <canvas class="sw-ocean" aria-label="Tibia Pirates canvas. Move your pirate with W A S D. Press E near an object to interact." tabindex="0"></canvas>
    <header class="sw-top"><div class="sw-brand"><div class="sw-brand-emblem">${WHEEL}</div><div><span>TIBIAWEB</span><small>THE ALTERNATE SEAS</small></div></div>
    <div class="sw-scoreboard"><div class="sw-team sw-azure"><div><span>AZURE CORSAIRS</span><small data-hp-text="azure"></small></div><strong>The Peregrine</strong><div class="sw-hp"><i data-hp="azure"></i></div></div><div class="sw-match-center"><div class="sw-score"><div><b data-score="azure">0</b><span>:</span><b data-score="coral">0</b></div><time data-clock>08:00</time><small>FIRST TO 3 SINKS</small></div></div><div class="sw-team sw-coral"><div><span>CRIMSON TIDE</span><small data-hp-text="coral"></small></div><strong>The Red Wake</strong><div class="sw-hp"><i data-hp="coral"></i></div></div></div>
    <div class="sw-session"><span class="sw-live"><i></i><span data-connection>CONNECTING</span></span><button class="sw-details-button" aria-expanded="false">Details</button><button class="sw-help-button" aria-label="How to play naval combat">?</button></div></header>
    <section class="sw-mode-heading"><div class="sw-eyebrow">5 VS 5 · NAVAL COMBAT</div><h1>TIBIA PIRATES<span> / </span></h1><p>Walk the deck. Man the guns. Own the sea.</p></section>
    <aside class="sw-crew-panel"><div class="sw-panel-title">YOUR CREW <span data-crew-count></span></div><div class="sw-crew-list"></div><button class="sw-switch-team">↔ &nbsp; Switch fleet</button><div class="sw-crew-footnote">Every crew member has their own character.<br>Walk to objects to operate them.</div></aside>
    <aside class="sw-wind-panel"><div class="sw-panel-title">WIND & HEADING</div><div class="sw-compass"><span class="sw-north">N</span><span class="sw-east">E</span><span class="sw-south">S</span><span class="sw-west">W</span><div class="sw-compass-needle" data-compass></div><b data-heading></b></div><div class="sw-wind-speed"><span data-wind></span><small>kn<br>wind</small></div><p><strong data-sea-condition>Wavy</strong><br>Waves lift the hull. Currents affect your course.</p></aside>
    <div class="sw-battle-note"><span class="sw-event-line" data-event>YOU ARE ON DECK</span><small>Click an object to walk there and use it. E uses a nearby object.</small></div>
    <aside class="sw-vessel"><div class="sw-panel-title">YOUR VESSEL</div><div class="sw-speed"><strong data-speed>0.0</strong><span>KNOTS</span></div><div class="sw-throttle-label"><span>THROTTLE</span><b data-throttle-label></b></div><div class="sw-throttle"><i data-throttle></i></div><div class="sw-vessel-detail"><span>SAILS <b data-sails></b></span><span>SUPPLIES <b data-supplies></b></span></div></aside>
    <section class="sw-stations"><div class="sw-station-heading"><span>YOUR PIRATE HERO</span><small>Free movement. Hands-on combat.</small></div><div class="sw-player-card"><canvas class="sw-player-portrait" width="76" height="76" aria-label="Your pirate hero"></canvas><div class="sw-player-identity"><strong data-player-name>You</strong><span data-hero-name>Pirate Corsair</span><div class="sw-player-health"><span data-player-health>100 / 100 HP</span><div data-player-health-bar role="progressbar" aria-label="Your health" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100"><i></i></div></div><button class="sw-hero-button">CHOOSE HERO <kbd>O</kbd></button></div><div class="sw-object-hint"><small data-activity>ON FOOT</small><strong data-object-label>Explore your ship</strong><span data-object-detail>Walk to a wheel, cannon, sail or damaged part.</span></div></div><div class="sw-station-caption" data-station-caption>WASD moves · Shift runs · Click an object to walk and use · Esc stops the route.</div></section>
    <aside class="sw-chart"><button class="sw-chart-heading"><span>THE SUNDERED SEA</span><kbd>M</kbd></button><canvas class="sw-minimap" width="196" height="98" aria-label="Entire open-water arena"></canvas><div class="sw-coordinates"><span data-coordinates></span><button class="sw-follow">FOLLOW PLAYER</button></div></aside>
    <footer class="sw-controls"><div data-controls></div><button class="sw-fold-sail" hidden><span data-fold-action>FOLD THIS SAIL</span> <kbd>F</kbd></button><button class="sw-fire" disabled><span data-primary-action>APPROACH AN OBJECT</span> <kbd data-primary-key>E</kbd></button><div class="sw-reload"><i></i><span data-reload>ON FOOT</span></div></footer>
    <div class="sw-training-ribbon" hidden>TRAINING · NO REWARDS, RATING OR HISTORY</div>
    <aside class="sw-coach" hidden role="status" aria-live="polite"><span class="sw-eyebrow">TRAINING TIP</span><b></b><p></p><button class="sw-coach-mute">Hide tips</button></aside>
    <div class="sw-toast" role="status" aria-live="polite"></div>
    <dialog class="sw-help"><button class="sw-close" aria-label="Close help">×</button><div class="sw-eyebrow">YOUR CHARACTER. YOUR SHIP.</div><h2>All hands on deck.</h2><p>Take control of your pirate. You move freely on the canvas and use physical objects on the moving ship.</p><dl><dt>Move & run</dt><dd>WASD walks your character. Shift runs. Click the deck to walk there; Escape stops the route. Your foot circle shows the physical position. Solid deck bases stop your feet and let you slide along their edges.</dd><dt>Use objects</dt><dd>Click a deck object to walk there and use it on arrival, or get close and press E. The highlighted object is your E target; red means it is in use. E reloads an empty weapon; otherwise it leaves the current object. WASD or Escape leaves a weapon. WASD or Escape cancels an approach. You never teleport between stations.</dd><dt>Cannons</dt><dd>Walk to a particular cannon and use it first. Point at a target, then click or press Space to shoot that cannon. When EMPTY, E, click starts reloading. Using an empty gun begins loading immediately. Base cannon reload is 4.5 seconds, modified by your hero; walking away or Escape stops it. The helm cannot fire cannons.</dd><dt>Harpoons</dt><dd>Foredeck launchers fire tethered harpoons. Approach one and press E. Click launches; hold click or the action button to reel in a connected ship. X cuts the rope. E, click reloads an empty launcher once its line is released.</dd><dt>Anchors</dt><dd>Walk to a rope or chain windlass and press E. Click drops the anchor or starts a 15-second retrieval. It falls to the seabed and holds through real cable tension. Rope is elastic and breaks at 700 force; chain holds up to 1,800. X cuts the cable. F replaces a broken anchor using 10 rope or 20 chain supplies. Leave the windlass with E.</dd><dt>Oars</dt><dd>Stand near an inboard handle and hold E to row immediately. Release E to stop. One oar turns and propels the ship; both oars synchronize for straight propulsion. Each oar averages the full motor thrust. The rail pivot stays fixed as both ends circle. WASD walks away.</dd><dt>Ship fittings</dt><dd>B opens the fitting screen and brakes your ship. Place a steering wheel on the quarterdeck: the paired rudder screen opens automatically. Complete the stern rudder to activate the pair. Choose rope or chain anchors for a clear outer deck edge. Click the canvas or enter coordinates; T rotates. Cancel discards an unfinished pair.</dd><dt>Wheel</dt><dd>While holding the wheel, ↑/↓ change throttle and ←/→ steer. WASD releases the wheel and walks.</dd><dt>Rigging & repairs</dt><dd>Each mast controls only its own sail: ↑/↓ change its opening, ←/→ trim, Click auto-trims without opening a folded sail, and F or Fold/Open folds or restores it. The other sail keeps its settings. Equip a repair hammer before departure and press 3 to select it. Aim at damaged parts within 2.5 m; a green translucent intact model marks the repair volume. Left-click once per swing to repair using supplies. 1 uses the hero skill, 2 the equipped card and 3 the chosen utility. Space jumps immediately.</dd><dt>Wind & sea</dt><dd>The two globes beside the clock show wind and sea-current speed in knots. Arrows point toward the direction the water or air flows; north is up.</dd><dt>Hero, card and utility</dt><dd>Click attacks. 1 uses your permanent hero skill, 2 your equipped card and 3 your utility. Press Space for an instant 1.2 m jump; WASD steers in the air. Nature Call requires a matching marine card earned in Fishing.</dd><dt>Heroes & view</dt><dd>Entering from the TibiaWeb lobby uses your logged-in account and selected character, with a separate pirate hero for naval play. Choose your hero, card and utility before departure; choices freeze for the watch. Scroll adjusts natural zoom-out from 0.6× (closer) to 1.2× (wider), starting at 1×. The wheel multiplies it by 1.5×; a crow’s nest multiplies it by 2.5×. C switches between third person and P45. Escape opens graphics settings in the pause menu. Mouse movement looks around in third person; aiming stays centered. Click the sea to capture the mouse. Escape releases it for menus. P45: screen edges scroll the view; right-drag pans within the same limit. Home re-centres. Weapons hold the view while aiming. Disable edge scrolling in graphics settings. WASD follows the camera in perspective. Scroll changes the third-person distance. M opens the sea chart and returns to your chosen view when closed. Follow Player re-centres the camera.</dd><dt>Health & overboard</dt><dd>Hero health ranges from 85 to 140 HP. Cannon explosions hurt nearby crew and throw them away from the blast, including overboard. Walking or being thrown off the deck into the water kills you. Ordinary deaths respawn after six seconds. The fatal hit pulls that part of the ship underwater. The whole vessel pitches and rolls, raises the opposite side and descends to the seabed while its crew floats on the surface until redeployment. After a final defeat, the crew remains afloat until the next watch.</dd><dt>5v5</dt><dd>Five characters per team. Bots fill empty crew places and physically operate ship objects. Open another tab to join; switch fleet for the other ship. Sink three ships or lead at the end of eight minutes.</dd></dl><button class="sw-help-done">BACK TO THE DECK</button></dialog>
    <section class="sw-result" hidden><div class="sw-eyebrow">THE WATCH IS OVER</div><h2 data-winner></h2><p data-result-description></p><button class="sw-new-match">Sail again</button><button class="sw-return-crew">Return to crew</button><button class="sw-return-pirates">Return to Pirates</button></section>`;
  const nodes = new Map();
  const q = s => { let node = nodes.get(s); if (!node?.isConnected) { node = root.querySelector(s); nodes.set(s, node); } return node; };
  const html = (selector, value) => { const node = q(selector); if (node.innerHTML !== value) node.innerHTML = value; };
  const setText = (selector, value) => { const node = q(selector), text = String(value); if (node.textContent !== text) node.textContent = text; };
  const toast = message => { if (!root.isConnected) return; setText('.sw-toast', message); q('.sw-toast').classList.add('is-visible'); clearTimeout(toast.timer); toast.timer = setTimeout(() => q('.sw-toast')?.classList.remove('is-visible'), 3000); };
  const loading=mountVoyageLoading(element,onExit);
  let renderer, session, appearance,controlsReady=false;
  const audio=mountGameAudio({root,base:new URL('../assets/audio/',import.meta.url),actorId:()=>session?.seatId,renderer:()=>renderer,release:()=>{if(!controlsReady)return;keys.clear();firing=actionHeld=reloadRequested=sailToggle=false;interaction=walkTarget=null;pulseUntil=cutUntil=0;fireRequested=cutRequested=false;cancelApproach();stopRequested=true;renderer.walker.cancelRoute();if(document.pointerLockElement)document.exitPointerLock();predictInput();sendInput();}});
  try {
    loading.stage('Loading ship models',0);
    const models = await loadShipModels(modelsUrl);
    loading.stage('Preparing crew',1);
    appearance = outfitPainter ?? await loadHeroAppearances({enemies:true,tibiaAssetsUrl});
    await appearance.warmupPrograms?.();
    loading.stage('Loading the map',2);
    const capabilities=lockedHero?null:await transport.capabilities?.();
    session = lockedHero ? await transport.connect({team,name,characterName,character}) : await enterWithHero({ parent: element, painter: appearance,character,unlocks:()=>capabilities?.heroUnlocks??[], cardUnlocks:()=>capabilities?.cardUnlocks??[], enter: (heroId,heroLoadout) => transport.connect({heroLoadout, team, name, characterName, character, heroId }) });
    const player = session.state.crew.find(c => c.id === session.seatId);
    if (requireAccount && !player.character?.accountBound) throw Error('The Ship Wars host must verify the TibiaWeb account before entering this mode.');
    await appearance.prepare(actorAppearance(player));
    element.append(root);
    loading.stage('Preparing the sea',3);
    const neededSpecies=new Set(['sea-great-white-shark',...session.state.creatures.map(c=>c.speciesId),...NATURE_CALL_FORMS.flatMap(form=>form.species)]);
    const marineModels=await fetch(new URL('../../fishing/assets/creatures.json',import.meta.url)).then(r=>{if(!r.ok)throw Error('Unable to load ocean wildlife');return r.json();}).then(models=>Object.fromEntries(Object.entries(models).filter(([id])=>neededSpecies.has(id))));
    renderer = new MarineRenderer(q('.sw-ocean'), models, marineModels, { minimap: q('.sw-minimap'), outfitPainter: appearance,maxFps });
    if(presentation)renderer.configurePresentation(presentation);
    await renderer.loadEquipment();await renderer.water.prewarm({width:renderer.width,height:renderer.height});
    loading.stage('Preparing graphics',4);
    await renderer.enableCameras(toast);
    await renderer.prepareMap(session.state);
    renderer.update(session.state,session.seatId);renderer.drawFrame(performance.now(),0);
    loading.stage('Preparing sound',5);
    await audio.engine.preload(['ambient.ocean','ambient.wind','ambient.rain','weapon.cannon','impact.explosion','hull.break','repair.hammer']);
  } catch (error) { audio.dispose();if (renderer) renderer.dispose(); else appearance?.dispose?.(); transport.dispose(); style.remove(); root.remove(); throw error; }finally{loading.dispose();}
  let state = session.state, pointer = null, pointerScreen = null, firing = false, actionHeld = false, fireRequested = false, cutRequested = false, pulseUntil = 0, cutUntil = 0, reloadRequested = false, natureCallRequested = false, interaction = null, walkTarget = null, sailToggle = false, stopRequested = false, inputScheduler, pendingUse = null, disposed = false, lastFrame = performance.now();
  const keys = new Set(), listeners = [];
  const playable = () => state.phase === 'live' && (!state.campaign || ['approach','combat'].includes(state.campaign.phase));
  const voyageHud=mountVoyageHud(root,{release:releaseControls});
  voyageHud.setPersistentActions([{label:'Sound settings',action:()=>audio.settings.show()}]);
  const hud = new HudSchedule(); let portraitKey = null;
  const walkingInput = () => {
    const right = Number(keys.has('d')) - Number(keys.has('a')), forward = Number(keys.has('w')) - Number(keys.has('s'));
    return { ...(renderer.cameraInput(forward, right, objectFor(actor().stationId)?.kind) ?? { moveX: right, moveY: forward }), run: keys.has('shift') };
  };
  const predictInput = (now = performance.now()) => {renderer.localAim=pointer;renderer.setLocalInput(refit.active || actor().dead || actor().knockdown || !playable() ? {} : walkingInput(), now);};
  const walkTo = target => { walkTarget = target; renderer.localAim=pointer;renderer.setLocalInput({ ...walkingInput(), walkTarget: target }); };
  const on = (target, event, fn, options) => { target.addEventListener(event, fn, options); listeners.push(() => target.removeEventListener(event, fn, options)); };
  const actor = () => state.crew.find(c => c.id === session.seatId), ownShip = () => state.ships.find(s => s.team === session.team);
  const selectedInteraction=()=>renderer.landInteraction(actor())??interactionTarget(actor(),ownShip(),state,shipObjects(ownShip()));
  const landingSite=()=>{const t=selectedInteraction();return t?.kind==='extraction'?t:null;};
  const heldSite=()=>{const t=selectedInteraction();return ['extraction','oar'].includes(t?.kind)?t:null;};
  const objectFor = id => [...shipObjects(ownShip()),...extractionSites(state,ownShip())].find(o => o.id === id);
  // L92 training: the server marks the match; the coach shows each mechanic's tip once, in this mode's own HUD style.
  let coach = null, coachTimer = 0;
  const coachStep = (ship, player) => {
    if (!coach) { coach = new TrainingCoach('ship-wars'); root.classList.add('sw-training'); q('.sw-training-ribbon').hidden = false; q('.sw-coach-mute').onclick = () => { coach.mute(); q('.sw-coach').hidden = true; }; }
    const weapon = allWeapons(ship).find(c => c.id === player.stationId);
    const tip = coach.observe({ phase: state.phase, stationKind: objectFor(player.stationId)?.kind, nearbyKind: objectFor(player.nearbyId)?.kind, hammerEquipped:player.itemSlot===3, weaponLoaded: weapon ? weapon.loaded !== false : undefined, elapsed: state.time });
    if (!tip) return;
    setText('.sw-coach b', tip.title); setText('.sw-coach p', tip.text); q('.sw-coach').hidden = false;
    clearTimeout(coachTimer); coachTimer = setTimeout(() => { if (root.isConnected) q('.sw-coach').hidden = true; }, 9000);
  };
  const anchorState = () => state.anchors?.find(a => a.shipId === ownShip().id && a.partId === actor().stationId);
  const sendAnchor = action => transport.anchor ? transport.anchor(action).catch(error => toast(error.message)) : transport.input({ anchorAction: action }).catch(error => toast(error.message));
  const refit = createRefitClient({ root, renderer, transport, getActor: actor, getShip: ownShip, toast });
  const cancelApproach = () => { pendingUse = null; renderer.targetObjectId = null; };
  let heroControls;
  const items=mountItemSelector({root,actor,getTraversalState:()=>renderer?.landStatus(),getState:()=>state,getShip:ownShip,onUltimate:requestNatureCall,enabled:()=>playable()&&!actor().dead&&!actor().knockdown&&!refit.active,onSelect:slot=>{heroControls?.activate(slot);cancelApproach();walkTarget=null;stopRequested=true;renderer.walker.cancelRoute();interaction={leave:true};renderer.canvas.focus({preventScroll:true});sendInput();}});
  renderer.selectedItemSlot=()=>items.slot;
  const mouseLook=mountMouseLook({root,renderer,canvas:renderer.canvas,releaseControls,enabled:()=>playable()&&!refit.active});
  renderer.releaseControls=releaseControls;
  heroControls=mountHeroControls({root,canvas:renderer.canvas,renderer,actor,aim:()=>pointer,send:sendInput,enabled:()=>playable()&&!actor().dead&&!actor().knockdown&&!actor().restrained&&!refit.active});
  const useObject = targetId => {
    const a = actor(); if (a.dead || state.phase !== 'live') return;
    if(a.terrainSupport){const target=renderer.landInteraction(a);if(target){interaction={targetId:target.id};sendInput(true);}return;}
    const target=targetId?interactionTarget(a,ownShip(),state,shipObjects(ownShip()),targetId):selectedInteraction();
    if (!target || (!a.stationId && !canReachObject(a, target))) { toast('Get closer to an object to interact.'); return; }
    const status = target;
    if (!a.stationId && status.busy) { toast(`${target.label} is being used by ${status.occupant?.name??'another crew member'}.`); return; }
    cancelApproach(); interaction = { targetId: target.id }; sendInput(true);
  };
  const approachObject = id => {
    const object = objectFor(id), a = actor(); if (!object || a.dead || state.phase !== 'live') return;
    const status = interactionStatus(a, object, state.crew, ownShip(), state);
    if (status.busy) { toast(`${object.label} is being used by ${status.occupant.name}.`); return; }
    if (status.using || (!a.stationId && status.near)) { useObject(id); return; }
    pendingUse = { id, walking: false, at: performance.now() }; renderer.targetObjectId = id;
    if (a.stationId) interaction = { leave: true };
    else { walkTo({ ...object.stand }); pendingUse.walking = true; }
    sendInput(true);
  };
  const heroPicker = createHeroPicker({ parent: root, actor, painter: renderer.outfitPainter, choose: async (heroId,heroLoadout) => { const result = await transport.request('hero', { heroId,heroLoadout }); receiveState(result.state); updateHud(); } });
  const chooseHero = () => { if(state.heroLocked)return; keys.clear(); cancelApproach(); walkTarget = null; stopRequested = true; renderer.walker.cancelRoute(); predictInput(); sendInput(true); heroPicker.open().catch(error => toast(error.message)); };
  function receiveState(next) {
    audio?.receive(next);
    if (disposed) return;
    const wasDead = actor()?.dead, wasRefitting = Boolean(ownShip()?.refit);
    state = next; q('.sw-switch-team').hidden=Boolean(state.publicMatch||state.campaign); q('.sw-new-match').hidden=Boolean(state.publicMatch||state.campaign);q('.sw-return-crew').hidden=!state.publicMatch||!!state.training||!!state.campaign;q('.sw-return-pirates').hidden=!!state.campaign; if(state.crewSize) q('.sw-mode-heading .sw-eyebrow').textContent=state.crewSize+' VS '+state.crewSize+' · NAVAL COMBAT'; renderer.update(state, session.seatId);
    const ship = ownShip(), player = actor(); if (!ship || !player) return;
    if (state.training) coachStep(ship, player);
    if((state.publicMatch||state.campaign)&&!root.dataset.publicHelp){root.dataset.publicHelp='true';for(const title of q('.sw-help dl').querySelectorAll('dt')){if(title.textContent==='5v5'){title.textContent=state.crewSize+'v'+state.crewSize;title.nextElementSibling.textContent='Real crews sail standard ships with equal equipment. Sink three ships or lead after eight minutes. At timeout, sink count comes first, then remaining hull; exact ties draw.';}if(title.textContent==='Ship fittings'){title.nextElementSibling.textContent='Your crew prepares its appearance in Tibia Pirates. The ship and equipment are fixed for this match.';}}}
    if (player.dead && !wasDead) { keys.clear(); firing = actionHeld = reloadRequested = sailToggle = false; interaction = walkTarget = null; pulseUntil = cutUntil = 0; fireRequested=cutRequested=false; cancelApproach(); }
    if (ship.refit && !wasRefitting) { cancelApproach(); walkTarget = null; stopRequested = true; renderer.walker.cancelRoute(); sendInput(true); }
    if (pendingUse) {
      const target = objectFor(pendingUse.id);
      if (!target || state.phase !== 'live' || ship.phase !== 'sailing' || performance.now() - pendingUse.at > 12000) cancelApproach();
      else if (!player.stationId) {
        if (canReachObject(player, target)) useObject(target.id);
        else if (!pendingUse.walking) { walkTo({ ...target.stand }); pendingUse.walking = true; sendInput(true); }
      }
    }
    if (!allWeapons(ship).some(c => c.id === player.stationId && !c.loaded)) reloadRequested = false;
    const weapon = allWeapons(ship).find(c => c.id === player.stationId);
    hud.invalidate(JSON.stringify([session.team, state.phase, player.dead, Boolean(player.knockdown), player.hp, player.stationId, player.nearbyId, ship.phase,
      weapon?.loaded, weapon?.reloading, Boolean(ship.refit), ship.refit?.stage, state.score.azure, state.score.coral]));
  }
  function updateHud() {
    setText('.sw-chart-heading span',state.map.name.toUpperCase());
    const ship = ownShip(), player = actor(); if (!ship || !player) return;
    voyageHud.update(state,ship);
    const object = selectedInteraction(), using = Boolean(player.stationId), kind = using ? object?.kind : null;
    const nearbyStatus = object;
    root.dataset.team = session.team; root.dataset.activity = player.dead ? 'dead' : kind ?? 'walking'; root.dataset.life = player.dead ? 'dead' : 'alive';
    for (const s of state.ships.filter(s=>['azure','coral'].includes(s.team)&&!s.hidden)) {
      q(`[data-hp="${s.team}"]`).style.width = `${s.hp / s.maxHp * 100}%`;
      setText(`[data-score="${s.team}"]`, state.score[s.team]); setText(`[data-hp-text="${s.team}"]`, `${Math.ceil(s.hp).toLocaleString()} / ${s.maxHp.toLocaleString()}`);
    }
    for(const team of ['azure','coral'])if(!state.ships.some(s=>s.team===team)){q(`[data-hp="${team}"]`).style.width='0%';setText(`[data-hp-text="${team}"]`,'Out of sight');setText(`[data-score="${team}"]`,state.score[team]);}
    const seconds = Math.max(0, Math.ceil(state.duration - state.time)); setText('[data-clock]', `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`);
    setText('[data-speed]', (Math.hypot(ship.vx, ship.vy) * 1.944).toFixed(1));
    q('[data-throttle]').style.width = `${Math.abs(ship.throttle) * 100}%`; setText('[data-throttle-label]', `${Math.round(ship.throttle * 100)}%`);
    setText('[data-sails]', ship.sails ? ship.sails.map(s => `${s.id === 'rigging-a' ? 'AFT' : 'MAIN'} ${s.deployment > 0 ? Math.round(s.deployment * 100) + '%' : 'FOLDED'}`).join(' · ') : `${Math.round(ship.sail * 100)}%`);
    setText('[data-supplies]', Math.floor(ship.supplies));
    const sail = using && kind === 'rigging' ? ship.sails?.find(s => s.id === player.stationId) : null;
    q('.sw-fold-sail').hidden = !sail;
    q('.sw-fold-sail').disabled = player.dead || state.phase !== 'live' || Boolean(ship.refit);
    setText('[data-fold-action]', sail?.deployment > 0 ? 'FOLD THIS SAIL' : 'OPEN THIS SAIL');
    setText('[data-coordinates]', `${ship.x.toFixed(1)} E · ${ship.y.toFixed(1)} N`);
    const heading = ((90 - ship.heading * 180 / Math.PI) % 360 + 360) % 360;
    setText('[data-heading]', Math.round(heading).toString().padStart(3, '0') + '°'); q('[data-compass]').style.transform = `translate(-50%,-50%) rotate(${heading}deg)`;
    setText('[data-wind]', (Math.hypot(ship.wind.x, ship.wind.y) * 1.944).toFixed(0));
    setText('[data-sea-condition]', oceanStateLabel(state.oceanEffects));
    const crew = state.crew.filter(c => c.team === session.team), humans = crew.filter(c => !c.bot).length;
    setText('[data-crew-count]', `${humans} PLAYER${humans === 1 ? '' : 'S'} · ${crew.length - humans} BOTS`);
    const crewList=q('.sw-crew-list');
    if (crewRosterChanged(crewList.children,crew)) crewList.innerHTML = crew.map(c => `<div data-crew="${c.id}">${WHEEL}<div><strong></strong><small></small></div><b></b></div>`).join('');
    for (const c of crew) {
      const self = c.id === player.id, selector = `[data-crew="${c.id}"]`;
      q(selector).classList.toggle('is-you', self);
      setText(selector + ' strong', self ? 'You' : c.name);
      setText(selector + ' small', c.dead ? c.water ? 'Overboard' : 'Fallen' : c.crewJob ? `${c.crewJob} · ${c.botTask?.kind??'Preparing'}` : c.stationId ? objectFor(c.stationId)?.label : c.moving ? 'Walking the deck' : 'On deck');
      setText(selector + ' b', c.dead ? 'DEAD' : c.bot ? 'BOT' : self ? 'YOU' : 'LIVE');
    }
    const look = actorAppearance(player);
    setText('[data-player-name]', player.name); setText('[data-hero-name]', `${heroById(player.heroId).name} · ${heroById(player.heroId).trait}`);
    q('.sw-hero-button').disabled = Boolean(player.dead || player.knockdown || state.heroLocked);
    q('.sw-hero-button').hidden=Boolean(state.heroLocked);
    q('.sw-switch-team').disabled = player.dead || state.phase !== 'live';
    setText('[data-player-health]', `${Math.ceil(player.hp)} / ${player.maxHp} HP`);
    q('[data-player-health-bar]').setAttribute('aria-valuemax', player.maxHp); q('[data-player-health-bar]').setAttribute('aria-valuenow', Math.ceil(player.hp));
    q('[data-player-health-bar] i').style.width = `${player.hp / player.maxHp * 100}%`;
    html('.sw-hero-button', 'CHOOSE HERO <kbd>O</kbd>');
    const nextPortrait = JSON.stringify(look);
    if (portraitKey !== nextPortrait) {
      const portrait = q('.sw-player-portrait'), ctx = pixelContext(portrait); ctx.clearRect(0, 0, portrait.width, portrait.height);
      // Portraits use the same reference pose and scale as hero selection.
      if (renderer.outfitPainter.preview(ctx, player, portrait.width, portrait.height) !== false) portraitKey = nextPortrait;
    }
    setText('[data-activity]', using ? 'USING OBJECT' : player.running && player.moving ? 'RUNNING' : 'ON FOOT');
    setText('[data-object-label]', object?.label ?? 'Explore your ship');
    setText('[data-object-detail]', using ? kind === 'cannon' ? 'Mouse aims · Click fires · E / Click reloads when empty · Click or E reloads.' : kind === 'harpoon' ? 'Click launches or reels · E / Click reloads when empty · X cuts.' : kind === 'helm' ? '↑/↓ throttle · ←/→ steer · 1.5× wider view · E let go' : kind === 'rigging' ? '↑/↓ sail area · ←/→ trim · Click auto' : 'Select 3 and face damaged parts to repair.' : object ? 'Press E to use this object; empty weapons start reloading immediately.' : 'Walk to the wheel, cannon, harpoon, anchor, oar, mast or damaged part.');
    if (sail) setText('[data-object-detail]', `THIS SAIL ${sail.deployment > 0 ? Math.round(sail.deployment * 100) + '%' : 'FOLDED'} · ↑/↓ area · ←/→ trim · Click auto · F fold/open`);
    if (kind === 'lookout') setText('[data-object-detail]', `Crow’s nest · 2.5× wider view · ${player.lookout?.phase ?? 'climbing'} · E descends`);
    if (kind === 'anchor') setText('[data-object-detail]', 'Click drops or raises · X cuts the cable · F replaces a broken anchor · E leaves the windlass.');
    if (kind === 'oar') setText('[data-object-detail]', 'Hold E to row · Release E to stop · The rail pivot stays fixed · WASD walks away.');
    if (kind === 'cannon') setText('[data-object-label]', `${ship.cannons.find(c => c.id === object.id)?.shotType === 'piercing' ? 'Piercing ball' : 'Explosive ball'} · ${object.label}`);
    if (kind === 'helm' && !componentOperational(ship, 'rudder', 'rudder')) setText('[data-object-detail]', 'RUDDER BROKEN · ←/→ steering unavailable · Select 3 and face the rudder to repair.');

    const controls = kind === 'helm' ? '<kbd>↑</kbd><kbd>↓</kbd> Throttle <i></i><kbd>←</kbd><kbd>→</kbd> Steer <i></i><kbd>E</kbd> Let go'
      : kind === 'lookout' ? 'Crow’s nest <i></i> 2.5× wider view <i></i><kbd>E</kbd> Descend'
      : kind === 'cannon' ? 'Mouse aim <i></i><kbd>SPACE</kbd> Fire <i></i>Click / E Reload <i></i><kbd>E</kbd> Reload / leave'
      : kind === 'harpoon' ? '<kbd>SPACE</kbd> Launch / reel <i></i>Click / E Reload <i></i><kbd>X</kbd> Cut rope <i></i><kbd>E</kbd> Reload / leave'
      : kind === 'rigging' ? '<kbd>↑</kbd><kbd>↓</kbd> This sail <i></i><kbd>←</kbd><kbd>→</kbd> Trim <i></i><kbd>E</kbd> Let go'
      : kind === 'oar' ? 'Hold <kbd>E</kbd> Row <i></i> Release <kbd>E</kbd> Stop <i></i> WASD move'
      : kind === 'anchor' ? '<kbd>SPACE</kbd> Drop / raise <i></i><kbd>X</kbd> Cut <i></i><kbd>F</kbd> Replace <i></i><kbd>E</kbd> Leave'
      : '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Move <i></i><kbd>SHIFT</kbd> Run <i></i><kbd>E</kbd> Use <i></i> Click to walk';
    html('[data-controls]', controls);
    setText('[data-station-caption]', using ? kind === 'oar' ? 'Hold E to row immediately. Release E to stop; WASD or Escape walks away.' : 'E reloads an empty weapon or lets go. WASD or Escape leaves a weapon.' : 'Click an object to walk and use it. E uses a nearby object; Esc cancels the route.');
    const cannon = allWeapons(ship).find(c => c.id === player.stationId), cooldown = cannon?.cooldown ?? 0;
    const tether = state.tethers?.find(t => t.team === ship.team && t.weaponId === player.stationId);
    if (!cannon || cannon.loaded) reloadRequested = false;
    let action = 'APPROACH AN OBJECT', key = 'E';
    if (!using && object) action = nearbyStatus.busy ? 'STATION IN USE' : (nearbyStatus.action === 'E · Reload' ? 'RELOAD ' : nearbyStatus.occupant?.bot ? 'RELIEVE ' : 'USE ') + object.label.toUpperCase();
    if (kind === 'helm') action = 'LEAVE THE WHEEL';
    if (kind === 'lookout') action = 'DESCEND FROM LOOKOUT';
    if (kind === 'cannon' || kind === 'harpoon' || kind === 'mortar') {
      action = tether ? 'HOLD TO REEL IN' : cannon.loaded ? kind === 'cannon' ? 'FIRE THIS CANNON' : 'LAUNCH HARPOON' : cannon.reloading ? `RELOADING · ${cooldown.toFixed(1)}s` : 'RELOAD THIS ' + kind.toUpperCase();
      key = !tether && !cannon.loaded ? 'E / CLICK' : 'SPACE';
    }
    if (kind === 'rigging') { action = 'AUTO TRIM SAIL'; key = 'SPACE'; }
    if (kind === 'oar') { action = 'HOLD TO ROW'; key = 'SPACE'; }
    const anchor = kind === 'anchor' ? anchorState() : null;
    if (kind === 'anchor') { action = !anchor ? 'DROP ANCHOR' : anchor.phase === 'broken' ? `REPLACE ANCHOR · ${object.material === 'chain' ? 20 : 10} SUPPLIES` : anchor.phase === 'raising' ? `RAISING ANCHOR · ${Math.ceil(15 - anchor.retrieval)}s` : 'RAISE ANCHOR · 15s'; key = anchor?.phase === 'broken' ? 'F' : 'SPACE'; }
    const respawn = Math.max(0, Math.ceil(player.respawnIn ?? 0));
    if (player.dead) { action = state.phase === 'finished' ? 'THE WATCH IS OVER' : `RESPAWNING IN ${respawn}s`; key = ''; }
    q('.sw-fire').disabled = player.dead || state.phase !== 'live' || !object || ship.phase !== 'sailing' || (!using && nearbyStatus?.busy);
    setText('[data-primary-action]', action);
    setText('[data-primary-key]', key);
    q('.sw-fire').classList.toggle('is-reloading', cooldown > .05); q('.sw-reload i').style.width = `${(cannon?.reloadProgress ?? 1) * 100}%`;
    setText('[data-reload]', cannon ? tether ? 'TETHER ATTACHED · X TO CUT' : !cannon.loaded ? cannon.reloading ? 'RELOADING · STAY AT THE WEAPON' : 'EMPTY · E / CLICK / SPACE TO RELOAD' : 'LOADED · READY TO FIRE' : using ? 'HANDS ON THE OBJECT' : 'FREE CHARACTER MOVEMENT');
    if (sail) setText('[data-reload]', `${sail.deployment > 0 ? Math.round(sail.deployment * 100) + '% OPEN' : 'FOLDED · NO WIND FORCE'} · TRIM ${Math.round(sail.trim * 180 / Math.PI)}°`);
    if (kind === 'anchor') {
      q('.sw-fire').disabled ||= anchor?.phase === 'raising';
      setText('[data-reload]', `${object.material.toUpperCase()} · ${anchor?.phase?.toUpperCase() ?? 'STOWED'}${anchor ? ` · ${Math.round(anchor.tension * 100)}% TENSION · ${anchor.length.toFixed(1)}m CABLE` : ' · READY TO DROP'}`);
      q('.sw-reload i').style.width = `${anchor?.phase === 'raising' ? anchor.retrieval / 15 * 100 : anchor ? anchor.tension * 100 : 100}%`;
    }
    setText('[data-event]', ship.phase === 'sinking' ? 'SHIP LOST · PREPARE TO REDEPLOY' : using ? object.label.toUpperCase() : 'YOU ARE ON DECK');
    setText('.sw-battle-note small', player.dead ? state.phase === 'finished' ? 'Your crew remains at sea.' : 'Waiting for your next life.' : 'Click an object to walk there and use it. E uses a nearby object.');
    if (player.dead) {
      setText('[data-activity]', player.water?.consumed?'CONSUMED · DEAD':player.water?.carrierId?'TAKEN BY PREDATOR':player.water ? 'OVERBOARD · DEAD' : 'FALLEN · DEAD');
      setText('[data-object-label]', player.water?.carrierId?'Carried away':player.water ? 'Lost to the sea' : 'Killed in action');
      setText('[data-object-detail]', state.phase === 'finished' ? 'The watch is over. Start a new watch to return.' : ship.phase === 'sinking' ? `Your ship is sinking. Crew redeploys in ${respawn}s.` : `Respawning aboard your ship in ${respawn}s.`);
      setText('[data-event]', player.water ? 'OVERBOARD · YOU HAVE DIED' : 'YOU HAVE FALLEN IN BATTLE');
      setText('[data-station-caption]', 'Cannon explosions can throw you overboard. Entering the water is fatal.');
      html('[data-controls]', `${state.phase === 'finished' ? 'The watch is over' : 'Waiting to respawn'} <i></i> <kbd>M</kbd> Sea chart`);
      setText('[data-reload]', state.phase === 'finished' ? 'THE WATCH IS OVER' : 'WAITING FOR RESPAWN'); q('.sw-reload i').style.width = '0%';
    }
    q('.sw-result').hidden = state.phase !== 'finished';
    if (state.phase === 'finished') { setText('[data-winner]', state.cancelled?'Voyage cancelled.':state.winner === 'draw' ? 'An even watch.' : state.winner === session.team ? 'Victory at sea.' : 'The sea remembers.'); setText('[data-result-description]',state.cancelled?'Return to Harbor. Willing crews are restored to matchmaking.':`Azure ${state.score.azure} · Crimson ${state.score.coral}. A new watch awaits.`); }
    const site=landingSite(),extract=player.extraction;
    if(site&&!using&&!player.dead){setText('[data-object-label]','Enemy harpoon');setText('[data-primary-action]',extract?'REMOVING HARPOON':'HOLD E · REMOVE HARPOON');setText('[data-primary-key]','E');q('.sw-fire').disabled=false;setText('[data-reload]',extract?(5-extract.progress).toFixed(1)+'s':'5 seconds');q('.sw-reload i').style.width=((extract?.progress??0)/5*100)+'%';}
    if(ship.deckHoles?.length)setText('[data-event]','FLOODING · '+ship.deckHoles.length+' open deck tiles');
    else if(state.creatures?.some(c=>c.attackAt!==null&&c.targetId===ship.id))setText('[data-event]','PREDATOR APPROACHING');
    if(object&&!using&&object.kind!=='extraction')setText('[data-object-detail]',object.action+' · '+object.label);
    if (!using && nearbyStatus?.busy) { setText('[data-primary-key]', ''); setText('[data-object-detail]', `Being used by ${nearbyStatus.occupant.name}. Choose another station.`); }
    if(player.knockdown&&!player.dead){
      setText('[data-activity]','KNOCKED DOWN');setText('[data-primary-action]','RECOVERING');setText('[data-primary-key]','');
      setText('[data-object-detail]','You will stand when the force settles.');setText('[data-reload]','RECOVERING');
      q('.sw-fire').disabled=true;
    }
    if(player.terrainSupport){setText('[data-activity]',player.landLoading?'LOADING GROUND':'ASHORE');setText('[data-object-label]',object?.label??'Explore the mainland');setText('[data-object-detail]',player.landNotice??object?.action??'WASD walk · Shift run · Shift-click to walk here');setText('[data-primary-action]',object?.action??'NO NEARBY INTERACTION');q('.sw-fire').disabled=!object;setText('[data-station-caption]','WASD moves · Shift runs · Space jumps immediately · E uses doors and passages · Shift-click routes in P45');}
    refit.update();
  }
  receiveState(state); updateHud(); transport.subscribe(receiveState, online => { if (disposed) return;audio.connection(online); if(online&&renderer.landClient.error)renderer.landClient.retry();renderer.cameraConnected = online; setText('[data-connection]', online ? state.publicMatch?'PUBLIC MATCH · LIVE':'LOCAL MATCH · LIVE' : 'RECONNECTING'); q('.sw-live').classList.toggle('is-disconnected', !online); });
  // The TibiaWeb lobby gates window/document game input while its HTML UI is
  // visible. Listen on <html>, as the lobby does, so embedded mode controls work.
  const inputRoot = document.documentElement;
  on(inputRoot, 'keydown', e => {
    if (!playable()) return;
    const key = e.key.toLowerCase(), editing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement || e.target.isContentEditable;
    if (editing && refit.active && ['enter', 'escape'].includes(key)) { e.preventDefault(); if (!e.repeat) refit.key(key); return; }
    if (editing || e.ctrlKey || e.metaKey || e.altKey || root.querySelector('.naval-view-settings[open]')) return;
    if (key === 'c' && !root.querySelector('dialog[open]') && !refit.active) { e.preventDefault(); if (!e.repeat) changeCamera(null); return; }
    if (!['w', 'a', 's', 'd', ' ', 'e', 'o', 'm', 'r', 'x', 'f', 'shift', 'escape', 'b','arrowup','arrowdown','arrowleft','arrowright'].includes(key)) return;
    if ((actor().dead || actor().knockdown) && !['m', 'escape'].includes(key)) { e.preventDefault(); return; }
    if (key === 'b' && !e.repeat) { if(state.publicMatch||state.campaign)return; e.preventDefault(); keys.clear(); cancelApproach(); walkTarget = null; stopRequested = true; renderer.walker.cancelRoute(); refit.toggle(); predictInput(); sendInput(true); return; }
    if (refit.active && !['w','a','s','d'].includes(key)) { e.preventDefault(); keys.clear(); predictInput(); if (!e.repeat) refit.key(key); return; }
    if(refit.active)refit.suspend();
    if (key === 'r') { e.preventDefault(); if (!e.repeat && !root.querySelector('dialog[open]')) requestNatureCall(); return; }
    if (['w','a','s','d',' ','e','o','m','r','x','f','shift','arrowup','arrowdown','arrowleft','arrowright'].includes(key)) e.preventDefault();
    const changed = !keys.has(key); keys.add(key);
    if (changed) { if (['w', 'a', 's', 'd'].includes(key)) { cancelApproach(); walkTarget = null; stopRequested = true; renderer.walker.cancelRoute(); } predictInput(); }
    if (key === ' ' && !e.repeat) { fireRequested=true; pulseUntil = performance.now() + 150; }
    if (e.repeat) return;
    if (key === 'f' && objectFor(actor().stationId)?.kind === 'rigging') sailToggle = true;
    if (objectFor(actor().stationId)?.kind === 'anchor') {
      if (key === ' ') sendAnchor(anchorState()?.phase === 'broken' ? 'replace' : 'activate');
      if (key === 'x') sendAnchor('cut'); if (key === 'f') sendAnchor('replace');
    }
    if (key === 'x') { cutRequested=true; cutUntil = performance.now() + 160; }
    if (key === 'e'&&selectedInteraction()?.kind!=='oar') useObject(); if (key === 'o') chooseHero(); if (key === 'm') renderer.toggleChart();
    if (key === 'escape') { keys.clear(); cancelApproach(); walkTarget = null; stopRequested = true; renderer.walker.cancelRoute(); predictInput(); sendInput(true); q('.sw-help').close(); if (actor().stationId) { interaction = { leave: true }; } }
    sendInput();
  });
  on(inputRoot, 'keyup', e => { if (keys.delete(e.key.toLowerCase())) { predictInput(); sendInput(true); } }); on(window, 'blur', releaseControls);
  on(document,'visibilitychange',()=>{if(document.hidden)releaseControls();});
  on(q('.sw-ocean'),'pointercancel',releaseControls);
  function releaseControls(){keys.clear();firing=actionHeld=reloadRequested=sailToggle=natureCallRequested=false;interaction=walkTarget=null;pulseUntil=cutUntil=0;fireRequested=cutRequested=false;cancelApproach();stopRequested=true;renderer.walker.cancelRoute();heroControls?.clear();predictInput();sendInput();}
  function changeCamera(mode) {
    keys.clear(); firing = actionHeld = false; cancelApproach(); walkTarget = null; stopRequested = true; renderer.walker.cancelRoute();
    if (mode) renderer.setCameraMode(mode); else renderer.cycleCameraMode();
    mouseLook.update();mouseLook.capture();
    predictInput(); sendInput(true); q('.sw-ocean').focus({ preventScroll: true });
  }

  let dragging = null, pointerInside=false;
  on(q('.sw-ocean'), 'pointerdown', e => {
    q('.sw-ocean').focus({ preventScroll: true });
    if (e.button === 2) { dragging = { x: e.clientX, y: e.clientY }; return; }
    if (e.button !== 0) return;
    if (actor().dead || actor().knockdown || state.phase !== 'live') return;
    const rect = renderer.canvas.getBoundingClientRect(), cursor=mouseLook.point(e.clientX-rect.left,e.clientY-rect.top),x=cursor.x,y=cursor.y,a = actor(), ship = ownShip();
    if (refit.active) { refit.placeAt(x, y); return; }
    pointerScreen={x,y};pointer=renderer.aimAt(x,y)??pointer;
    const using = objectFor(a.stationId);
    if (['cannon', 'harpoon','mortar'].includes(using?.kind)) { firing = fireRequested = true; pulseUntil = performance.now() + 150; sendInput(); return; }
    if(using?.kind==='anchor'){sendAnchor(anchorState()?.phase==='broken'?'replace':'activate');return;}
    if(['rigging','oar'].includes(using?.kind)){actionHeld=fireRequested=true;sendInput();return;}
    if(a.terrainSupport&&e.shiftKey&&!renderer.perspectiveActive){const goal=renderer.pickLand(x,y);if(goal){cancelApproach();walkTo(goal);sendInput(true);}return;}
    const clicked = !a.terrainSupport&&!a.flight&&renderer.pickObject(x, y);
    if (clicked) { approachObject(clicked.id); return; }
    if(!a.stationId&&!e.shiftKey){firing=fireRequested=true;pulseUntil=performance.now()+150;sendInput();return;}
    if (!a.stationId&&!a.flight&&!mouseLook.active&&e.shiftKey) {
      const world = renderer.walkPoint?.(x, y)??renderer.unproject(x,y); if (!world) return;
      cancelApproach(); const offset = renderer.perspectiveActive||ship.layout?.construction ? 0 : .425;
      walkTo({...worldToLocal(renderer.viewShips?.find(s => s.id === ship.id) ?? ship, { x: world.x + offset, y: world.y - offset }),...(ship.layout?.construction?{z:world.z??a.local.z??.85}:{})}); sendInput(true);
    }
  });
  on(q('.sw-ocean'), 'pointermove', e => { pointerInside=true;const rect = renderer.canvas.getBoundingClientRect(); pointerScreen={x:e.clientX-rect.left,y:e.clientY-rect.top}; if(refit.active||dragging)renderer.hoveredObjectId=null; if (refit.active) refit.pointer(e.clientX - rect.left, e.clientY - rect.top); if (dragging && !mouseLook.active && renderer.cameraController.mode !== 'p45' && !renderer.overview) { renderer.cameraLook(e.clientX - dragging.x, e.clientY - dragging.y); dragging = { x: e.clientX, y: e.clientY }; } else if (dragging && !mouseLook.active) { renderer.panCamera(e.clientX-dragging.x,e.clientY-dragging.y); dragging = { x: e.clientX, y: e.clientY }; } });
  on(q('.sw-ocean'), 'pointerleave', () => { pointerInside=false;renderer.hoveredObjectId = null; });
  on(inputRoot, 'pointerup', () => { dragging = null; firing = false; actionHeld = false; sendInput(); }); on(q('.sw-ocean'), 'contextmenu', e => e.preventDefault());
  on(q('.sw-ocean'), 'wheel', e => { e.preventDefault(); if(renderer.overview)return; if (renderer.cameraController.mode !== 'p45') renderer.cameraZoom(e.deltaY); else { renderer.zoom = scrollZoom(renderer.zoom, e.deltaY); } }, { passive: false });
  function primary() {
    if (actor().dead || actor().knockdown || state.phase !== 'live') return;
    const id = actor().stationId, kind = objectFor(id)?.kind, weapon = allWeapons(ownShip()).find(c => c.id === id);
    if (!kind || kind === 'helm' || kind === 'lookout') useObject();
    else if (kind === 'anchor') sendAnchor(anchorState()?.phase === 'broken' ? 'replace' : 'activate');
    else if (weapon && !weapon.loaded && !state.tethers?.some(t => t.team === session.team && t.weaponId === id)) reloadRequested = true;
    else { fireRequested=true; pulseUntil = performance.now() + 160; }
    sendInput();
  }
  on(q('.sw-fire'), 'pointerdown', () => { const kind = objectFor(actor().stationId)?.kind; if (landingSite() || ['cannon','harpoon','mortar','rigging','oar'].includes(kind)) { actionHeld = fireRequested = true; pulseUntil = performance.now() + 160; sendInput(); } });
  on(q('.sw-fire'), 'click', primary); on(q('.sw-fire'), 'pointerleave', () => { actionHeld = false; });
  function requestNatureCall() {
    if (items.ultimateDisabled || document.querySelector('dialog[open]')) return;
    heroControls?.activate(2);
  }
  on(q('.sw-fold-sail'), 'click', () => { if (objectFor(actor().stationId)?.kind === 'rigging') sailToggle = true; });
  on(q('.sw-hero-button'), 'click', chooseHero);
  on(q('.sw-switch-team'), 'click', async () => { try { Object.assign(session, await transport.seat({ team: session.team === 'azure' ? 'coral' : 'azure' })); keys.clear(); firing = actionHeld = reloadRequested = sailToggle = false; interaction = walkTarget = null; pulseUntil = cutUntil = 0; fireRequested=cutRequested=false; cancelApproach(); stopRequested = true; renderer.walker.cancelRoute(); receiveState(state); sendInput(true); } catch (e) { toast(e.message); } });
  on(q('.sw-chart-heading'), 'click', () => { renderer.toggleChart(); }); on(q('.sw-follow'), 'click', () => renderer.followPlayer());
  on(q('.sw-details-button'),'click',()=>{const showing=root.classList.toggle('sw-details-open');q('.sw-details-button').setAttribute('aria-expanded',String(showing));});
  on(q('.sw-help-button'), 'click', () => { keys.clear(); cancelApproach(); walkTarget = null; stopRequested = true; renderer.walker.cancelRoute(); predictInput(); sendInput(true); q('.sw-help').showModal(); }); on(q('.sw-close'), 'click', () => q('.sw-help').close()); on(q('.sw-help-done'), 'click', () => q('.sw-help').close());
  on(q('.sw-return-crew'),'click',onReturnToCrew);on(q('.sw-return-pirates'),'click',onExit);
  on(q('.sw-new-match'), 'click', () => transport.restart().catch(e => toast(e.message)));
  function sendInput() { inputScheduler?.request(); }
  async function dispatchInput() {
    renderer.refreshAim?.();
    if (disposed) return;
    if(fireRequested)pulseUntil=Math.max(pulseUntil,performance.now()+150);
    if(cutRequested)cutUntil=Math.max(cutUntil,performance.now()+160);
    fireRequested=cutRequested=false;
    const pressing = firing || actionHeld || performance.now() < pulseUntil, command = interaction, target = walkTarget, toggleSail = sailToggle, cancelWalk = stopRequested;
    sailToggle = stopRequested = false;
    interaction = walkTarget = null;
    const forward = Number(keys.has('arrowup')) - Number(keys.has('arrowdown')), turn = Number(keys.has('arrowleft')) - Number(keys.has('arrowright'));
    let input = { forward, turn, ...walkingInput(), natureCall:natureCallRequested,
      itemSlot:items.inputSlot,lookYaw:mouseLook.active?renderer.cameraController.yaw:null,
      fire: pressing && !reloadRequested && !(items.slot===3&&['net','hammer'].includes(equippedUtility(actor()))), reload: reloadRequested, reel: pressing, cut: performance.now() < cutUntil, row: pressing, autoTrim: pressing, sails: forward, trim: turn, aimX: pointer?.x, aimY: pointer?.y, aimZ: pointer?.z,
      interact: Boolean(command) && !command.leave, useHeld:Boolean(keys.has('e')&&heldSite()||actionHeld&&landingSite()), leaveStation: Boolean(command?.leave), targetId: (keys.has('e')?heldSite()?.id:actionHeld?landingSite()?.id:null) ?? command?.targetId, landTarget:target?.space==='land'?{x:target.x,y:target.y,surfaceId:target.surfaceId}:undefined,walkToX:target?.space==='land'?undefined:target?.x, walkToY:target?.space==='land'?undefined:target?.y,walkToDeck:ownShip()?.layout?.construction&&target?.z!==undefined?(target.z>2.4?1:0):undefined, toggleSail, cancelWalk,...heroControls.fields() };
    natureCallRequested = false;
    if (refit.active) Object.assign(input, { forward: 0, turn: 0, moveX: 0, moveY: 0, fire: false, row: false, interact: false, toggleSail: false, natureCall:false, walkToX: undefined, walkToY: undefined });
    if (actor().dead || actor().knockdown || !playable()) input = {};
    const sent = performance.now(), request = transport.input(input);
    if (Number.isSafeInteger(transport.sequence)) renderer.inputSent(transport.sequence, sent, input);
    await request;
  }
  inputScheduler=createInputScheduler({send:dispatchInput,onError:error=>{pulseUntil=cutUntil=0;toast(error.message);}});
  const viewSettings=mountCameraSettings({root,renderer,canvas:renderer.canvas,release:releaseControls});
  voyageHud.setActions([{label:'Navigation chart',action:()=>renderer.toggleChart()},{label:'Graphics & camera',action:()=>viewSettings.show()},{label:'Pirate & loadout',visible:()=>!state.heroLocked&&!state.campaign,action:()=>q('.sw-hero-button').click()},{label:'Ship fittings',visible:()=>!state.publicMatch&&!state.campaign,action:()=>q('.sw-refit-open')?.click()},{label:'Crew & equipment',action:()=>q('.sw-details-button').click()},{label:'Sailing guide',action:()=>q('.sw-help-button').click()},{label:'Return to Pirates',action:onExit}]);
  const p45Controls=mountP45Controls({root,canvas:renderer.canvas,renderer,enabled:()=>playable()&&!actor().dead&&!refit.active,dragging:()=>Boolean(dragging)});
  renderer.refreshAim=()=>{const cursor=mouseLook.active?mouseLook.point(0,0):pointerScreen;if(cursor)pointer=renderer.pointerAim(cursor,(x,y)=>renderer.aimAt(x,y))??pointer;renderer.localAim=pointer;};
  function frame(now) {
    if (disposed) return;
    items.update();mouseLook.update();
    predictInput(now);
    if (hud.consume(now)) updateHud();
    renderer.frame(now, Math.min(.1, (now - lastFrame) / 1000));audio.frame(now); lastFrame = now;

    renderer.refreshAim();
    const cursor=mouseLook.active?mouseLook.point(0,0):pointerScreen;
    if((pointerInside||mouseLook.active)&&!refit.active&&!dragging)renderer.hoveredObjectId=cursor?renderer.pickObject(cursor.x,cursor.y)?.id:null;

  }
  controlsReady=true;
  const stopFrames = startFrameLoop(frame,{maxFps});
  const handle = { renderer, transport,audio, hud:voyageHud,openSettings:()=>viewSettings.show(), get state() { return state; }, get session() { return session; },
    resetView(snapshot,{resetCamera=true}={}) {
      renderer.damageEffects.reset();
      keys.clear(); firing = actionHeld = reloadRequested = sailToggle = false;
      interaction = walkTarget = null; pulseUntil = cutUntil = 0; fireRequested=cutRequested=false; cancelApproach(); stopRequested = true;
      renderer.snapshots.reset(); renderer.walker = new LocalWalker(); renderer.cameraReady = false; if(resetCamera)renderer.followPlayer();
      receiveState(snapshot); updateHud(); sendInput(true);
    },
    dispose() { if (disposed) return; disposed = true;audio.dispose(); inputScheduler.dispose(); clearTimeout(toast.timer); clearTimeout(coachTimer); stopFrames(); items.dispose();heroControls.dispose();mouseLook.dispose();p45Controls.dispose();voyageHud.dispose();viewSettings.dispose();listeners.forEach(fn => fn()); heroPicker.dispose(); refit.dispose(); transport.dispose(); renderer.dispose(); style.remove(); root.remove(); nodes.clear(); } };
  on(window, 'pagehide', () => handle.dispose()); return handle;
}
