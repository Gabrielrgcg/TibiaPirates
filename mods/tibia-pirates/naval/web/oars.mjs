import { ShipWarsMatch, shipObjects } from '../src/simulation.mjs';
import { ShipWarsRenderer } from '../src/renderer.mjs';
import { defaultLayout } from '../src/ship-classes.mjs';
import { loadHeroAppearances } from '../src/hero-appearance.mjs';
import { scrollZoom } from '../src/client-motion.mjs';
import { ROWING } from '../src/oars.mjs';

const q = s => document.querySelector(s);
const models = await fetch('../assets/models.json').then(r => r.json());
const outfits = await loadHeroAppearances();
const renderer = new ShipWarsRenderer(q('#ocean'), models, { outfitPainter: outfits });
let match, player, paused = matchMedia('(prefers-reduced-motion: reduce)').matches, last = performance.now(), drag = null;
function reset() {
  match = new ShipWarsMatch({ bots: false, oceanEffects: { waves: [], vortex: null }, shipLoadouts: { azure: defaultLayout(q('#ship').value) } });
  player = match.join('oar-preview', { team: 'azure' });
  const ship = match.ships[0], oar = shipObjects(ship).find(o => o.kind === 'oar');
  ship.heading = -.45; ship.throttle = 0; ship.sails.forEach(s => s.deployment = 0);
  match.ships[1].x = 600; match.ships[1].y = 400;
  player.local = { ...oar.stand }; match.interact('oar-preview', oar.id);
  match.input('oar-preview', { row: true }); match.step(.01);
  ship.oars.forEach(o => { o.effort = 1; o.phase = 0; });
  renderer.snapshots.reset(); renderer.pan = { x: -3.7, y: 0 }; renderer.zoom = 1.3; renderer.cameraReady = false;
  q('#pause').textContent = paused ? 'RESUME ROWING' : 'PAUSE ROWING';
}
q('#ship').onchange = reset;
q('#pause').onclick = () => { paused = !paused; q('#pause').textContent = paused ? 'RESUME ROWING' : 'PAUSE ROWING'; };
q('#phase').oninput = () => { paused = true; q('#pause').textContent = 'RESUME ROWING'; match.ships[0].oars.forEach(o => o.phase = Number(q('#phase').value)); renderer.snapshots.reset(); };
q('#reset').onclick = reset;
q('#ocean').onpointerdown = e => { drag = e.clientX; q('#ocean').setPointerCapture(e.pointerId); };
q('#ocean').onpointermove = e => { if (drag !== null) { match.ships[0].heading -= (e.clientX - drag) * .008; drag = e.clientX; } };
q('#ocean').onpointerup = q('#ocean').onpointercancel = () => drag = null;
q('#ocean').addEventListener('wheel', e => { e.preventDefault(); renderer.zoom = scrollZoom(renderer.zoom, e.deltaY); }, { passive: false });
reset();
function frame(now) {
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  if (!paused) {
    match.time += dt;
    match.ships[0].oars.forEach(o => o.phase += dt * ROWING.frequency * Math.PI * 2);
  }
  const phase = match.ships[0].oars[0].phase;
  q('#phase').value = phase % (Math.PI * 2);
  q('#metrics').textContent = `Rail pivot: fixed · ${q('#ship').value === 'wooden-boat' ? '3.0' : '4.1'} m shaft\nStroke: ${(phase % (Math.PI * 2) * 180 / Math.PI).toFixed(0)}° · continuous 3D rotation`;
  renderer.update(match.snapshot(), player.id, now); renderer.frame(now, dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
addEventListener('pagehide', () => renderer.dispose(), { once: true });
