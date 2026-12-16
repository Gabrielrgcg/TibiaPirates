import { STEERING_WHEEL_FOOTPRINT } from './fitting-scale.mjs';
// Metres in ship-local coordinates. Footprints describe the solid base, not overhead sails/barrels.
export const PLAYER_RADIUS = .2;
const cache = new WeakMap(), outlines = new WeakMap(), EPS = 1e-7;
export function footprint(object) {
  if (cache.has(object)) return cache.get(object);
  const dimensions = { helm: STEERING_WHEEL_FOOTPRINT, repair: [.39, .28], cannon: [.4, .34], harpoon: [.36, .36], anchor: [.29, .22] };
  const size = object.footprintSize ?? dimensions[object.kind], angle = (object.rotation ?? (object.kind === 'cannon' ? object.side === 'port' ? -90 : 90 : object.kind === 'harpoon' ? object.side === 'port' ? -45 : 45 : 0)) * Math.PI / 180;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const offset = object.kind === 'anchor' ? { x: 0, y: .22 } : object.kind === 'harpoon' ? { x: -.12, y: 0 } : { x: 0, y: 0 };
  const origin = object.interactionPoint ?? object;
  const value = { type: size ? 'box' : 'circle', x: origin.x + offset.x * cos - offset.y * sin, y: origin.y + offset.x * sin + offset.y * cos,
    cos, sin, hx: size?.[0] * (object.stump ? .35 : 1), hy: size?.[1] * (object.stump ? .35 : 1), radius: (object.kind === 'rigging' ? .14 : object.solid ?? .3) * (object.stump ? .5 : 1) };
  cache.set(object, value); return value;
}
const localPoint = (point, shape) => ({ x: (point.x - shape.x) * shape.cos + (point.y - shape.y) * shape.sin, y: -(point.x - shape.x) * shape.sin + (point.y - shape.y) * shape.cos });
const worldNormal = (normal, shape) => ({ x: normal.x * shape.cos - normal.y * shape.sin, y: normal.x * shape.sin + normal.y * shape.cos });

export function clearance(point, object, padding = PLAYER_RADIUS) {
  if(Number.isFinite(point.z)&&Number.isFinite(object.z)&&Math.abs(point.z-object.z)>.5)return Infinity;
  if (object.collisionGone) return Infinity;
  const shape = footprint(object), p = localPoint(point, shape);
  if (shape.type === 'circle') return Math.hypot(p.x, p.y) - shape.radius - padding;
  const x = Math.abs(p.x) - shape.hx, y = Math.abs(p.y) - shape.hy;
  return Math.hypot(Math.max(0, x), Math.max(0, y)) + Math.min(0, Math.max(x, y)) - padding;
}

export function footprintsOverlap(a, b, gap = .1) {
  const x = footprint(a), y = footprint(b);
  if (x.type === 'circle') return clearance(x, b, x.radius + gap) < 0;
  if (y.type === 'circle') return clearance(y, a, y.radius + gap) < 0;
  const dx = y.x - x.x, dy = y.y - x.y;
  return [[x.cos, x.sin], [-x.sin, x.cos], [y.cos, y.sin], [-y.sin, y.cos]].every(([ax, ay]) => {
    const radius = shape => Math.abs(ax * shape.cos + ay * shape.sin) * shape.hx + Math.abs(-ax * shape.sin + ay * shape.cos) * shape.hy;
    return Math.abs(dx * ax + dy * ay) < radius(x) + radius(y) + gap;
  });
}

function circleHit(start, delta, x, y, radius) {
  const px = start.x - x, py = start.y - y, a = delta.x ** 2 + delta.y ** 2;
  const b = px * delta.x + py * delta.y, c = px ** 2 + py ** 2 - radius ** 2;
  if (a < EPS || b >= 0) return null;
  const discriminant = b * b - a * c; if (discriminant < 0) return null;
  const t = (-b - Math.sqrt(discriminant)) / a; if (t < -EPS || t > 1) return null;
  const nx = px + delta.x * Math.max(0, t), ny = py + delta.y * Math.max(0, t), length = Math.hypot(nx, ny);
  return { t: Math.max(0, t), normal: { x: nx / length, y: ny / length } };
}

