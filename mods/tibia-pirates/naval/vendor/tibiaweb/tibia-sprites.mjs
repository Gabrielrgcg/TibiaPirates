// TibiaWeb lobby: a JS renderer for the 8.60 Tibia.dat / Tibia.spr (outfits and item icons). Moved here from the
// engineering spike (design/lobby-tech/sprites, P9). Types: tibia-sprites.d.ts. Tests: lobby/test/sprites.test.ts.
//
// Reference: third_party/otclient (opentibiabr @ 53d3a8ac2a)
//   src/client/thingtype.cpp   ThingType::unserialize (attribute list, 8.60 layout), getSpriteIndex
//   src/client/spritemanager.cpp  .spr header (u32 signature, u16 count, u32 offsets), RLE pixels (RGB, no alpha in 8.60)
//   src/client/outfit.cpp      Outfit::getColor (the 133-entry HSI palette: 19 hues x 7 saturation/intensity rows)
//   src/client/creature.cpp    draw: yPattern = addon (bit yPattern-1), layer 1 = colour mask drawn MULTIPLY
//                              (yellow = head, red = body, green = legs, blue = feet), patternX = direction
//   src/client/item.cpp        stack-count patterns (4x2 stackables: 1,2,3,4 / 5-9, 10-24, 25-49, 50+)
//
// Nothing here is a CipSoft asset: the files are read at runtime from the user's own /assets/860/ (rule 1).
// The .dat is fetched whole (~300 KB, parsed sequentially). The .spr (~43 MB) is never fetched whole: one Range
// request for the offset table, then coalesced Range requests for exactly the sprites a draw needs.

export const DIR = Object.freeze({ N: 0, E: 1, S: 2, W: 3 });
const SPRITE = 32;

// ---------------------------------------------------------------- palette (Outfit::getColor)
const HSI_SI_VALUES = 7;
const HSI_H_STEPS = 19;

/** Outfit colour index 0..132 -> [r, g, b] (0..255). Same maths as OTClient (float, truncated). */
export function outfitColor(color) {
  if (!(color >= 0 && color < HSI_H_STEPS * HSI_SI_VALUES)) color = 0;
  let loc1, loc2, loc3;
  if (color % HSI_H_STEPS !== 0) {
    loc1 = (color % HSI_H_STEPS) * 1.0 / 18.0;
    loc2 = 1;
    loc3 = 1;
    switch (Math.floor(color / HSI_H_STEPS)) {
      case 0: loc2 = 0.25; loc3 = 1.0; break;
      case 1: loc2 = 0.25; loc3 = 0.75; break;
      case 2: loc2 = 0.5; loc3 = 0.75; break;
      case 3: loc2 = 0.667; loc3 = 0.75; break;
      case 4: loc2 = 1.0; loc3 = 1.0; break;
      case 5: loc2 = 1.0; loc3 = 0.75; break;
      case 6: loc2 = 1.0; loc3 = 0.5; break;
    }
  } else {
    loc1 = 0;
    loc2 = 0;
    loc3 = 1 - color / HSI_H_STEPS / HSI_SI_VALUES;
  }
  // C++ uses float; Math.fround keeps the truncation identical at the edges.
  loc1 = Math.fround(loc1); loc2 = Math.fround(loc2); loc3 = Math.fround(loc3);
  if (loc3 === 0) return [0, 0, 0];
  if (loc2 === 0) { const v = Math.trunc(loc3 * 255); return [v, v, v]; }
  let r = 0, g = 0, b = 0;
  if (loc1 < 1 / 6) { r = loc3; b = loc3 * (1 - loc2); g = b + (loc3 - b) * 6 * loc1; }
  else if (loc1 < 2 / 6) { g = loc3; b = loc3 * (1 - loc2); r = g - (loc3 - b) * (6 * loc1 - 1); }
  else if (loc1 < 3 / 6) { g = loc3; r = loc3 * (1 - loc2); b = r + (loc3 - r) * (6 * loc1 - 2); }
  else if (loc1 < 4 / 6) { b = loc3; r = loc3 * (1 - loc2); g = b - (loc3 - r) * (6 * loc1 - 3); }
  else if (loc1 < 5 / 6) { b = loc3; g = loc3 * (1 - loc2); r = g + (loc3 - g) * (6 * loc1 - 4); }
  else { r = loc3; g = loc3 * (1 - loc2); b = r - (loc3 - g) * (6 * loc1 - 5); }
  return [Math.trunc(r * 255), Math.trunc(g * 255), Math.trunc(b * 255)];
}

