import { ShipWarsMatch, localToWorld } from '../src/simulation.mjs';
import { ShipWarsRenderer } from '../src/renderer.mjs';
import { defaultLayout, shipClass } from '../src/ship-classes.mjs';
import { loadHeroAppearances } from '../src/hero-appearance.mjs';
import { scrollZoom } from '../src/client-motion.mjs';
const q = selector => document.querySelector(selector);
const models = await fetch('../assets/models.json').then(r => r.json());
const outfits = await loadHeroAppearances();
export const renderer = new ShipWarsRenderer(q('#ocean'), models, { outfitPainter: outfits });
export let match, player, paused = false;
let last = performance.now(), dragging = null, tick = 0;
const impact = () => {
  const cls = shipClass(match.ships[0]), key = q('#impact').value;
  return { x: key.startsWith('bow') ? cls.length * .46 : key.startsWith('stern') ? -cls.length * .46 : 0,
    y: key.endsWith('starboard') ? cls.beam * .52 : -cls.beam * .52 };
};
export function reset() {
  match = new ShipWarsMatch({ bots: false, shipLoadouts: { azure: { layout: defaultLayout(q('#ship').value) } } });
  const ship = match.ships[0]; ship.x = 120; ship.y = 130; ship.heading = -.3;
  match.ships[1].x = 450; match.ships[1].y = 350;
  player = match.join('sinking-preview', { team: 'azure' });
  paused = false; tick = 0; renderer.snapshots.reset();
  renderer.wrecks.release('azure');
  renderer.unit = innerWidth > 700 ? 26 : 16;
  renderer.cameraReady = false; renderer.pan.x = innerWidth > 700 ? -5.5 : 3.7; renderer.pan.y = innerWidth > 700 ? -.5 : -6;
  renderer.zoom = innerWidth > 700 ? 1.25 : 1;
  renderer.update(match.snapshot(), player.id); q('#pause').textContent = 'PAUSE'; q('#scrub').value = 0;
}
export function strike() {
  if (match.ships[0].phase === 'sinking') reset();
  const ship = match.ships[0], point = localToWorld(ship, impact()); match.score.coral = 2;
  match.effect('explosion', point.x, point.y, 'coral', 1.3); match.damage(ship, ship.hp, 'coral', point);
  paused = false; q('#pause').textContent = 'PAUSE';
}
export function seek(seconds) {
  if (match.ships[0].phase !== 'sinking') strike();
  const ship = match.ships[0]; ship.sinking = Math.max(0, Math.min(9, seconds));
  match.effects = []; paused = true; q('#pause').textContent = 'PLAY'; renderer.snapshots.reset();
  renderer.update(match.snapshot(), player.id); renderer.frame(performance.now() + 120);
}
q('#strike').onclick = strike; q('#reset').onclick = reset; q('#ship').onchange = reset;
q('#pause').onclick = () => { paused = !paused; q('#pause').textContent = paused ? 'PLAY' : 'PAUSE'; };
q('#scrub').oninput = event => seek(Number(event.target.value));
q('#ocean').addEventListener('wheel', event => { event.preventDefault(); renderer.zoom = scrollZoom(renderer.zoom, event.deltaY); }, { passive: false });
q('#ocean').onpointerdown = event => { dragging = event.clientX; q('#ocean').setPointerCapture(event.pointerId); };
q('#ocean').onpointermove = event => { if (dragging !== null) { match.ships[0].heading -= (event.clientX - dragging) * .008; dragging = event.clientX; } };
q('#ocean').onpointerup = () => { dragging = null; };
reset();
function frame(now) {
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  if (!paused) match.step(dt);
  if ((tick += dt) >= 1 / 30) { tick = 0; renderer.update(match.snapshot(), player.id, now); }
  renderer.frame(now, dt);
  const ship = match.ships[0], t = ship.sinking;
  q('#scrub').value = t; q('#time').textContent = `${t.toFixed(1)} s`;
  q('#status').textContent = ship.phase === 'sailing' ? 'Choose the impact point, then fire.' : t < 2 ? 'The breach floods. The opposite side rises.' : t < 6.8 ? 'Pitching, rolling, descending into the blue.' : 'The wreck settles on the seabed.';
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
addEventListener('pagehide', () => renderer.dispose(), { once: true });
