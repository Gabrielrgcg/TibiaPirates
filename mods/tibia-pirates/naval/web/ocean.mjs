import { WaterSurface } from '../src/water-surface.mjs';
import { OCEAN_EFFECTS, oceanStateLabel, sampleOceanEffects } from '../src/ocean-effects.mjs';
import { ShipWarsMatch } from '../src/simulation.mjs';

const canvas = document.querySelector('canvas'), ctx = canvas.getContext('2d', { alpha: false });
const water = new WaterSurface(), world = new ShipWarsMatch({ bots: false, duration: 3600 });
const hull = world.ships[0], second = world.ships[1];
second.x = 100; second.y = 100;
let mode = 'both', seaState = 'wavy', paused = matchMedia('(prefers-reduced-motion: reduce)').matches, showHull = true, last = 0, accumulator = 0;
const times = [];
const q = selector => document.querySelector(selector);
function reset() {
  hull.x = mode === 'waves' ? 350 : OCEAN_EFFECTS.vortex.x + 45;
  hull.y = mode === 'waves' ? 250 : OCEAN_EFFECTS.vortex.y;
  hull.vx = hull.vy = hull.turnRate = hull.throttle = 0; hull.heading = Math.PI / 2;
  hull.sails.forEach(sail => { sail.deployment = 0; });
}
function updatePause() {
  q('[data-pause]').textContent = paused ? 'Resume ocean' : 'Pause ocean';
  q('[data-state]').textContent = paused ? 'OCEAN PAUSED' : 'OCEAN IN MOTION';
}
function configureSea() {
  world.environment.effects = { waves: mode === 'vortex' ? [] : OCEAN_EFFECTS.waves,
    ...(mode === 'vortex' ? {} : { seaState }), vortex: mode === 'waves' ? null : { ...OCEAN_EFFECTS.vortex } };
  q('[data-sea-condition]').disabled = mode === 'vortex';
}
for (const button of document.querySelectorAll('[data-mode]')) button.addEventListener('click', () => {
  mode = button.dataset.mode;
  configureSea();
  for (const item of document.querySelectorAll('[data-mode]')) item.setAttribute('aria-pressed', String(item === button));
  q('[data-title]').textContent = mode === 'waves' ? 'Ride the swell' : 'Into the whirlpool';
  q('[data-description]').textContent = mode === 'waves' ? 'Choose calm water, rolling swells or a storm. Waves raise and lower the hull; only currents change its horizontal course.' : 'Every shade and reflection curls toward the eye. The vortex pulls the hull while waves raise and lower it.';
  reset();
});
q('[data-sea-condition]').addEventListener('change', event => { seaState = event.target.value; configureSea(); });
q('[data-pause]').addEventListener('click', () => { paused = !paused; updatePause(); });
q('[data-reset]').addEventListener('click', reset);
q('[data-hull]').addEventListener('change', event => { showHull = event.target.checked; });
const observer = new ResizeObserver(() => {
  const bounds = canvas.getBoundingClientRect(), dpr = Math.min(devicePixelRatio, 1.5);
  canvas.width = Math.round(bounds.width * dpr); canvas.height = Math.round(bounds.height * dpr);
}); observer.observe(canvas);
await water.ready; configureSea(); reset(); updatePause();
let animation;
function frame(now) {
  const elapsed = last ? Math.min((now - last) / 1000, .1) : 0; last = now;
  if (!paused) accumulator += elapsed;
  while (accumulator >= 1 / 30) { world.step(1 / 30); accumulator -= 1 / 30; }
  const start = performance.now(), bounds = canvas.getBoundingClientRect(), dpr = canvas.width / bounds.width;
  const zoom = mode === 'waves' ? .29 : Math.min(bounds.width, bounds.height) / (26 * 238);
  const effects = world.environment.effectsAt();
  const view = { width: bounds.width, height: bounds.height, unit: 26, time: world.time,
    camera: { x: mode === 'waves' ? 350 : 510, y: mode === 'waves' ? 250 : 330, zoom, offsetY: -bounds.height * .03 },
    current: world.environment.sample(hull).ambientCurrent, oceanEffects: effects };
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); water.paint(ctx, view);
  const u = view.unit * zoom;
  if (showHull) {
    const height = sampleOceanEffects(hull, world.time, effects).height;
    const x = view.width / 2 + (hull.x - view.camera.x) * u - height * u * .5;
    const y = view.height / 2 - (hull.y - view.camera.y) * u - height * u * .5;
    ctx.save(); ctx.translate(x, y); ctx.rotate(-hull.heading); ctx.scale(Math.max(.75, u), Math.max(.75, u));
    ctx.fillStyle = '#d8c494'; ctx.strokeStyle = '#413d31'; ctx.lineWidth = .4;
    ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(2, -2.3); ctx.lineTo(-5, -2.3); ctx.lineTo(-5.6, 0); ctx.lineTo(-5, 2.3); ctx.lineTo(2, 2.3); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#82724e'; ctx.lineWidth = .25; ctx.beginPath(); ctx.moveTo(-3, -1.7); ctx.lineTo(-3, 1.7); ctx.moveTo(0, -1.7); ctx.lineTo(0, 1.7); ctx.stroke(); ctx.restore();
    ctx.fillStyle = '#e2e6cf'; ctx.font = '10px system-ui'; ctx.textAlign = 'center'; ctx.fillText('UNPOWERED HULL', x, y + 29);
  }
  q('[data-speed]').textContent = `${(Math.hypot(hull.vx, hull.vy) * 1.94384).toFixed(1)} kn`;
  q('[data-height]').textContent = `${sampleOceanEffects(hull, world.time, effects).height.toFixed(2)} m`;
  q('[data-condition]').textContent = oceanStateLabel(effects);
  q('[data-distance]').textContent = mode === 'waves' ? 'Open water' : `${Math.round(Math.hypot(hull.x - 510, hull.y - 330))} m`;
  q('[data-scale]').style.width = `${20 * u}px`; q('[data-scale]').textContent = '20 metres';
  times.push(performance.now() - start); if (times.length > 180) times.shift();
  if (Math.floor(now / 1000) !== Math.floor((now - elapsed * 1000) / 1000)) {
    const sorted = [...times].sort((a, b) => a - b);
    q('[data-performance]').textContent = `Draw p50 ${sorted[Math.floor(sorted.length * .5)].toFixed(1)} ms · p95 ${sorted[Math.floor(sorted.length * .95)].toFixed(1)} ms`;
  }
  animation = requestAnimationFrame(frame);
}
animation = requestAnimationFrame(frame);
addEventListener('pagehide', () => { cancelAnimationFrame(animation); observer.disconnect(); water.dispose(); });
