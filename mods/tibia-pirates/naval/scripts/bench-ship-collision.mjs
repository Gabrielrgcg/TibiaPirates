import { performance } from 'node:perf_hooks';
import { ShipWarsMatch } from '../src/simulation.mjs';
import { hullGeometry } from '../src/ship-collision.mjs';
import { defaultLayout } from '../src/ship-classes.mjs';
import { emptyBlueprint, rectangularHull } from '../src/blueprint.mjs';

// Isolated authoritative ticks, no network, renderer, Docker or shared match.
const samples = Number(process.argv[2] ?? 180);
if (!Number.isInteger(samples) || samples < 100 || samples > 10000) throw Error('Use 100–10000 samples.');
for (const name of ['caravel', 'galleon', 'custom-15x7']) {
  const layout = name.startsWith('custom') ? { ...emptyBlueprint(), structures: rectangularHull(15, 7), fittings: defaultLayout().fittings } : defaultLayout(name);
  const match = new ShipWarsMatch({ bots: false, oceanEffects: { waves: [], vortex: null }, shipLoadouts: { azure: layout, coral: layout } });
  const [a] = match.ships, vertices = hullGeometry(a).polygons.flat();
  const separation = Math.max(...vertices.map(p => p.y)) - Math.min(...vertices.map(p => p.y)) - .03;
  for (const ship of match.ships) { ship.throttle = 0; ship.sails.forEach(s => s.deployment = 0); }
  const reset = () => {
    for (const [i, ship] of match.ships.entries()) Object.assign(ship, { x: 150, y: 150 + i * separation, heading: 0, vx: 0, vy: i ? -3 : 3, turnRate: 0, hp: ship.maxHp });
  };
  for (let n = 0; n < 40; n++) { reset(); match.step(1 / 30); }
  globalThis.gc?.(); const heapBefore = process.memoryUsage().heapUsed, times = [];
  for (let n = 0; n < samples; n++) { reset(); const start = performance.now(); match.step(1 / 30); times.push(performance.now() - start); }
  globalThis.gc?.(); times.sort((a, b) => a - b);
  const memory = process.memoryUsage();
  console.log(JSON.stringify({ scenario: name, samples, tickRate: 30, physicsRate: 120, components: hullGeometry(a).polygons.length,
    p50ms: +times[Math.floor(samples * .5)].toFixed(3), p99ms: +times[Math.floor(samples * .99)].toFixed(3),
    rssMiB: +(memory.rss / 1048576).toFixed(2), retainedHeapDeltaKiB: +((memory.heapUsed - heapBefore) / 1024).toFixed(2) }));
}
