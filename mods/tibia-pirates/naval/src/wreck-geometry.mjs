import { createCaravelBlueprint, worldToLocal } from './naval-core.mjs';
import { sailAppearance } from './sail-rigging.mjs';
import { hardwareAnchorMount, seabedLevel } from './ship-hardware.mjs';
import { ANCHOR_EYE_HEIGHT } from '../vendor/tibiacraft/ship-anchors.mjs';
import { rotateWreckPoint } from './sinking.mjs';
import { damageVariant, brokenRoles } from './damage-visuals.mjs';

const radians = Math.PI / 180;
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const cubeFaces = [
  [[1, 0, 0], [[1,-1,-1],[1,1,-1],[1,1,1],[1,-1,1]]],
  [[-1, 0, 0], [[-1,1,-1],[-1,-1,-1],[-1,-1,1],[-1,1,1]]],
  [[0, 1, 0], [[1,1,-1],[-1,1,-1],[-1,1,1],[1,1,1]]],
  [[0, -1, 0], [[-1,-1,-1],[1,-1,-1],[1,-1,1],[-1,-1,1]]],
  [[0, 0, 1], [[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]]],
  [[0, 0, -1], [[-1,1,-1],[1,1,-1],[1,-1,-1],[-1,-1,-1]]],
];

/** Original recipe solids, not a flattened screenshot. One cached mesh for the complete fitted ship. */
export function compileWreckGeometry(ship, models, selectedPieces = null, { radialSegments = 16, sphereRings = 8, sphereSegments = 12 } = {}) {
  const vertices = [], support = new Map(), pieces = selectedPieces ?? createCaravelBlueprint(ship), kinds = [];
  function primitive(part, transform, transformNormal, shade = .35) {
    const partPose = { roll: part.rx * radians, pitch: part.ry * radians, yaw: part.rz * radians };
    const colour = [part.color & 255, part.color >>> 8 & 255, part.color >>> 16 & 255].map(n => n / 255);
    const vertex = (p, n) => {
      const scaled = { x: p[0] * part.sx / 2, y: p[1] * part.sy / 2, z: p[2] * part.sz / 2 };
      const point = transform(add(rotateWreckPoint(scaled, partPose), part));
      const normal = transformNormal(rotateWreckPoint({ x: n[0], y: n[1], z: n[2] }, partPose));
      vertices.push(point.x, point.y, point.z, normal.x, normal.y, normal.z, ...colour, shade);
      const key = `${point.x.toFixed(5)}:${point.y.toFixed(5)}:${point.z.toFixed(5)}`;
      if (!support.has(key)) support.set(key, point);
    };
    if (part.kind === 'Cylinder') {
      for (let step = 0; step < radialSegments; step++) {
        const a = step * Math.PI * 2 / radialSegments, b = (step + 1) * Math.PI * 2 / radialSegments;
        const lower = [[Math.cos(a),Math.sin(a),-1],[Math.cos(b),Math.sin(b),-1]], upper = lower.map(p => [p[0],p[1],1]);
        for (const p of [lower[0],lower[1],upper[1],lower[0],upper[1],upper[0]]) {
          const n = [p[0]/part.sx,p[1]/part.sy,0], length = Math.hypot(...n); vertex(p,n.map(v => v/length));
        }
        for (const z of [-1,1]) for (const p of [[0,0,z],[Math.cos(a),Math.sin(a),z],[Math.cos(b),Math.sin(b),z]]) vertex(p,[0,0,z]);
      }
    } else if (part.kind !== 'Sphere') {
      for (const [normal, points] of cubeFaces) for (const i of [0, 1, 2, 0, 2, 3]) vertex(points[i], normal);
    } else {
      const spherePoint = (u, v) => [Math.cos(v) * Math.cos(u), Math.cos(v) * Math.sin(u), Math.sin(v)];
      for (let lat = 0; lat < sphereRings; lat++) for (let lon = 0; lon < sphereSegments; lon++) {
        const a = spherePoint(lon * Math.PI * 2 / sphereSegments, -Math.PI / 2 + lat * Math.PI / sphereRings);
        const b = spherePoint((lon + 1) * Math.PI * 2 / sphereSegments, -Math.PI / 2 + lat * Math.PI / sphereRings);
        const c = spherePoint((lon + 1) * Math.PI * 2 / sphereSegments, -Math.PI / 2 + (lat + 1) * Math.PI / sphereRings);
        const d = spherePoint(lon * Math.PI * 2 / sphereSegments, -Math.PI / 2 + (lat + 1) * Math.PI / sphereRings);
        for (const p of [a, b, c, a, c, d]) {
          const n = [p[0] / part.sx, p[1] / part.sy, p[2] / part.sz], length = Math.hypot(...n);
          vertex(p, n.map(value => value / length));
        }
      }
    }
  }
  function model(kind, piece, yaw) {
    const original = models.get(kind)?.model;
    const recipe = damageVariant(kind, brokenRoles(ship, piece)) ?? original; if (!recipe) return;
    kinds.push(kind);
    const o = recipe.options, pose = { roll: o.rx * radians, pitch: o.ry * radians, yaw: o.rz * radians + yaw };
    const rotate = p => rotateWreckPoint(p, pose);
    const transform = p => { p = rotate(p); return { x: piece.x + p.x * o.scale / 32, y: piece.y + p.y * o.scale / 32, z: piece.z + p.z * o.scale / 32 }; };
    for (const part of recipe.scene.parts) primitive(part, transform, rotate, o.shade / 100);
  }
  for (const piece of pieces) {
    if (piece.kind === 'deck') {
      const bright = (piece.x * 13 + piece.y * 7) % 3, colour = bright === 0 ? [158,117,73] : bright === 1 ? [166,123,78] : [149,107,67];
      const bottom = piece.z > .9 ? .85 : 0;
      primitive({ kind: 'Cube', x: piece.x, y: piece.y, z: (piece.z + bottom) / 2, sx: 1, sy: 1, sz: piece.z - bottom, rx: 0, ry: 0, rz: 0,
        color: (255 << 24 | colour[2] << 16 | colour[1] << 8 | colour[0]) >>> 0 }, p => p, n => n);
      // Preserve the procedural sailing deck's plank seams as real surfaces during the tilt.
      const seam = (x, y, sx, sy) => primitive({ kind: 'Cube', x, y, z: piece.z + .002, sx, sy, sz: .004,
        rx: 0, ry: 0, rz: 0, color: 0xff223d55 }, p => p, n => n);
      for (const y of [-.49, -.17, .17, .49]) seam(piece.x, piece.y + y, .98, .012);
      for (const x of [-.49, .49]) seam(piece.x + x, piece.y, .012, .98);
      continue;
    }
    let kind = piece.kind, yaw = piece.rotation * radians;
    if (kind.startsWith('mast') || kind.startsWith('lateen') || kind.startsWith('sail-')) { const sail = sailAppearance(ship, piece.objectId); kind = sail.kind; yaw += sail.trim; }
    const weapon = [...ship.cannons, ...(ship.harpoons ?? [])].find(w => w.id === piece.objectId);
    if (weapon) yaw += weapon.yaw;
    if (kind === 'rudder') yaw += ship.rudderAngle ?? 0;
    model(kind, piece, yaw);
  }
  for (const fitting of ship.fittings.anchors) {
    const mount = hardwareAnchorMount(ship, fitting.id), local = worldToLocal(ship, mount);
    model('anchor-body', { ...local, z: mount.z - ANCHOR_EYE_HEIGHT }, fitting.rotation * radians);
  }
  return { vertices: new Float32Array(vertices), support: new Float32Array([...support.values()].flatMap(p => [p.x, p.y, p.z])), kinds };
}