// ---------------------------------------------------------------- stack counts (Item::calculatePatterns)
/** Stack count -> [patternX, patternY] for a 4x2 stackable (gold: 1,2,3,4 / 5+ / 10+ / 25+ / 50+). */
export function stackPattern(count) {
  if (count <= 0) return [0, 0];
  if (count < 5) return [count - 1, 0];
  if (count < 10) return [0, 1];
  if (count < 25) return [1, 1];
  if (count < 50) return [2, 1];
  return [3, 1];
}

// ---------------------------------------------------------------- Tibia.dat (8.60)
// Attributes with a payload in the 8.6-9.86 layout (ThingAttr in src/client/const.h). 255 ends the list.
const ATTR_PAYLOAD = {
  0: 2,   // Ground: speed
  8: 2,   // Writable: max length
  9: 2,   // WritableOnce
  21: 4,  // Light: intensity, colour
  24: 4,  // Displacement: x, y
  25: 2,  // Elevation
  28: 2,  // MinimapColor
  29: 2,  // LensHelp
  32: 2,  // Cloth slot
};
const ATTR_STACKABLE = 5;
const ATTR_ANIMATE_ALWAYS = 27;
const ATTR_DISPLACEMENT = 24;

export const CATEGORY = Object.freeze({ ITEM: 0, CREATURE: 1, EFFECT: 2, MISSILE: 3 });

/** Parses an 8.60 Tibia.dat (ArrayBuffer). Returns { signature, items, outfits, effects, missiles } (Maps by id). */
export function parseDat(buffer, { mapAttributes = false } = {}) {
  const v = new DataView(buffer);
  let p = 0;
  const u8 = () => v.getUint8(p++);
  const u16 = () => { const x = v.getUint16(p, true); p += 2; return x; };
  const u32 = () => { const x = v.getUint32(p, true); p += 4; return x; };
  const signature = u32();
  const counts = [u16(), u16(), u16(), u16()]; // last item id, outfits, effects, missiles
  const firstId = [100, 1, 1, 1];
  const out = [new Map(), new Map(), new Map(), new Map()];
  for (let cat = 0; cat < 4; cat++) {
    for (let id = firstId[cat]; id <= counts[cat]; id++) {
      const t = { id, category: cat, stackable: false, animateAlways: false, displacement: [0, 0] };
      if (mapAttributes) { t.flags = 0; t.elevation = 0; }
      for (let guard = 0; ; guard++) {
        if (guard > 64) throw new Error(`corrupt dat at ${cat}/${id}`);
        const attr = u8();
        if (attr === 255) break;
        if (mapAttributes) { if (attr < 32) t.flags |= 1 << attr; if (attr === 25) t.elevation = v.getUint16(p, true); }
        if (attr === ATTR_STACKABLE) t.stackable = true;
        if (attr === ATTR_ANIMATE_ALWAYS) t.animateAlways = true;
        if (attr === ATTR_DISPLACEMENT) { t.displacement = [v.getUint16(p, true), v.getUint16(p + 2, true)]; }
        p += ATTR_PAYLOAD[attr] || 0;
      }
      t.width = u8();
      t.height = u8();
      t.exactSize = (t.width > 1 || t.height > 1) ? u8() : SPRITE;
      t.layers = u8();
      t.patternX = u8();
      t.patternY = u8();
      t.patternZ = u8(); // 7.55+
      t.phases = u8();
      const n = t.width * t.height * t.layers * t.patternX * t.patternY * t.patternZ * t.phases;
      t.sprites = new Uint16Array(n); // 8.60: u16 sprite ids
      for (let i = 0; i < n; i++) t.sprites[i] = u16();
      out[cat].set(id, t);
    }
  }
  if (p !== buffer.byteLength) throw new Error(`dat parse ended at ${p} of ${buffer.byteLength}`);
  return { signature, items: out[0], outfits: out[1], effects: out[2], missiles: out[3] };
}

