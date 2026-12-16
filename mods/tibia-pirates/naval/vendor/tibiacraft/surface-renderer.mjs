// Imported from TibiaCraft e6e4e7001ed186d4346901b09e3819b765f55280; see provenance.json and LICENSE.
/**
 * Port of LigAse Surface Creator's analytic primitive renderer (surface.lua).
 * Copyright (c) 2026 Gabriel. MIT license: public/licenses/ligase-MIT.txt.
 * Coordinates and colors match its JSON recipes; angles are never snapped to frames.
 */
























const dot = (a        , b        ) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const rotate = (r        , p        )         => [
  r[0][0] * p[0] + r[1][0] * p[1] + r[2][0] * p[2],
  r[0][1] * p[0] + r[1][1] * p[1] + r[2][1] * p[2],
  r[0][2] * p[0] + r[1][2] * p[1] + r[2][2] * p[2],
];
const unit = (p        )         => { const inverse = 1 / Math.sqrt(dot(p, p)); return [p[0] * inverse, p[1] * inverse, p[2] * inverse]; };
export const normalizeSurfaceAngle = (angle        )         => { const value = angle % 360; return value < 0 ? value + 360 : value === 0 ? 0 : value; };
const rotation = (rx        , ry        , rz        )         => {
  const radians = Math.PI / 180;
  const ax = normalizeSurfaceAngle(rx) * radians, ay = normalizeSurfaceAngle(ry) * radians, az = normalizeSurfaceAngle(rz) * radians;
  const cx = Math.cos(ax), sx = Math.sin(ax), cy = Math.cos(ay), sy = Math.sin(ay), cz = Math.cos(az), sz = Math.sin(az);
  return [[cz * cy, sz * cy, -sy], [cz * sy * sx - sz * cx, sz * sy * sx + cz * cx, cy * sx], [cz * sy * cx + sz * sx, sz * sy * cx - cz * sx, cy * cx]];
};
const cameraFor = (name                          ) => {
  const u         = name === "Isometric" ? [.866025403784, -.866025403784, 0] : name === "Front" ? [1, 0, 0] : [1, 0, -.5];
  const v         = name === "Isometric" ? [.5, .5, -1] : name === "Front" ? [0, 0, -1] : [0, -1, -.5];
  const sign = name === "Isometric" ? 1 : -1;
  const w = unit([(u[1] * v[2] - u[2] * v[1]) * sign, (u[2] * v[0] - u[0] * v[2]) * sign, (u[0] * v[1] - u[1] * v[0]) * sign]);
  const aa = dot(u, u), bb = dot(v, v), ab = dot(u, v), det = aa * bb - ab * ab;
  const du = u.map((value, i) => (value * bb - v[i]  * ab) * (1 / det))          ;
  const dv = v.map((value, i) => (value * aa - u[i]  * ab) * (1 / det))          ;
  return { u, v, w, du, dv };
};
const light = unit([-.6, -.8, 1.5]);













export function compileSurfaceModel(model              )                       {
  if (![model.width, model.height].every(size => Number.isInteger(size) && size > 0 && size <= 512)
      || model.scene.version !== 1 || !model.scene.parts.length || model.scene.parts.length > 128) throw Error("Invalid Surface Creator model.");
  const o = model.options;
  if (!["Tibia oblique", "Isometric", "Front"].includes(o.camera) || !["X", "Y", "Z"].includes(o.axis)
      || ![o.rx, o.ry, o.rz, o.x, o.y, o.scale, o.shade].every(Number.isFinite)
      || o.scale < .125 || o.scale > 8 || o.shade < 0 || o.shade > 100 || typeof o.outline !== "boolean"
      || o.lightBands !== undefined && o.lightBands !== 8) throw Error("Invalid Surface Creator camera.");
  const parts = model.scene.parts.map(part => {
    if (!["Cube", "Sphere"].includes(part.kind) || ![part.x, part.y, part.z, part.rx, part.ry, part.rz, part.sx, part.sy, part.sz].every(value => Number.isFinite(value) && Math.abs(value) <= 1024)
        || [part.sx, part.sy, part.sz].some(size => size < .25) || !Number.isInteger(part.color) || part.color < 0 || part.color > 0xffffffff || part.color >>> 24 !== 255) throw Error("Invalid Surface Creator primitive.");
    return { part, rotation: rotation(part.rx, part.ry, part.rz), center: [part.x, part.y, part.z]          , half: [part.sx / 2, part.sy / 2, part.sz / 2]           };
  });
  return { model, camera: cameraFor(o.camera), parts };
}

