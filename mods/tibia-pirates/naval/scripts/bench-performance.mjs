import { createPerformanceScenario, PERFORMANCE_SCENARIOS, percentiles } from './performance-scenarios.mjs';

const requested = process.argv[2];
if (requested && !PERFORMANCE_SCENARIOS.some(s => s.id === requested)) throw new RangeError(`Unknown scenario: ${requested}`);
const results = [];
for (const { id } of PERFORMANCE_SCENARIOS.filter(s => !requested || s.id === requested)) {
  globalThis.gc?.();
  const { world, scenario, prepare } = createPerformanceScenario(id);
  const tick = [], snapshot = [], serialization = [], total = [];
  let peakRss = 0, maxBytes = 0;
  for (let i = 0; i < 240; i++) {
    prepare();
    const start = performance.now(); world.step(1 / 30);
    const stepped = performance.now(), state = world.snapshot(), copied = performance.now();
    const json = JSON.stringify(state), end = performance.now();
    if (i >= 60) { tick.push(stepped - start); snapshot.push(copied - stepped); serialization.push(end - copied); total.push(end - start); }
    maxBytes = Math.max(maxBytes, Buffer.byteLength(json)); peakRss = Math.max(peakRss, process.memoryUsage().rss);
    if (world.phase !== 'live' || world.ships.some(s => s.phase !== 'sailing')) throw Error(`${id}: fixture ended before measurement completed`);
  }
  results.push({ id, ships: scenario.ships, players: world.crew.filter(c => !c.bot).length, creatures: world.creatures.length,
    shots: world.projectiles.length, warmup: 60, samples: tick.length, tickMs: percentiles(tick), snapshotMs: percentiles(snapshot),
    serializationMs: percentiles(serialization), totalMs: percentiles(total), maxSnapshotBytes: maxBytes,
    peakProcessRssMiB: +(peakRss / 1024 ** 2).toFixed(1), overBudgetTicks: total.filter(t => t > 1000 / 30).length });
}
console.log(JSON.stringify({ node: process.version, platform: process.platform, tickBudgetMs: 1000 / 30, results }, null, 2));
