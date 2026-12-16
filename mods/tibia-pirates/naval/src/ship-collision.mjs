import constructionProfiles from '../assets/ship-construction/hull-profiles.json' with {type:'json'};
import profiles from '../assets/hull-profiles.json' with { type: 'json' };
import { hullStructure } from './hull-structure.mjs';
import { shipClass } from './ship-classes.mjs';
import { convexHull, transformPolygon, polygonAxes, polygonContact, translationAxes, intersectionInterval, contactPoint, dot } from './convex-geometry.mjs';
import { pointVelocity, worldCenterOfMass } from './rigid-body.mjs';

export const COLLISION = Object.freeze({ restitution: .15, energyPerHp: 20, solidDamageMultiplier: 3, bowDamageMultiplier: .7, separation: .001, maxTravel: .2 });
const regular = new Map(), custom = new WeakMap();
const deck = [{ x: -.5, y: -.5 }, { x: .5, y: -.5 }, { x: .5, y: .5 }, { x: -.5, y: .5 }];

export function hullGeometry(ship) {
  if(ship.geometry)return ship.geometry;
  const structures = ship?.layout?.version === 2 ? ship.layout.structures : null, cls = shipClass(ship);
  const key = `${cls.family}:${cls.length}:${cls.beam}`;
  const cached = structures ? custom.get(structures) : regular.get(key); if (cached) return cached;
  const pieces = hullStructure(ship), spans = new Map(), separate = [], bowTips = [];
  for (const piece of pieces) {
    const source = piece.kind === 'deck' ? (piece.outline?.map(([x,y])=>({x,y}))??deck) : profiles[piece.kind]??constructionProfiles[piece.kind];
    if (!source) continue;
    const polygon = transformPolygon(source, { ...piece, heading: piece.rotation * Math.PI / 180 });
    if (piece.kind.endsWith('-bow') && Math.cos(piece.rotation * Math.PI / 180) > .99) {
      const front = Math.max(...polygon.map(p => p.x)), tips = polygon.filter(p => p.x >= front - 1e-6);
      bowTips.push({ x: front, y: tips.reduce((sum, p) => sum + p.y, 0) / tips.length });
    }
    if (!structures) { separate.push(polygon); continue; }
    // Merge collinear deck/rail runs, preserving concave bays and empty cells.
    const isDeck = piece.kind === 'deck', rail = piece.kind.endsWith('-side');
    if (!isDeck && !rail) { separate.push(polygon); continue; }
    const vertical = !isDeck && piece.rotation % 180 !== 0;
    const group = `${piece.kind}:${piece.rotation}:${vertical ? piece.x : piece.y}`;
    if (!spans.has(group)) spans.set(group, []);
    spans.get(group).push({ coordinate: vertical ? piece.y : piece.x, polygon });
  }
  for (const span of spans.values()) {
    span.sort((a, b) => a.coordinate - b.coordinate);
    let points = [], previous = -Infinity;
    for (const entry of span) {
      if (entry.coordinate - previous > 1.001 && points.length) { separate.push(convexHull(points)); points = []; }
      points.push(...entry.polygon); previous = entry.coordinate;
    }
    if (points.length) separate.push(convexHull(points));
  }
  const polygons = structures&&!ship.layout?.construction ? separate : [convexHull(separate.flat())];
  const points = polygons.flat(), front = Math.max(-Infinity, ...points.map(p => p.x));
  const result = { polygons, bowTips: bowTips.filter(tip => tip.x >= front - .01), radius: Math.max(0, ...points.map(p => Math.hypot(p.x, p.y))) };
  if (structures) custom.set(structures, result); else regular.set(key, result);
  return result;
}
function worldHull(ship) {
  return hullGeometry(ship).polygons.map(local => {
    const points = transformPolygon(local, ship);
    return { points, axes: polygonAxes(points), left: Math.min(...points.map(p => p.x)), right: Math.max(...points.map(p => p.x)),
      bottom: Math.min(...points.map(p => p.y)), top: Math.max(...points.map(p => p.y)) };
  });
}
const boxesOverlap = (a, b) => a.right > b.left && b.right > a.left && a.top > b.bottom && b.top > a.bottom;

