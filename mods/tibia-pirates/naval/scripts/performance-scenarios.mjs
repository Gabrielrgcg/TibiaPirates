import { ShipWarsMatch } from '../src/simulation.mjs';
import { OCEAN_EFFECTS } from '../src/ocean-effects.mjs';
import { defaultLayout } from '../src/ship-classes.mjs';
import { PIRATE_HEROES as HEROES } from '../src/heroes.mjs';

export const PERFORMANCE_SCENARIOS = Object.freeze([
  { id: 'calm-2', ships: 2, seaState: 'calm', vortex: false },
  { id: 'vortex-3', ships: 3, seaState: 'calm', vortex: true },
  { id: 'storm-3', ships: 3, seaState: 'storm', vortex: true },
  { id: 'combat-3', ships: 3, seaState: 'storm', vortex: true, shots: 120, contact: true, holes: true },
  { id: 'fleet-5', ships: 5, seaState: 'rough', vortex: true },
]);

/** Private deterministic fixtures; never connected to a shared game or account service. */
export function performanceMatchOptions(id) {
  const scenario = PERFORMANCE_SCENARIOS.find(s => s.id === id);
  if (!scenario) throw new RangeError(`Unknown performance scenario: ${id}`);
  const teams = Array.from({ length: scenario.ships }, (_, i) => ['azure', 'coral'][i] ?? `fleet-${i + 1}`);
  return { seed: 42, duration: 3600, bots: false, teams,
    shipLoadouts: Object.fromEntries(teams.map(team => [team, { layout: defaultLayout('galleon') }])),
    oceanEffects: { seaState: scenario.seaState, waves: [], vortex: scenario.vortex ? OCEAN_EFFECTS.vortex : null } };
}

export function createPerformanceScenario(id, existingWorld) {
  const options = performanceMatchOptions(id), { teams } = options;
  const scenario = PERFORMANCE_SCENARIOS.find(s => s.id === id), world = existingWorld ?? new ShipWarsMatch(options);
  const players = world.crew.map((seat, i) => world.join(seat.playerId ?? `perf-${i}`, { team: seat.team, role: seat.role, heroId: HEROES[i % HEROES.length].id,heroUnlocks:[HEROES[i % HEROES.length].id] }));
  for (const [i, ship] of world.ships.entries()) {
    const angle = i * Math.PI * 2 / teams.length;
    Object.assign(ship, { x: 510 + Math.cos(angle) * 24, y: 330 + Math.sin(angle) * 24, heading: angle + Math.PI / 2, throttle: 0 });
    ship.sails.forEach(sail => { sail.deployment = .75; });
    if (scenario.contact) ship.hp = ship.maxHp = 1e8;
    if (scenario.holes) { ship.deckHoles = [[-4, -1], [-4, 0], [-3, -1], [2, 0], [2, 1], [3, 0]].map(([x, y]) => ({ x, y, z: .85, progress: 0, team: teams[(i + 1) % teams.length] })); ship.deckRevision++; ship.damageRevision++; }
  }
  // Put wildlife near the tested ships rather than leaving it at the original spawn.
  for (const [i, creature] of world.creatures.entries()) {
    const angle = i * Math.PI * 2 / world.creatures.length;
    creature.x = 510 + Math.cos(angle) * 42; creature.y = 330 + Math.sin(angle) * 42;
  }
  let serial = 0;
  const prepare = () => {
    for (const actor of players) world.input(actor.playerId, { turn: .2, aimX: 510, aimY: 330, fire: false });
    if (scenario.contact) for (const [i, ship] of world.ships.entries()) {
      Object.assign(ship, { x: 540, y: 330 + i * 6.2, heading: 0, vx: 0, vy: i === 0 ? 2 : -2, turnRate: 0 });
    }
    while (world.projectiles.length < (scenario.shots ?? 0)) world.projectiles.push({ id: `perf-shot-${++serial}`, kind: serial % 3 === 0 ? 'mortar' : serial % 2 ? 'harpoon' : 'cannon', shotType: 'explosive', team: teams[serial % teams.length], weaponId: 'harpoon-port', x: 30, y: 450, z: 25, vx: 2, vy: 0, vz: 15, age: 0, ttl: 8, damage: 180 });
  };
  return { world, scenario, players, prepare };
}

export function percentiles(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = fraction => +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))].toFixed(3);
  return { p50: at(.5), p95: at(.95), p99: at(.99), max: at(1) };
}
