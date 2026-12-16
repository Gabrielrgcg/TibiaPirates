import { ShipWarsRenderer, loadShipModels } from '../src/renderer.mjs';
import { ShipWarsMatch, deckHeight } from '../src/simulation.mjs';
import { HEROES } from '../src/heroes.mjs';
import { loadHeroAppearances } from '../src/hero-appearance.mjs';
import { startFrameLoop } from '../src/frame-loop.mjs';

const output = document.querySelector('output'), canvas = document.querySelector('canvas');
try {
  const models = await loadShipModels(), appearance = await loadHeroAppearances();
  const renderer = new ShipWarsRenderer(canvas, models, { outfitPainter: appearance, cameraDeckOffset: 40 });
  await renderer.enableCameras(message => { output.textContent = message; });
  const selectCamera = mode => { if (mode) renderer.setCameraMode(mode); else renderer.cycleCameraMode(); };
  document.querySelector('[aria-label="Camera mode"]').addEventListener('click',event=>{const mode=event.target.closest('[data-camera]')?.dataset.camera;if(mode)selectCamera(mode);});
  window.addEventListener('keydown',event=>{if(['1','2','3','v'].includes(event.key.toLowerCase())&&!event.repeat){event.preventDefault();selectCamera({'1':'first','2':'third','3':'p45'}[event.key]);}});
  let drag;
  canvas.addEventListener('pointerdown',event=>{if(event.button===2){drag={x:event.clientX,y:event.clientY};canvas.setPointerCapture(event.pointerId);}});
  canvas.addEventListener('pointermove',event=>{if(drag){renderer.cameraLook(event.clientX-drag.x,event.clientY-drag.y);drag={x:event.clientX,y:event.clientY};}});
  canvas.addEventListener('pointerup',()=>{drag=null;});canvas.addEventListener('pointercancel',()=>{drag=null;});canvas.addEventListener('contextmenu',event=>event.preventDefault());
  canvas.addEventListener('wheel',event=>{event.preventDefault();renderer.cameraZoom(event.deltaY);},{passive:false});
  // This fixture already computes every actor's movement; a second local prediction would stop its selected actor.
  renderer.walker.sample = () => null;
  const world = new ShipWarsMatch({ bots: false, duration: 3600, teams: ['azure'] });
  const ship = world.ships[0]; ship.heading = 0;
  const actors = HEROES.map((hero, i) => {
    const actor = world.join(hero.id, { heroId: hero.id, team: 'azure', name: hero.name });
    actor.local = { x: -4 + i * 2, y: -.65 }; actor.stationId = null; return actor;
  });
  let motion = 'Walk', flipped = false, paused = false, time = 0, jumpId = 0, statsAt = -1, last;
  const samples = [];
  renderer.zoom = 1.2;
  document.querySelector('nav').addEventListener('click', event => {
    const button = event.target.closest('button'); if (!button) return;
    if (button.dataset.motion) { motion = button.dataset.motion; if (motion === 'Jump') jumpId++; }
    if (button.hasAttribute('data-turn')) flipped = !flipped;
    if (button.hasAttribute('data-pause')) { paused = !paused; button.textContent = paused ? 'Play' : 'Pause'; }
  });
  const stop = startFrameLoop(now => {
    if (document.hidden) return;
    const dt = paused ? 0 : Math.min(.05, (now - (last ?? now)) / 1000); last = now; time += dt; world.time = time;
    for (const [i, actor] of actors.entries()) {
      actor.reviewDirection ??= i % 2 ? 1 : -1;
      if (actor.local.y < -1.2) actor.reviewDirection = 1;
      if (actor.local.y > -.35) actor.reviewDirection = -1;
      const direction = actor.reviewDirection;
      if (!paused && (motion === 'Walk' || motion === 'Run')) {
        world.moveActor(actor, ship, 0, direction, dt, motion === 'Run');
        actor.facing = (flipped ? 1 : -1) * Math.PI / 2;
      } else if (!paused) { actor.moving = actor.running = false; }
      actor.facing = (flipped ? 1 : -1) * Math.PI / 2;
    }
    const state = world.snapshot();
    for (const actor of state.crew) { actor.z = deckHeight(actor.local, ship); if (motion === 'Jump') { actor.jumping = true; actor.jumpId = jumpId; } }
    renderer.update(state, actors[2].id); renderer.frame(now, dt);
    for(const button of document.querySelectorAll('[data-camera]'))button.setAttribute('aria-pressed',String(button.dataset.camera===renderer.cameraController.mode));
    samples.push(renderer.frameMs); if (samples.length > 180) samples.shift();
    if (time - statsAt > .25 || paused) {
      statsAt = time;
      const rows = actors.map(a => {
        const entry = appearance.entries.get(a.id), animation = entry?.instance.animator;
        return `${a.heroId.padEnd(14)} ${String(animation?.clip ?? 'Reference').padEnd(10)} ${(animation?.time ?? 0).toFixed(2)} s · 24 bones`;
      });
      const sorted = [...samples].sort((a, b) => a - b), p50 = sorted[Math.floor(sorted.length * .5)] ?? 0, p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * .95))] ?? 0;
      output.textContent = rows.join('\n') + `\nCached heroes ${appearance.library.assets.size}/5 · actor rigs ${appearance.entries.size} · GLB rasters ${appearance.renders}\nRender elapsed p50/p95 ${p50.toFixed(2)}/${p95.toFixed(2)} ms · ${samples.length} samples (includes readback; not GPU/FPS)`;
      for (const button of document.querySelectorAll('[data-motion]')) button.setAttribute('aria-pressed', String(button.dataset.motion === motion));
    }
  });
  window.addEventListener('pagehide', () => { stop(); renderer.dispose(); }, { once: true });
} catch (error) { output.textContent = 'Appearance review failed: ' + error.message; console.error(error); }
