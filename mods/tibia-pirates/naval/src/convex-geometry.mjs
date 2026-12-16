const cross = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
export const dot = (a, b) => a.x * b.x + a.y * b.y;
export function convexHull(points) {
  const sorted = [...new Map(points.map(p => [`${p.x}:${p.y}`, p])).values()].sort((a, b) => a.x - b.x || a.y - b.y);
  if (sorted.length < 3) return sorted;
  const half = values => {
    const result = [];
    for (const p of values) {
      while (result.length > 1 && cross(result.at(-2), result.at(-1), p) <= 1e-10) result.pop();
      result.push(p);
    }
    return result.slice(0, -1);
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}
export function transformPolygon(points, pose, scale = 1) {
  const c = Math.cos(pose.heading), s = Math.sin(pose.heading);
  return points.map(p => ({ x: pose.x + (p.x * c - p.y * s) * scale, y: pose.y + (p.x * s + p.y * c) * scale }));
}
export function polygonAxes(points) {
  return points.map((p, i) => {
    const q = points[(i + 1) % points.length], dx = q.x - p.x, dy = q.y - p.y, length = Math.hypot(dx, dy);
    return { x: -dy / length, y: dx / length };
  });
}
export function projectPolygon(points, axis) {
  let low = Infinity, high = -Infinity;
  for (const p of points) { const d = dot(p, axis); low = Math.min(low, d); high = Math.max(high, d); }
  return { low, high };
}
export function polygonContact(a, b, axes = [...polygonAxes(a), ...polygonAxes(b)]) {
  let depth = Infinity, normal;
  for (const axis of axes) {
    const pa = projectPolygon(a, axis), pb = projectPolygon(b, axis);
    const positive = pa.high - pb.low, negative = pb.high - pa.low;
    if (positive <= 1e-8 || negative <= 1e-8) return null;
    const distance = Math.min(positive, negative);
    if (distance < depth) { depth = distance; normal = positive <= negative ? axis : { x: -axis.x, y: -axis.y }; }
  }
  return { depth, normal };
}
// Exact translation interval where two convex components intersect. Used to
// separate a compound hull without ejecting only one of its overlapping cells.
export function translationAxes(a, b, axes) {
  return axes.map(axis => {
    const pa = projectPolygon(a, axis), pb = projectPolygon(b, axis);
    return { axis, min: pa.low - pb.high, max: pa.high - pb.low,
      separated: pa.high <= pb.low + 1e-8 || pb.high <= pa.low + 1e-8 };
  });
}
export function intersectionInterval(direction, projections) {
  let low = -Infinity, high = Infinity;
  for (const { axis, min, max, separated } of projections) {
    const speed = dot(direction, axis);
    if (Math.abs(speed) < 1e-10) {
      if (separated) return null;
    } else {
      const x = min / speed, y = max / speed;
      low = Math.max(low, Math.min(x, y)); high = Math.min(high, Math.max(x, y));
      if (low >= high) return null;
    }
  }
  return { low, high };
}
export function contactPoint(a, b, normal) {
  // A 1 cm contact manifold joins effectively flat gunwales despite tiny
  // authored timber offsets. This changes the impulse arm, never the hull bounds.
  const supportA = projectPolygon(a, normal).high, supportB = projectPolygon(b, normal).low;
  const tangent = { x: -normal.y, y: normal.x };
  const edgeA = projectPolygon(a.filter(p => supportA - dot(p, normal) <= .01), tangent);
  const edgeB = projectPolygon(b.filter(p => dot(p, normal) - supportB <= .01), tangent);
  const low = Math.max(edgeA.low, edgeB.low), high = Math.min(edgeA.high, edgeB.high);
  if (low <= high + 1e-8) {
    const along = (low + high) / 2, across = (supportA + supportB) / 2;
    return { x: normal.x * across + tangent.x * along, y: normal.y * across + tangent.y * along };
  }
  let clipped = a;
  for (let i = 0; i < b.length && clipped.length; i++) {
    const p = b[i], q = b[(i + 1) % b.length], input = clipped; clipped = [];
    for (let j = 0; j < input.length; j++) {
      const start = input[j], end = input[(j + 1) % input.length];
      const ds = cross(p, q, start), de = cross(p, q, end), inside = ds >= -1e-9;
      if (inside) clipped.push(start);
      if (inside !== (de >= -1e-9)) {
        const t = ds / (ds - de);
        clipped.push({ x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t });
      }
    }
  }
  const origin = clipped[0];
  let area = 0, x = 0, y = 0;
  for (let i = 0; i < clipped.length; i++) {
    const a = { x: clipped[i].x - origin.x, y: clipped[i].y - origin.y }, next = clipped[(i + 1) % clipped.length];
    const b = { x: next.x - origin.x, y: next.y - origin.y }, weight = a.x * b.y - b.x * a.y;
    area += weight; x += (a.x + b.x) * weight; y += (a.y + b.y) * weight;
  }
  if (Math.abs(area) > 1e-16) return { x: origin.x + x / (3 * area), y: origin.y + y / (3 * area) };
  return { x: clipped.reduce((v, p) => v + p.x, 0) / clipped.length, y: clipped.reduce((v, p) => v + p.y, 0) / clipped.length };
}