/** Analytic rays resolve overlapping solids per pixel, without tessellating curved parts. */
export function renderSurfaceModel(compiled                      , angleDegrees        , reuse                )                {
  if (!Number.isFinite(angleDegrees)) throw Error("Surface heading must be finite.");
  const { model, camera } = compiled, { width, height, options: o } = model;
  const output                = reuse?.width === width && reuse.height === height ? reuse : {
    width, height, pixels: new Uint8ClampedArray(width * height * 4), depths: new Float64Array(width * height), ids: new Uint16Array(width * height), clipped: false,
  };
  const { pixels, depths, ids } = output;
  pixels.fill(0); depths.fill(-Infinity); ids.fill(0); output.clipped = false;
  const group = rotation(o.rx + (o.axis === "X" ? angleDegrees : 0), o.ry + (o.axis === "Y" ? angleDegrees : 0), o.rz + (o.axis === "Z" ? angleDegrees : 0));
  for (let index = 0; index < compiled.parts.length; index++) {
    const source = compiled.parts[index] , { part, half: h } = source;
    const center = rotate(group, source.center), r = source.rotation.map(axis => rotate(group, axis))          ;
    const sphere = part.kind === "Sphere";
    let ex = 0, ey = 0;
    for (let axis = 0; axis < 3; axis++) {
      const x = dot(camera.u, r[axis] ) * h[axis] , y = dot(camera.v, r[axis] ) * h[axis] ;
      ex += sphere ? x * x : Math.abs(x); ey += sphere ? y * y : Math.abs(y);
    }
    ex = (sphere ? Math.sqrt(ex) : ex) * o.scale; ey = (sphere ? Math.sqrt(ey) : ey) * o.scale;
    const cx = o.x + o.scale * dot(camera.u, center), cy = o.y + o.scale * dot(camera.v, center);
    const x0 = Math.floor(cx - ex), y0 = Math.floor(cy - ey), x1 = Math.ceil(cx + ex) - 1, y1 = Math.ceil(cy + ey) - 1;
    output.clipped ||= x0 < 0 || y0 < 0 || x1 >= width || y1 >= height;
    const dx = dot(r[0], camera.w), dy = dot(r[1], camera.w), dz = dot(r[2], camera.w);
    const hx = h[0], hy = h[1], hz = h[2], hx2 = hx * hx, hy2 = hy * hy, hz2 = hz * hz;
    const sdx = dx / hx, sdy = dy / hy, sdz = dz / hz, quadratic = sdx * sdx + sdy * sdy + sdz * sdz;
    for (let y = Math.max(0, y0); y <= Math.min(height - 1, y1); y++) {
      const sy = (y + .5 - o.y) / o.scale;
      for (let x = Math.max(0, x0); x <= Math.min(width - 1, x1); x++) {
        const sx = (x + .5 - o.x) / o.scale;
        const px = camera.du[0] * sx + camera.dv[0] * sy - center[0];
        const py = camera.du[1] * sx + camera.dv[1] * sy - center[1];
        const pz = camera.du[2] * sx + camera.dv[2] * sy - center[2];
        const qx = r[0][0] * px + r[0][1] * py + r[0][2] * pz;
        const qy = r[1][0] * px + r[1][1] * py + r[1][2] * pz;
        const qz = r[2][0] * px + r[2][1] * py + r[2][2] * pz;
        let t        , nx = 0, ny = 0, nz = 0;
        if (sphere) {
          const ax = qx / hx, ay = qy / hy, az = qz / hz;
          const b = ax * sdx + ay * sdy + az * sdz, c = ax * ax + ay * ay + az * az - 1;
          const disc = b * b - quadratic * c;
          if (disc < 0) continue;
          t = (-b + Math.sqrt(Math.max(0, disc))) / quadratic;
          if (t <= depths[y * width + x]  + 1e-7) continue;
          nx = (qx + dx * t) / hx2; ny = (qy + dy * t) / hy2; nz = (qz + dz * t) / hz2;
          const inverse = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
          nx *= inverse; ny *= inverse; nz *= inverse;
        } else {
          let lo = -Infinity, hi = Infinity, axis = -1, sign = 1, missed = false;
          // Scalar slab intersections avoid allocating vectors in the pixel loop.
          for (let a = 0; a < 3; a++) {
            const d = a === 0 ? dx : a === 1 ? dy : dz, q = a === 0 ? qx : a === 1 ? qy : qz, half = h[a] ;
            if (Math.abs(d) < 1e-10) { if (Math.abs(q) > half) { missed = true; break; } }
            else {
              let near = (-half - q) / d, far = (half - q) / d;
              let side = 1;
              if (near > far) { const swap = near; near = far; far = swap; side = -1; }
              lo = Math.max(lo, near);
              if (far < hi) { hi = far; axis = a; sign = side; }
              if (lo > hi) { missed = true; break; }
            }
          }
          if (missed || axis === -1 || hi <= depths[y * width + x]  + 1e-7) continue;
          t = hi; nx = axis === 0 ? sign : 0; ny = axis === 1 ? sign : 0; nz = axis === 2 ? sign : 0;
        }
        const worldNX = r[0][0] * nx + r[1][0] * ny + r[2][0] * nz;
        const worldNY = r[0][1] * nx + r[1][1] * ny + r[2][1] * nz;
        const worldNZ = r[0][2] * nx + r[1][2] * ny + r[2][2] * nz;
        const diffuse = Math.max(0, worldNX * light[0] + worldNY * light[1] + worldNZ * light[2]);
        let intensity = 1 - o.shade / 100 * (1 - (o.lightBands === 8 ? Math.floor(diffuse * 7 + .5) / 7 : diffuse));
        if (o.lightBands !== 8) intensity = Math.floor(intensity * 5 + .5) / 5;
        const key = y * width + x, offset = key * 4;
        pixels[offset] = Math.floor((part.color & 255) * intensity + .5);
        pixels[offset + 1] = Math.floor((part.color >>> 8 & 255) * intensity + .5);
        pixels[offset + 2] = Math.floor((part.color >>> 16 & 255) * intensity + .5); pixels[offset + 3] = 255;
        depths[key] = t; ids[key] = index + 1;
      }
    }
  }
  if (o.outline) for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const key = y * width + x;
    if (ids[key] && (x === 0 || x === width - 1 || y === 0 || y === height - 1 || !ids[key - 1] || !ids[key + 1] || !ids[key - width] || !ids[key + width])) {
      pixels[key * 4] = 35; pixels[key * 4 + 1] = 29; pixels[key * 4 + 2] = 37;
    }
  }
  return output;
}
