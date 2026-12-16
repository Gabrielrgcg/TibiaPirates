import { FluidEnvironment } from '../vendor/tibiacraft/fluid-physics.mjs';

const TAU = Math.PI * 2;
const seaState = (label, darkness, foam, waves) => Object.freeze({ label, darkness, foam,
  waves: Object.freeze(waves.map(([amplitude, wavelength, direction, speed]) => Object.freeze({ amplitude, wavelength, direction, speed }))) });
export const SEA_STATES = Object.freeze({
  calm: seaState('Calm', 0, 0, []),
  rippled: seaState('Rippled', 0, .25, [[.10, 14, .35, 2.8], [.04, 9, 1.3, 2]]),
  wavy: seaState('Wavy', .02, 1, [[.55, 34, .35, 5.2], [.22, 17, 1.3, 3.4]]),
  rough: seaState('Rough', .10, 1.5, [[.95, 38, .35, 6.4], [.4, 21, 1.3, 4.2]]),
  storm: seaState('Storm', .32, 2.4, [[1.5, 42, .35, 8], [.7, 22, 1.3, 5.8], [.25, 10, 2.1, 3.8]]),
  'big-waves': seaState('Big waves', .16, 1.8, [[2.8, 78, .35, 9], [.9, 42, 1.3, 6]]),
});
const SEA_CYCLE = ['calm', 'rippled', 'wavy', 'rough', 'storm', 'big-waves', 'rough', 'wavy', 'rippled'];
const STATE_SECONDS = 90, TRANSITION_SECONDS = 15;

export const OCEAN_EFFECTS = Object.freeze({
  seaState: 'auto',
  waves: SEA_STATES.wavy.waves,
  vortex: Object.freeze({ x: 510, y: 330, radius: 100, core: 9, pull: 4, swirl: 6, depth: 4 }),
  vortexSpawn: Object.freeze({chance:.01,duration:120}),
});

function resolveSeaState(settings, time, seed) {
  if (!settings.seaState) return settings;
  const automatic = settings.seaState === 'auto', stage = Math.floor(time / STATE_SECONDS);
  const index = (stage + (seed >>> 0) % 3) % SEA_CYCLE.length;
  const from = automatic ? SEA_CYCLE[index] : settings.seaState;
  const to = automatic ? SEA_CYCLE[(index + 1) % SEA_CYCLE.length] : from;
  const source = SEA_STATES[from], target = SEA_STATES[to];
  if (!source || !target) throw new RangeError(`Unknown sea state: ${settings.seaState}`);
  const phase = automatic ? Math.max(0, (time % STATE_SECONDS - (STATE_SECONDS - TRANSITION_SECONDS)) / TRANSITION_SECONDS) : 0;
  const blend = phase * phase * (3 - 2 * phase), mix = (a, b) => a + (b - a) * blend;
  const waves = blend === 0 ? source.waves : [
    ...source.waves.map(wave => ({ ...wave, amplitude: wave.amplitude * (1 - blend) })),
    ...target.waves.map(wave => ({ ...wave, amplitude: wave.amplitude * blend })),
  ];
  return { ...settings, waves, seaState: from,
    weather: { automatic, next: to, blend, darkness: mix(source.darkness, target.darkness), foam: mix(source.foam, target.foam) } };
}

export function oceanStateLabel(effects) {
  if(effects?.weatherLabel)return effects.weatherLabel;
  const current = SEA_STATES[effects?.seaState]?.label ?? 'Open water';
  const weather = effects?.weather;
  return weather?.blend > 0 ? `${current} → ${SEA_STATES[weather.next].label}` : current;
}

function vortexAt(point, vortex, output) {
  if (!vortex) return null;
  const dx = point.x - vortex.x, dy = point.y - vortex.y, radius = Math.hypot(dx, dy);
  if (radius >= vortex.radius) return null;
  const edge = (1 - (radius / vortex.radius) ** 2) ** 2;
  if (output) { output.dx=dx; output.dy=dy; output.radius=radius; output.edge=edge; output.softened=Math.hypot(radius,vortex.core); return output; }
  return { dx, dy, radius, edge, softened: Math.hypot(radius, vortex.core) };
}