/** ThingType::getSpriteIndex (32x32 tiles: w, h are tile offsets from the bottom-right anchor). */
export function spriteIndex(t, w, h, l, x, y, z, a) {
  return ((((((a % t.phases) * t.patternZ + z) * t.patternY + y) * t.patternX + x) * t.layers + l) * t.height + h) * t.width + w;
}

// ---------------------------------------------------------------- Tibia.spr (8.60)
/** RLE sprite -> RGBA 32x32 (Uint8ClampedArray). `bytes` starts at the sprite's offset (colour key first). */
export function decodeSprite(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const size = v.getUint16(3, true);
  const rgba = new Uint8ClampedArray(SPRITE * SPRITE * 4);
  let p = 5;
  const end = 5 + size;
  let px = 0;
  while (p < end && px < SPRITE * SPRITE) {
    px += v.getUint16(p, true); // transparent run
    const colored = v.getUint16(p + 2, true);
    p += 4;
    for (let i = 0; i < colored && px < SPRITE * SPRITE; i++, px++, p += 3) {
      rgba[px * 4] = bytes[p];
      rgba[px * 4 + 1] = bytes[p + 1];
      rgba[px * 4 + 2] = bytes[p + 2];
      rgba[px * 4 + 3] = 255;
    }
  }
  return rgba;
}

/** Merges byte ranges [start, end) whose gap is below `gap` bytes. Input need not be sorted. */
export function coalesce(ranges, gap = 4096) {
  const sorted = ranges.slice().sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r[0] - last[1] <= gap) last[1] = Math.max(last[1], r[1]);
    else out.push([r[0], r[1]]);
  }
  return out;
}

// ---------------------------------------------------------------- sources (HTTP Range, like client patch 0002)
export class RangeFile {
  constructor(url, fetchImpl = globalThis.fetch.bind(globalThis)) {
    this.url = url;
    this.fetch = fetchImpl;
    this.bytesFetched = 0;
    this.requests = 0;
  }
  async range(start, endExclusive) {
    this.requests++;
    const res = await this.fetch(this.url, { headers: { Range: `bytes=${start}-${endExclusive - 1}` }, cache: 'force-cache' });
    if (res.status !== 206 && res.status !== 200) throw new Error(`${this.url}: HTTP ${res.status}`);
    const buf = new Uint8Array(await res.arrayBuffer());
    this.bytesFetched += buf.byteLength;
    if (res.status === 200) return buf.subarray(start, endExclusive); // server ignored Range
    return buf;
  }
  async whole() {
    this.requests++;
    const res = await this.fetch(this.url, { cache: 'force-cache' });
    if (!res.ok) throw new Error(`${this.url}: HTTP ${res.status}`);
    const buf = await res.arrayBuffer();
    this.bytesFetched += buf.byteLength;
    return buf;
  }
}

export class SpriteFile {
  constructor(file) {
    this.file = file;
    this.offsets = null; // Uint32Array, index = sprite id - 1
    this.ends = null;    // upper bound of each sprite's bytes (next larger offset)
    this.cache = new Map(); // id -> RGBA
  }
  async open() {
    const head = await this.file.range(0, 6);
    const v = new DataView(head.buffer, head.byteOffset, 6);
    this.signature = v.getUint32(0, true);
    this.count = v.getUint16(4, true);
    const table = await this.file.range(6, 6 + this.count * 4);
    this.offsets = new Uint32Array(this.count);
    const tv = new DataView(table.buffer, table.byteOffset, table.byteLength);
    for (let i = 0; i < this.count; i++) this.offsets[i] = tv.getUint32(i * 4, true);
    // Upper bound of each sprite = the next larger offset (sprites are laid out back to back in practice).
    const order = Array.from(this.offsets.keys()).filter((i) => this.offsets[i] > 0).sort((a, b) => this.offsets[a] - this.offsets[b]);
    this.ends = new Uint32Array(this.count);
    const maxLen = 5 + SPRITE * SPRITE * 3 + 2048;
    for (let k = 0; k < order.length; k++) {
      const i = order[k];
      const next = k + 1 < order.length ? this.offsets[order[k + 1]] : this.offsets[i] + maxLen;
      this.ends[i] = Math.min(next, this.offsets[i] + maxLen);
    }
    return this;
  }
  /** Loads every sprite id in `ids` not cached yet, in as few Range requests as possible. */
  async load(ids) {
    const want = [...new Set(ids)].filter((id) => id > 0 && id <= this.count && !this.cache.has(id) && this.offsets[id - 1] > 0);
    if (!want.length) return;
    const spans = want.map((id) => [this.offsets[id - 1], this.ends[id - 1]]);
    for (const [s, e] of coalesce(spans)) {
      const bytes = await this.file.range(s, e);
      for (const id of want) {
        const o = this.offsets[id - 1];
        if (o >= s && o < e) this.cache.set(id, decodeSprite(bytes.subarray(o - s)));
      }
    }
  }
  get(id) { return this.cache.get(id) || null; }
}

