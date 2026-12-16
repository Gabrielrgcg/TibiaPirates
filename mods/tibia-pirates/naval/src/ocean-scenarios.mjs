import { ShipWarsMatch } from './simulation.mjs';
import { defaultLayout } from './ship-classes.mjs';
import { OCEAN_EFFECTS, SEA_STATES } from './ocean-effects.mjs';
import { summarizeSails } from './sail-rigging.mjs';

export const OCEAN_SCENARIO_DEFAULTS = Object.freeze({ seaState: 'wavy', effect: 'waves', classId: 'caravel', time: 0 });

/** Local test watches use the game solver, hulls, stations and crew; only their starting conditions differ. */
export function createOceanScenario(input = {}) {
  const scenario = { seaState: input.seaState ?? OCEAN_SCENARIO_DEFAULTS.seaState,
    effect: input.effect ?? OCEAN_SCENARIO_DEFAULTS.effect, classId: input.classId ?? OCEAN_SCENARIO_DEFAULTS.classId,
    time: input.time ?? 0 };
  if (!(scenario.seaState === 'auto' || Object.hasOwn(SEA_STATES, scenario.seaState))
    || !['waves', 'vortex', 'both'].includes(scenario.effect) || !['wooden-boat', 'caravel', 'galleon'].includes(scenario.classId)
    || typeof scenario.time !== 'number' || !Number.isFinite(scenario.time) || scenario.time < 0 || scenario.time > 600) {
    throw Object.assign(new Error('Invalid ocean scenario.'), { status: 400 });
  }
  const effects = { waves: scenario.effect === 'vortex' ? [] : OCEAN_EFFECTS.waves,
    ...(scenario.effect !== 'vortex' ? { seaState: scenario.seaState } : {}),
    vortex: scenario.effect === 'waves' ? null : OCEAN_EFFECTS.vortex };
  const match = new ShipWarsMatch({ bots: false, duration: 3600, oceanEffects: effects,
    shipLoadouts: Object.fromEntries(['azure', 'coral'].map(team => [team, { layout: defaultLayout(scenario.classId) }])) });
  for (const [index, ship] of match.ships.entries()) {
    ship.x = scenario.effect === 'waves' ? 350 + index * 35 : OCEAN_EFFECTS.vortex.x + (index ? -25 : 25);
    ship.y = scenario.effect === 'waves' ? 250 : OCEAN_EFFECTS.vortex.y;
    ship.heading = index ? Math.PI : 0; ship.throttle = 0;
    ship.sails.forEach(sail => { sail.deployment = 0; });
    summarizeSails(ship);
  }
  match.time = scenario.time; match.environment.advance(scenario.time);
  return { match, scenario };
}