export function sweepObject(start, delta, object, padding = PLAYER_RADIUS) {
  if(Number.isFinite(start.z)&&Number.isFinite(object.z)&&Math.abs(start.z-object.z)>.5)return null;
  if (object.collisionGone) return null;
  const shape = footprint(object), p = localPoint(start, shape);
  const d = { x: delta.x * shape.cos + delta.y * shape.sin, y: -delta.x * shape.sin + delta.y * shape.cos };
  if (clearance(start, object, padding) < -EPS) {
    // Installed fittings may surround a player. Permit continuous escape, never a trip across the centre.
    if (p.x * d.x + p.y * d.y >= -EPS) return null;
    const length = Math.hypot(p.x, p.y) || 1;
    return { t: 0, normal: worldNormal({ x: p.x / length, y: p.y / length }, shape), id: object.id };
  }
  let hit = null;
  const accept = candidate => { if (candidate && (!hit || candidate.t < hit.t)) hit = candidate; };
  if (shape.type === 'circle') accept(circleHit(p, d, 0, 0, shape.radius + padding));
  else {
    for (const side of [-1, 1]) {
      if (d.x * side < -EPS) {
        const t = (side * (shape.hx + padding) - p.x) / d.x;
        if (t >= -EPS && t <= 1 && Math.abs(p.y + d.y * t) <= shape.hy + EPS) accept({ t: Math.max(0, t), normal: { x: side, y: 0 } });
      }
      if (d.y * side < -EPS) {
        const t = (side * (shape.hy + padding) - p.y) / d.y;
        if (t >= -EPS && t <= 1 && Math.abs(p.x + d.x * t) <= shape.hx + EPS) accept({ t: Math.max(0, t), normal: { x: 0, y: side } });
      }
      for (const sy of [-1, 1]) {
        const corner = circleHit(p, d, side * shape.hx, sy * shape.hy, padding);
        if (corner && (p.x + d.x * corner.t - side * shape.hx) * side >= -EPS && (p.y + d.y * corner.t - sy * shape.hy) * sy >= -EPS) accept(corner);
      }
    }
  }
  return hit ? { ...hit, normal: worldNormal(hit.normal, shape), id: object.id } : null;
}

export function slideOnDeck(start, delta, objects, padding = PLAYER_RADIUS, contacts = null) {
  let point = { ...start }, remaining = { ...delta }; const blockedIds = [];
  for (let n = 0; n < 4 && Math.hypot(remaining.x, remaining.y) > EPS; n++) {
    let first = null;
    for (const object of objects) {
      const hit = sweepObject(point, remaining, object, padding);
      if (hit && (!first || hit.t < first.t)) first = hit;
    }
    const barrier=contacts?.sweep(point,remaining);if(barrier&&(!first||barrier.t<first.t))first=barrier;
    if (!first) { point.x += remaining.x; point.y += remaining.y; break; }
    const t = Math.max(0, first.t - .00001 / Math.hypot(remaining.x, remaining.y));
    point.x += remaining.x * t; point.y += remaining.y * t;
    blockedIds.push(first.id);contacts?.onContact?.(first.normal);
    remaining.x *= 1 - first.t; remaining.y *= 1 - first.t;
    const inward = Math.min(0, remaining.x * first.normal.x + remaining.y * first.normal.y);
    remaining.x -= inward * first.normal.x; remaining.y -= inward * first.normal.y;
  }
  return { local: point, blockedIds };
}

export function footprintOutline(object, padding = 0) {
  if (padding === 0 && outlines.has(object)) return outlines.get(object);
  const shape = footprint(object), points = [];
  if (shape.type === 'circle') {
    for (let n = 0; n < 20; n++) points.push({ x: Math.cos(n * Math.PI / 10) * (shape.radius + padding), y: Math.sin(n * Math.PI / 10) * (shape.radius + padding) });
  } else {
    for (const [sx, sy, angle] of [[1, 1, 0], [-1, 1, Math.PI / 2], [-1, -1, Math.PI], [1, -1, Math.PI * 1.5]]) {
      for (let n = 0; n <= 4; n++) points.push({ x: sx * shape.hx + Math.cos(angle + n * Math.PI / 8) * padding, y: sy * shape.hy + Math.sin(angle + n * Math.PI / 8) * padding });
    }
  }
  const result = points.map(p => ({ x: shape.x + p.x * shape.cos - p.y * shape.sin, y: shape.y + p.x * shape.sin + p.y * shape.cos }));
  if (padding === 0) outlines.set(object, result);
  return result;
}

export function navigationNodes(object) {
  const shape = footprint(object);
  if (shape.type === 'circle') return Array.from({ length: 12 }, (_, n) => ({ x: shape.x + Math.cos(n * Math.PI / 6) * (shape.radius + PLAYER_RADIUS + .07), y: shape.y + Math.sin(n * Math.PI / 6) * (shape.radius + PLAYER_RADIUS + .07) }));
  return [[-1,-1],[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1],[-1,0]].map(([x, y]) => {
    const p = { x: x * (shape.hx + PLAYER_RADIUS + .07), y: y * (shape.hy + PLAYER_RADIUS + .07) };
    return { x: shape.x + p.x * shape.cos - p.y * shape.sin, y: shape.y + p.x * shape.sin + p.y * shape.cos };
  });
}
