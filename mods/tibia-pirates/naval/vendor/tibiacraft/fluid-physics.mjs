// Imported from TibiaCraft e6e4e7001ed186d4346901b09e3819b765f55280; see provenance.json and LICENSE.


/** Physics uses blocks, seconds and game mass units, rather than real-world kg. */
export const FLUID_SETTINGS = { regionSize: 128, period: 180, waterDensity: 5, airDensity: .5, hullDrag: .9, lateralDrag: 2.5, sailDrag: 1.2, engineForce: 6 }         ;
export const MATERIAL_MASS                                   = { planks: 1, rope: .2, iron_ingot: 4, sail: .5, stick: .1 };


const smooth = (t        ) => t * t * (3 - 2 * t);
const mix = (a        , b        , t        ) => a + (b - a) * t;
const hash = (x        , y        , seed        ) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ h >>> 13, 1274126177);
  return ((h ^ h >>> 16) >>> 0) / 4294967295 * 2 - 1;
};
const noise = (p      , seed        ) => {
  const x = p.x / FLUID_SETTINGS.regionSize, y = p.y / FLUID_SETTINGS.regionSize, ix = Math.floor(x), iy = Math.floor(y);
  return mix(mix(hash(ix, iy, seed), hash(ix + 1, iy, seed), smooth(x - ix)), mix(hash(ix, iy + 1, seed), hash(ix + 1, iy + 1, seed), smooth(x - ix)), smooth(y - iy));
};
export const normalizeFluidTime = (time         )         => typeof time === "number" && Number.isFinite(time) && time >= 0 ? Math.min(time, 1e10) : 0;
export const CALM_FLUID              = { wind: { x: 0, y: 0 }, current: { x: 0, y: 0 } };
export class FluidEnvironment                       {
  time        ;
           seed        ;
  constructor(seed        , time = 0) { this.seed = seed; this.time = normalizeFluidTime(time); }
  advance(dt        )       { if (Number.isFinite(dt) && dt > 0) this.time += dt; }
          coefficients(p      , axis        )                           {
    return [noise(p, this.seed + axis) * .32, noise(p, this.seed + axis + 71) * .18, noise(p, this.seed + axis + 149) * .18];
  }
  sample(p      )              {
    const phase = this.time * Math.PI * 2 / FLUID_SETTINGS.period;
    const component = (axis        ) => { const [a, b, c] = this.coefficients(p, axis); return a + b * Math.sin(phase) + c * Math.cos(phase); };
    const angle = noise(p, this.seed + 301) * Math.PI + Math.sin(phase) * .7;
    const strength = 9 + noise(p, this.seed + 503) * 2 + Math.sin(phase + 1);
    return { wind: { x: Math.cos(angle) * strength, y: Math.sin(angle) * strength }, current: { x: component(11), y: component(29) } };
  }
  /** Exact time integral at a world point: visual flow shares the physics clock. */
  displacement(p      )       {
    const omega = Math.PI * 2 / FLUID_SETTINGS.period, phase = this.time * omega;
    const component = (axis        ) => { const [a, b, c] = this.coefficients(p, axis); return a * this.time + b * (1 - Math.cos(phase)) / omega + c * Math.sin(phase) / omega; };
    return { x: component(11), y: component(29) };
  }
}
export const quadraticDrag = (speed        , area        , coefficient         = FLUID_SETTINGS.hullDrag, density         = FLUID_SETTINGS.waterDensity)         => speed === 0 ? 0 : -.5 * density * coefficient * Math.max(0, area) * speed * Math.abs(speed);
/** Exact quadratic damping cannot reverse relative velocity, even at large dt. */
export const dampRelativeSpeed = (speed        , mass        , area        , coefficient        , density        , dt        )         => speed / (1 + .5 * density * coefficient * area * Math.abs(speed) * dt / Math.max(.1, mass));
export const sailPressure = (apparentWind      , normal      , area        )       => {
  const speed = apparentWind.x * normal.x + apparentWind.y * normal.y;
  const force = -quadraticDrag(speed, area, FLUID_SETTINGS.sailDrag, FLUID_SETTINGS.airDensity);
  return { x: normal.x * force, y: normal.y * force };
};

export const MARINE_PROFILES                                          = Object.fromEntries(Object.entries({
  whale: [100, 3, 2], shark: [12, .7, 2], young_sea_serpent: [30, 1.2, 2], sea_serpent: [100, 2.5, 2], water_elemental: [60, 2, 2],
  penguin: [2, .2, 2], bog_frog: [.3, .06, 2], toad: [.5, .08, 2], crocodile: [20, .8, 2], crab: [1, .15, 2], blood_crab: [3, .3, 2],
}).map(([id, [mass, area, drag]]) => [id, { mass, area, drag }]));
/** AI supplies desired water-relative swimming velocity; external forces survive AI updates. */
export function stepMarineVelocity(velocity      , desired      , current      , profile               , external      , dt        )       {
  const result = { ...velocity }, steps = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / steps;
  for (let i = 0; i < steps; i++) for (const axis of ["x", "y"]         ) {
    const thrust = -quadraticDrag(desired[axis], profile.area, profile.drag);
    result[axis] += (thrust + external[axis]) / profile.mass * h;
    result[axis] = current[axis] + dampRelativeSpeed(result[axis] - current[axis], profile.mass, profile.area, profile.drag, FLUID_SETTINGS.waterDensity, h);
  }
  return result;
}