// ---------------------------------------------------------------- drawing
const MASKS = [
  { key: [255, 255, 0], part: 'head' },
  { key: [255, 0, 0], part: 'body' },
  { key: [0, 255, 0], part: 'legs' },
  { key: [0, 0, 255], part: 'feet' },
];

/** Blits one thing frame (all tiles of one layer) into an RGBA buffer of (W*32)x(H*32), multiply-masked if asked. */
export function compose(dst, dstW, t, sprites, { layer, x, y, z, a, colors }) {
  for (let h = 0; h < t.height; h++) {
    for (let w = 0; w < t.width; w++) {
      const base = sprites.get(t.sprites[spriteIndex(t, w, h, 0, x, y, z, a)]);
      if (!base) continue;
      const mask = layer && t.layers > 1 ? sprites.get(t.sprites[spriteIndex(t, w, h, 1, x, y, z, a)]) : null;
      // tile (w, h) extends left/up from the bottom-right anchor tile
      const ox = (t.width - 1 - w) * SPRITE;
      const oy = (t.height - 1 - h) * SPRITE;
      for (let py = 0; py < SPRITE; py++) {
        for (let pxl = 0; pxl < SPRITE; pxl++) {
          const si = (py * SPRITE + pxl) * 4;
          if (base[si + 3] === 0) continue;
          let r = base[si], g = base[si + 1], b = base[si + 2];
          if (mask && mask[si + 3]) {
            for (const m of MASKS) {
              if (mask[si] === m.key[0] && mask[si + 1] === m.key[1] && mask[si + 2] === m.key[2]) {
                const c = colors[m.part];
                r = (r * c[0] / 255) | 0; g = (g * c[1] / 255) | 0; b = (b * c[2] / 255) | 0;
                break;
              }
            }
          }
          const di = ((oy + py) * dstW + ox + pxl) * 4;
          dst[di] = r; dst[di + 1] = g; dst[di + 2] = b; dst[di + 3] = 255;
        }
      }
    }
  }
}

function spriteIdsFor(t, frames) {
  const ids = [];
  for (const f of frames) {
    for (let h = 0; h < t.height; h++) for (let w = 0; w < t.width; w++) {
      for (let l = 0; l < t.layers; l++) ids.push(t.sprites[spriteIndex(t, w, h, l, f.x, f.y, f.z, f.a)]);
    }
  }
  return ids;
}

export class TibiaSprites {
  /** base: URL prefix of Tibia.dat / Tibia.spr, e.g. '/assets/860/'. */
  constructor(base = '/assets/860/', fetchImpl, { mapAttributes = false } = {}) {
    this.mapAttributes = mapAttributes;
    this.datFile = new RangeFile(base + 'Tibia.dat', fetchImpl);
    this.sprFile = new RangeFile(base + 'Tibia.spr', fetchImpl);
    this.dat = null;
    this.spr = null;
  }
  /** For tests: use an already parsed dat and an opened SpriteFile. */
  static from(dat, spr) { const ts = Object.create(TibiaSprites.prototype); ts.dat = dat; ts.spr = spr; return ts; }
  async open() {
    const [datBuf, spr] = await Promise.all([this.datFile.whole(), new SpriteFile(this.sprFile).open()]);
    this.dat = parseDat(datBuf, {mapAttributes: this.mapAttributes});
    this.spr = spr;
    return this;
  }
  stats() {
    return {
      bytes: this.datFile.bytesFetched + this.sprFile.bytesFetched,
      datBytes: this.datFile.bytesFetched,
      sprBytes: this.sprFile.bytesFetched,
      requests: this.datFile.requests + this.sprFile.requests,
      spritesCached: this.spr ? this.spr.cache.size : 0,
    };
  }
  outfitType(looktype) {
    const t = this.dat.outfits.get(looktype);
    if (!t) throw new Error(`no outfit ${looktype}`);
    return t;
  }
  /** Walk frame count (phases minus the standing phase; 0 for a static outfit). */
  walkFrames(looktype) { return Math.max(0, this.outfitType(looktype).phases - 1); }

