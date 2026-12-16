import type { Position } from "./otbm.ts";

export interface Box {
  x1: number;
  y1: number;
  z1: number;
  x2: number;
  y2: number;
  z2: number;
}

export interface Bounds {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

/** "x1,y1,z1:x2,y2,z2" → normalised box (min/max per axis). */
export function parseBox(s: string): Box {
  const m = /^\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*:\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*$/.exec(s);
  if (!m) throw new Error(`bad box "${s}" (expected x1,y1,z1:x2,y2,z2)`);
  const [a, b, c, d, e, f] = m.slice(1).map(Number) as [number, number, number, number, number, number];
  return { x1: Math.min(a, d), y1: Math.min(b, e), z1: Math.min(c, f), x2: Math.max(a, d), y2: Math.max(b, e), z2: Math.max(c, f) };
}

export function parseBoxes(list: string[]): Box[] {
  return list.map(parseBox);
}

export function formatBox(b: Box): string {
  return `${b.x1},${b.y1},${b.z1}:${b.x2},${b.y2},${b.z2}`;
}

export function inBox(p: Position, b: Box): boolean {
  return p.x >= b.x1 && p.x <= b.x2 && p.y >= b.y1 && p.y <= b.y2 && p.z >= b.z1 && p.z <= b.z2;
}

export function inAny(p: Position, boxes: Box[]): boolean {
  for (const b of boxes) if (inBox(p, b)) return true;
  return false;
}

export function boundsOf(boxes: Box[]): Bounds {
  if (!boxes.length) throw new Error("no boxes");
  return {
    minX: Math.min(...boxes.map((b) => b.x1)),
    minY: Math.min(...boxes.map((b) => b.y1)),
    minZ: Math.min(...boxes.map((b) => b.z1)),
    maxX: Math.max(...boxes.map((b) => b.x2)),
    maxY: Math.max(...boxes.map((b) => b.y2)),
    maxZ: Math.max(...boxes.map((b) => b.z2)),
  };
}

export function shiftBox(b: Box, dx: number, dy: number): Box {
  return { ...b, x1: b.x1 + dx, x2: b.x2 + dx, y1: b.y1 + dy, y2: b.y2 + dy };
}
