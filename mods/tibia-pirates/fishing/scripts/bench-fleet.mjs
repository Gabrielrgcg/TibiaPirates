import { FishingCompetition } from '../src/competition.mjs';
import { OCEAN_EFFECTS } from '../../naval/src/ocean-effects.mjs';
import { percentiles } from '../../naval/scripts/performance-scenarios.mjs';

const results = [];
for (const seaState of ['calm', 'vortex', 'storm']) {
  globalThis.gc?.();
  const world = new FishingCompetition({ seed: 42, teams: ['azure', 'coral', 'fleet-3'], crewSize: 5,
    oceanEffects: { seaState: seaState === 'vortex' ? 'calm' : seaState, waves: [], vortex: seaState === 'calm' ? null : OCEAN_EFFECTS.vortex } });
  const players = world.crew.map((seat, i) => world.join(`perf-${i}`, { team: seat.team, role: seat.role }));
  for (const [i, ship] of world.ships.entries()) {
    const angle = i * Math.PI * 2 / 3;
    ship.x = 510 + Math.cos(angle) * 28; ship.y = 330 + Math.sin(angle) * 28;
  }
  world.start(); const tick = [], snapshot = [], total = []; let peakRss = 0, maxBytes = 0;
  for (let i = 0; i < 240; i++) {
    for (const player of players) world.input(player.playerId, {});
    const start = performance.now(); world.step(1 / 30); const stepped = performance.now();
    const json = JSON.stringify(world.snapshot()), end = performance.now();
    if (i >= 60) { tick.push(stepped - start); snapshot.push(end - stepped); total.push(end - start); }
    maxBytes = Math.max(maxBytes, Buffer.byteLength(json)); peakRss = Math.max(peakRss, process.memoryUsage().rss);
    if (world.phase !== 'live' || world.ships.some(s => s.phase !== 'sailing')) throw Error('Fishing fixture ended before measurement');
  }
  results.push({ seaState, ships: world.ships.length, players: players.length, creatures: world.creatures.length, warmup: 60, samples: tick.length,
    tickMs: percentiles(tick), snapshotAndSerializationMs: percentiles(snapshot), totalMs: percentiles(total), maxSnapshotBytes: maxBytes,
    peakProcessRssMiB: +(peakRss / 1024 ** 2).toFixed(1), overBudgetTicks: total.filter(t => t > 1000 / 30).length });
}
console.log(JSON.stringify({ node: process.version, platform: process.platform, results }, null, 2));