export function hullContact(a, b) {
  if (Math.hypot(a.x - b.x, a.y - b.y) > hullGeometry(a).radius + hullGeometry(b).radius) return null;
  const ap = worldHull(a), bp = worldHull(b), overlaps = [];
  for (const x of ap) for (const y of bp) if (boxesOverlap(x, y)) {
    const contact = polygonContact(x.points, y.points, [...x.axes, ...y.axes]);
    if (contact) overlaps.push({ ...contact, a: x, b: y });
  }
  if (!overlaps.length) return null;
  let separation = overlaps[0];
  if (ap.length > 1 || bp.length > 1) {
    const directions = new Map();
    for (const axis of [...overlaps.map(o => o.normal), ...[a.heading, b.heading, a.heading + Math.PI / 2, b.heading + Math.PI / 2].map(h => ({ x: Math.cos(h), y: Math.sin(h) }))]) {
      for (const sign of [-1, 1]) { const n = { x: axis.x * sign, y: axis.y * sign }; directions.set(`${n.x.toFixed(6)}:${n.y.toFixed(6)}`, n); }
    }
    // Trying another separating direction changes the speed along each axis, not the hull projections.
    const pairs = ap.flatMap(x => bp.map(y => translationAxes(x.points, y.points, [...x.axes, ...y.axes])));
    separation = { depth: Infinity };
    for (const normal of directions.values()) {
      const intervals = [];
      for (const projections of pairs) {
        const interval = intersectionInterval(normal, projections);
        if (interval && interval.high >= 0) intervals.push(interval);
      }
      intervals.sort((x, y) => x.low - y.low);
      let end = 0;
      for (const interval of intervals) {
        if (interval.low > end + 1e-8) break;
        end = Math.max(end, interval.high);
      }
      if (end > 0 && end < separation.depth) separation = { depth: end, normal };
    }
  }
  // Use the actual overlapping hull surface, not a ray between ship centres.
  const patch = overlaps.reduce((best, o) => dot(o.normal, separation.normal) > dot(best.normal, separation.normal) ? o : best);
  return { depth: separation.depth, normal: separation.normal, point: contactPoint(patch.a.points, patch.b.points, separation.normal) };
}

export const kineticEnergy = ship => .5 * ship.mass * (ship.vx ** 2 + ship.vy ** 2) + .5 * ship.inertia * ship.turnRate ** 2;
const cross = (r, n) => r.x * n.y - r.y * n.x;
function bowRam(ship, other, point, normal) {
  const forward = { x: Math.cos(ship.heading), y: Math.sin(ship.heading) };
  if (dot(forward, normal) < .65) return false;
  const velocity = pointVelocity(ship, point), target = pointVelocity(other, point);
  if (dot(velocity, forward) <= 1e-6 || dot({ x: velocity.x - target.x, y: velocity.y - target.y }, forward) <= 1e-6) return false;
  return hullGeometry(ship).bowTips.some(tip => {
    const world = transformPolygon([tip], ship)[0];
    return Math.hypot(world.x - point.x, world.y - point.y) <= .75;
  });
}

/** Inelastic normal impulse with mass, rotational inertia and real contact arms. */
export function resolveHullCollision(a, b) {
  const contact = hullContact(a, b); if (!contact) return null;
  const { normal, point } = contact, va = pointVelocity(a, point), vb = pointVelocity(b, point);
  const closing = dot({ x: va.x - vb.x, y: va.y - vb.y }, normal);
  const shipPair=!a.geometry&&!b.geometry;
  const protectedA = shipPair && closing > 0 && bowRam(a, b, point, normal);
  const protectedB = shipPair && closing > 0 && bowRam(b, a, point, { x: -normal.x, y: -normal.y });
  let energyLost = 0;
  if (closing > 1e-8) {
    const ca = worldCenterOfMass(a), cb = b.fixed ? b : worldCenterOfMass(b);
    const armA = { x: point.x - ca.x, y: point.y - ca.y }, armB = { x: point.x - cb.x, y: point.y - cb.y };
    const torqueA = cross(armA, normal), torqueB = cross(armB, normal);
    const inverseMass = 1 / a.mass + torqueA ** 2 / a.inertia + (b.fixed ? 0 : 1 / b.mass + torqueB ** 2 / b.inertia);
    const impulse = (1 + COLLISION.restitution) * closing / inverseMass;
    a.vx -= normal.x * impulse / a.mass; a.vy -= normal.y * impulse / a.mass; a.turnRate -= torqueA * impulse / a.inertia;
    if(!b.fixed){b.vx += normal.x * impulse / b.mass; b.vy += normal.y * impulse / b.mass; b.turnRate += torqueB * impulse / b.inertia;}
    // Analytic total translational + rotational KE loss avoids cancellation
    // when both boats share a large common drift velocity.
    energyLost = .5 * (1 - COLLISION.restitution ** 2) * closing ** 2 / inverseMass;
  }
  const distance = contact.depth + COLLISION.separation, shareA = b.fixed ? 1 : b.mass / (a.mass + b.mass), shareB = 1 - shareA;
  a.x -= normal.x * distance * shareA; a.y -= normal.y * distance * shareA;
  if(!b.fixed){b.x += normal.x * distance * shareB; b.y += normal.y * distance * shareB;}
  const baseDamage = energyLost / (2 * COLLISION.energyPerHp);
  const solidDamage=energyLost/COLLISION.energyPerHp*COLLISION.solidDamageMultiplier;
  return { ...contact, energyLost, protectedA, protectedB,
    damageA: !a.geometry&&b.geometry?solidDamage:shipPair?baseDamage*(protectedA?COLLISION.bowDamageMultiplier:1):0,
    damageB: a.geometry&&!b.geometry?solidDamage:shipPair?baseDamage*(protectedB?COLLISION.bowDamageMultiplier:1):0 };
}

export function collisionSubsteps(ships, dt) {
  const speed = ships.filter(s => s.phase === 'sailing').reduce((sum, s) => sum + Math.hypot(s.vx, s.vy) + Math.abs(s.turnRate) * hullGeometry(s).radius, 0);
  return Math.min(256, Math.max(Math.ceil(dt * 120), Math.ceil(speed * dt / COLLISION.maxTravel)));
}