export function wreckRotation(ship, pose) {
  return [rotateWreckPoint({ x: 1, y: 0, z: 0 }, { ...pose, yaw: pose.yaw + ship.heading }),
    rotateWreckPoint({ x: 0, y: 1, z: 0 }, { ...pose, yaw: pose.yaw + ship.heading }),
    rotateWreckPoint({ x: 0, y: 0, z: 1 }, { ...pose, yaw: pose.yaw + ship.heading })];
}

/** Solve the lowest contact against the same deterministic terrain used by physical anchors. */
export function wreckPlacement(geometry, ship, pose, seed = 860) {
  const [a, b, c] = wreckRotation(ship, pose), x = ship.x + pose.driftX, y = ship.y + pose.driftY;
  let floor = -Infinity;
  for (let i = 0; i < geometry.support.length; i += 3) {
    const px = geometry.support[i], py = geometry.support[i + 1], pz = geometry.support[i + 2];
    const wx = x + a.x * px + b.x * py + c.x * pz, wy = y + a.y * px + b.y * py + c.y * pz;
    const z = a.z * px + b.z * py + c.z * pz;
    floor = Math.max(floor, seabedLevel({ x: wx, y: wy }, seed) - z);
  }
  const z = Math.max(pose.sink, floor);
  return { x, y, z, clearance: z - floor, rotation: [a.x,a.y,a.z,b.x,b.y,b.z,c.x,c.y,c.z] };
}