/** Metres and seconds, shared by server loads, water textures and vessel heave. */
export function sampleOceanEffects(point, time, effects = OCEAN_EFFECTS) {
  let height = effects.seaLevel??0, x = 0, y = 0;
  for (const wave of effects.waves) {
    const dx = Math.cos(wave.direction), dy = Math.sin(wave.direction), k = TAU / wave.wavelength;
    const phase = k * (point.x * dx + point.y * dy - wave.speed * time);
    height += wave.amplitude * Math.sin(phase);
  }
  const vortex = effects.vortex, field = vortexAt(point, vortex);
  if (field) {
    const { dx, dy, edge, softened } = field;
    x += (-dx * vortex.pull - dy * vortex.swirl) / softened * edge;
    y += (-dy * vortex.pull + dx * vortex.swirl) / softened * edge;
    height -= vortex.depth * edge / (1 + (field.radius / (vortex.core * 2)) ** 2);
  }
  return { height, current: { x, y } };
}

export const FLOW_PERIOD = 8;
export function oceanFlowFrames(time) {
  const age = ((time % FLOW_PERIOD) + FLOW_PERIOD) % FLOW_PERIOD;
  const second = (age + FLOW_PERIOD / 2) % FLOW_PERIOD;
  return [{ age, opacity: 1 }, { age: second, opacity: 1 - Math.abs(2 * second / FLOW_PERIOD - 1) }];
}

/** Directional coefficients are constant across every grid vertex and flow phase. */
export function prepareOceanWaves(waves) {
  return waves.map(wave => ({...wave, dx:Math.cos(wave.direction), dy:Math.sin(wave.direction), k:TAU/wave.wavelength}));
}

export function displaceOceanPoint(point, time, waves, output = {}) {
  let x = point.x, y = point.y;
  for (const wave of waves) {
    const dx = wave.dx ?? Math.cos(wave.direction), dy = wave.dy ?? Math.sin(wave.direction);
    const phase = (wave.k ?? TAU / wave.wavelength) * (point.x * dx + point.y * dy - wave.speed * time);
    const height = wave.amplitude * Math.sin(phase);
    x += height * .5; y -= height * .5;
  }
  output.x = x; output.y = y; return output;
}

export function advectOceanPoint(point, vortex, age, output = {}, fieldScratch) {
  let {x,y} = point;
  const field = vortexAt(point, vortex, fieldScratch);
  if (field) {
    const radius = field.radius + vortex.pull * age * field.edge * field.radius / field.softened;
    const angle = Math.atan2(field.dy, field.dx) - 2.8 * field.edge - vortex.swirl * age * field.edge / field.softened;
    x = vortex.x + Math.cos(angle) * radius; y = vortex.y + Math.sin(angle) * radius;
  }
  output.x = x; output.y = y; return output;
}

/** Backtrace texture coordinates. Two overlapping advection phases hide the periodic reset. */
export function warpOceanPoint(point, time, effects = OCEAN_EFFECTS, age = oceanFlowFrames(time)[0].age) {
  const displaced = displaceOceanPoint(point, time, effects.waves);
  return advectOceanPoint(displaced, effects.vortex, age, displaced);
}

export class OceanEnvironment extends FluidEnvironment {
  constructor(seed, effects = OCEAN_EFFECTS) { super(seed); this.effects = structuredClone(effects); this.effectsAt(); }
  effectsAt() {
    if (this.resolvedTime !== this.time || this.resolvedSettings !== this.effects) {
      this.resolved = resolveSeaState(this.effects, this.time, this.seed);
      const policy=this.effects.vortexSpawn;
      if(policy){
        // A separate seeded roll leaves the simulation's other random sequences unchanged.
        let roll=(this.seed^0x9e3779b9)>>>0;
        roll=Math.imul(roll^(roll>>>16),0x21f0aaad);roll=Math.imul(roll^(roll>>>15),0x735a2d97);
        roll=((roll^(roll>>>15))>>>0)/4294967296;
        if(roll>=policy.chance||this.time>=policy.duration)this.resolved={...this.resolved,vortex:null};
      }
      this.resolvedTime = this.time; this.resolvedSettings = this.effects;
    }
    return this.resolved;
  }
  sample(point) {
    const fluid = super.sample(point), effect = sampleOceanEffects(point, this.time, this.effectsAt());
    const wind=this.effects.windScale??1,current=this.effects.currentScale??1,offset=this.effects.currentOffset;
    const cx=fluid.current.x*current+(offset?.x??0),cy=fluid.current.y*current+(offset?.y??0);
    return { wind: {x:fluid.wind.x*wind,y:fluid.wind.y*wind}, ambientCurrent: {x:cx,y:cy},
      current: { x: cx + effect.current.x, y: cy + effect.current.y } };
  }
}
