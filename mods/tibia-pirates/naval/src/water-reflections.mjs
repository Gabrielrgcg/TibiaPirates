import { WATER_PRESET } from './water-config.mjs';
export const REFLECTIONS = Object.freeze(WATER_PRESET.reflections);
export const reflectionBright = (a, b, threshold = REFLECTIONS.threshold) => a * b > threshold;
const wrap = (n, size) => ((n % size) + size) % size;
export function renderReflectionMask(noise, view, pixels, settings = REFLECTIONS) {
  const { width, height, camera, unit, time } = view, u = unit * camera.zoom;
  pixels ??= new Uint8ClampedArray(width * height * 4);
  const color = settings.color ?? '#ffffff';
  const red = parseInt(color.slice(1, 3), 16), green = parseInt(color.slice(3, 5), 16), blue = parseInt(color.slice(5, 7), 16);
  const softness = settings.softness ?? 0, lower = settings.threshold - softness;
  const enabled = settings.enabled !== false && settings.layers.some(layer => layer.enabled !== false);
  // Transform the same noise image twice. Counterflow stays independent of the common sea current;
  // differently rotated/scaled bright regions cross, forming and breaking highlights in place.
  const layers = settings.layers.map(layer => {
    const c = Math.cos(layer.rotation ?? 0), s = Math.sin(layer.rotation ?? 0);
    const sx = noise.width / (layer.metres * (layer.stretch?.x ?? 1)), sy = noise.height / (layer.metres * (layer.stretch?.y ?? 1));
    return { enabled: layer.enabled !== false, xx: c*sx, xy: s*sx, yx: -s*sy, yy: c*sy,
      ox: layer.offset.x*noise.width-time*(layer.velocity.x*c+layer.velocity.y*s)*sx,
      oy: layer.offset.y*noise.height-time*(-layer.velocity.x*s+layer.velocity.y*c)*sy };
  });
  const sample = (x, y, layer) => {
    if (!layer.enabled) return 1;
    const fx = x*layer.xx+y*layer.xy+layer.ox, fy = x*layer.yx+y*layer.yy+layer.oy;
    const ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
    const x0 = wrap(ix, noise.width), x1 = wrap(ix + 1, noise.width), y0 = wrap(iy, noise.height) * noise.width, y1 = wrap(iy + 1, noise.height) * noise.width;
    const a = noise.values[y0+x0]*(1-tx)+noise.values[y0+x1]*tx, b = noise.values[y1+x0]*(1-tx)+noise.values[y1+x1]*tx;
    return a*(1-ty)+b*ty;
  };
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i += 4) {
    const wx = camera.x + (x - width / 2) / u, wy = camera.y - (y - height * .53 - camera.offsetY) / u;
    const product = sample(wx, wy, layers[0]) * sample(wx, wy, layers[1]);
    const t = softness > 0 ? Math.min(1, Math.max(0, (product - lower) / (2 * softness))) : product > settings.threshold ? 1 : 0;
    const alpha = softness > 0 ? t * t * (3 - 2 * t) : t;
    pixels[i] = red; pixels[i + 1] = green; pixels[i + 2] = blue; pixels[i + 3] = enabled ? alpha * 255 : 0;
  }
  return pixels;
}