  /** Preloads every direction and phase of an outfit (all addon rows), one or two Range requests. */
  async preloadOutfit(looktype) {
    const t = this.outfitType(looktype);
    const frames = [];
    for (let a = 0; a < t.phases; a++) for (let y = 0; y < t.patternY; y++) for (let x = 0; x < t.patternX; x++) frames.push({ x, y, z: 0, a });
    await this.spr.load(spriteIdsFor(t, frames));
  }

  /**
   * Outfit -> ImageData of (width*32)x(height*32).
   * o = { looktype, head, body, legs, feet (0..132), addons (bit 1 = first, bit 2 = second), dir (DIR.*), phase }
   * phase 0 = standing; walking cycles 1..walkFrames (Creature::getCurrentAnimationPhase).
   */
  async outfit(o) {
    const { px, W, H } = await this.outfitPixels(o);
    return new ImageData(px, W, H);
  }

  /** Same as outfit() but returns raw RGBA { px, W, H } (no DOM; used by the node tests). */
  async outfitPixels(o) {
    const t = this.outfitType(o.looktype);
    const x = Math.min(o.dir ?? DIR.S, t.patternX - 1);
    const a = (o.phase ?? 0) % t.phases;
    const rows = [0];
    for (let y = 1; y < t.patternY; y++) if ((o.addons ?? 0) & (1 << (y - 1))) rows.push(y);
    await this.spr.load(spriteIdsFor(t, rows.map((y) => ({ x, y, z: 0, a }))));
    const W = t.width * SPRITE, H = t.height * SPRITE;
    const px = new Uint8ClampedArray(W * H * 4);
    const colors = { head: outfitColor(o.head ?? 0), body: outfitColor(o.body ?? 0), legs: outfitColor(o.legs ?? 0), feet: outfitColor(o.feet ?? 0) };
    for (const y of rows) compose(px, W, t, this.spr, { layer: 1, x, y, z: 0, a, colors });
    return { px, W, H };
  }

  /** Item icon by CLIENT id (server ids differ in 8.60: rapier 2384 -> 3272). count picks the stack sprite. */
  async item(clientId, { count = 1, phase = 0 } = {}) {
    const t = this.dat.items.get(clientId);
    if (!t) throw new Error(`no item ${clientId}`);
    let [x, y] = [0, 0];
    if (t.stackable && t.patternX === 4 && t.patternY === 2) [x, y] = stackPattern(count);
    const a = phase % t.phases;
    await this.spr.load(spriteIdsFor(t, [{ x, y, z: 0, a }]));
    const W = t.width * SPRITE, H = t.height * SPRITE;
    const px = new Uint8ClampedArray(W * H * 4);
    compose(px, W, t, this.spr, { layer: 0, x, y, z: 0, a, colors: null });
    return new ImageData(px, W, H);
  }
}

/** Draws ImageData at an integer scale with no smoothing (pixel art). */
export function paint(canvas, image, scale = 3) {
  const src = new OffscreenCanvas(image.width, image.height);
  src.getContext('2d').putImageData(image, 0, 0);
  canvas.width = image.width * scale;
  canvas.height = image.height * scale;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
}

/** Crops an ImageData to its opaque bounding box (the prototype's `trim: true`). Returns {image, x, y}. */
export function trim(image) {
  const { width: W, height: H, data } = image;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (data[(y * W + x) * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return { image, x: 0, y: 0 };
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) out.set(data.subarray(((y0 + y) * W + x0) * 4, ((y0 + y) * W + x0 + w) * 4), y * w * 4);
  return { image: new ImageData(out, w, h), x: x0, y: y0 };
}
