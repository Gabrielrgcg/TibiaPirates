/** Minimal PNG writer (8-bit RGB/RGBA, no interlace) and a flat-colour layout preview. No sprites. */
import { deflateSync } from "node:zlib";

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of b) c = CRC_TABLE[(c ^ x) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "latin1");
  Buffer.from(data).copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

export function encodePng(width: number, height: number, rgb: Uint8Array, { alpha = false, adaptive = false } = {}): Uint8Array {
  const channels = alpha ? 4 : 3;
  if (rgb.length !== width * height * channels) throw new Error("rgb buffer size mismatch");
  const raw = Buffer.alloc(height * (1 + width * channels));
  for (let y = 0; y < height; y++) {
    const stride = width * channels, start = y * stride, target = y * (stride + 1);
    let filter = 0;
    if (adaptive) {
      const scores = [0, 0, 0];
      for (let x = 0; x < stride; x++) {
        const value = rgb[start + x]!, left = x >= channels ? rgb[start + x - channels]! : 0, up = y ? rgb[start + x - stride]! : 0;
        const sub = (value - left) & 255, above = (value - up) & 255;
        scores[0]! += Math.min(value, 256 - value);
        scores[1]! += Math.min(sub, 256 - sub);
        scores[2]! += Math.min(above, 256 - above);
      }
      filter = scores.indexOf(Math.min(...scores));
    }
    raw[target] = filter;
    for (let x = 0; x < stride; x++) {
      const prior = filter === 1 ? (x >= channels ? rgb[start + x - channels]! : 0) : filter === 2 && y ? rgb[start + x - stride]! : 0;
      raw[target + x + 1] = (rgb[start + x]! - prior) & 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = alpha ? 6 : 2; // RGBA or RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", new Uint8Array(0)),
  ]);
}

function parseColor(c: string | undefined): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(c ?? "");
  if (!m) return [255, 0, 255]; // loud magenta: legend entry without a colour
  const v = parseInt(m[1]!, 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** One `scale`×`scale` block per cell, coloured by the legend entry's `color`; spaces are black. */
export function renderLayoutPreview(grid: string[], legend: Record<string, { color?: string }>, scale = 16): Uint8Array {
  const h = grid.length;
  const w = Math.max(0, ...grid.map((r) => r.length));
  const W = w * scale;
  const H = h * scale;
  const rgb = new Uint8Array(W * H * 3);
  for (let gy = 0; gy < h; gy++) {
    for (let gx = 0; gx < w; gx++) {
      const ch = grid[gy]![gx] ?? " ";
      const col: [number, number, number] = ch === " " ? [0, 0, 0] : parseColor(legend[ch]?.color);
      for (let y = gy * scale; y < (gy + 1) * scale; y++) {
        for (let x = gx * scale; x < (gx + 1) * scale; x++) {
          // thin grid line on the cell's top/left edge for readability (scale ≥ 8 only)
          const edge = scale >= 8 && (x === gx * scale || y === gy * scale);
          const o = (y * W + x) * 3;
          rgb[o] = edge ? col[0] * 0.8 : col[0];
          rgb[o + 1] = edge ? col[1] * 0.8 : col[1];
          rgb[o + 2] = edge ? col[2] * 0.8 : col[2];
        }
      }
    }
  }
  return encodePng(W, H, rgb);
}
