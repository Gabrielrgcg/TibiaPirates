import { shipClass } from './ship-classes.mjs';

export const SINKING = Object.freeze({ duration: 9, floodingSeconds: 2.8, fallSeconds: 6.1 });
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = v => { v = clamp(v, 0, 1); return v * v * (3 - 2 * v); };

/** Interpolate received sinking samples even when the finished match's game clock is frozen. */
export class SinkingTimeline {
  constructor() { this.frames = new Map(); }
  push(ship, received) {
    if (ship.phase !== 'sinking') { this.frames.delete(ship.id); return; }
    const key = `${ship.hardwareRevision}:${ship.lastDamage}`;
    let entry = this.frames.get(ship.id), previous = entry?.samples.at(-1);
    if (!entry || entry.key !== key || ship.sinking < previous.elapsed || ship.sinking - previous.elapsed > .5) {
      entry = { key, samples: [] }; this.frames.set(ship.id, entry); previous = null;
    }
    if (previous?.elapsed === ship.sinking) return;
    entry.samples.push({ elapsed: ship.sinking, received });
    if (entry.samples.length > 5) entry.samples.shift();
  }
  sample(ship, now) {
    const samples = this.frames.get(ship.id)?.samples;
    if (!samples?.length) return ship.sinking;
    const target = now - 1000 / 30;
    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1], b = samples[i];
      if (target <= b.received) {
        const alpha = clamp((target - a.received) / Math.max(.001, b.received - a.received), 0, 1);
        return a.elapsed + (b.elapsed - a.elapsed) * alpha;
      }
    }
    return samples.at(-1).elapsed;
  }
}

/** A rigid local rotation shared by geometry, seabed contact and the GPU. Rz * Ry * Rx. */
export function rotateWreckPoint(p, { roll = 0, pitch = 0, yaw = 0 }) {
  const cr = Math.cos(roll), sr = Math.sin(roll), cp = Math.cos(pitch), sp = Math.sin(pitch), cy = Math.cos(yaw), sy = Math.sin(yaw);
  const y = p.y * cr - p.z * sr, z = p.y * sr + p.z * cr, x = p.x * cp + z * sp;
  return { x: x * cy - y * sy, y: x * sy + y * cy, z: -p.x * sp + z * cp };
}

/** Deterministic from authoritative fatal-hit metadata; independent of frame clock and camera. */
export function sinkingPose(ship) {
  if (ship.phase !== 'sinking') return { scale: 1, opacity: 1, sink: 0, roll: 0, pitch: 0, yaw: 0, driftX: 0, driftY: 0, progress: 0 };
  const t = clamp(ship.sinking ?? 0, 0, SINKING.duration), progress = t / SINKING.duration;
  const cls = shipClass(ship), hit = ship.loss?.impact ?? { x: cls.length * .3, y: -cls.beam * .35 };
  let dx = hit.x / (cls.length / 2 + 1), dy = hit.y / (cls.beam / 2 + 1);
  if (Math.hypot(dx, dy) < .05) { dx = .35; dy = -.45; }
  const norm = Math.hypot(dx, dy); dx /= norm; dy /= norm;
  const flood = smooth(t / SINKING.floodingSeconds), settle = smooth((t - 6.8) / 1.5);
  const rocking = Math.sin(t * 3.1) * Math.sin(Math.PI * progress) * .075 * flood * (1 - settle);
  const depth = Math.abs(ship.loss?.seabed ?? -8);
  const fall = smooth((t - 1.6) / SINKING.fallSeconds), drift = (1 - Math.exp(-t * 1.2)) / 1.2;
  return { scale: 1, opacity: 1, progress,
    pitch: dx * (1.03 * flood - .87 * settle) + dy * rocking,
    roll: -dy * (1.2 * flood - .95 * settle) + dx * rocking,
    yaw: dx * dy * .2 * flood + (ship.loss?.turnRate ?? 0) * drift * .4,
    sink: -.16 * Math.min(t, 2) - (depth + 9) * fall,
    driftX: (ship.loss?.velocity?.x ?? 0) * drift,
    driftY: (ship.loss?.velocity?.y ?? 0) * drift };
}
