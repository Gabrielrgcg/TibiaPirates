import { ByteSink, writeNode } from "./otb.ts";
import { decodeMapNode, encodeMapNode, openMap, walkItems, writeMapStream, type Position } from "./otbm.ts";

export interface RoundTripReport {
  bytes: number;
  identical: boolean;
  /** Index of the first differing byte of the whole file, or -1. */
  firstDiff: number;
  areas: number;
  tiles: number;
  houseTiles: number;
  items: number;
  inlineItems: number;
  itemsWithRawTail: number;
  towns: number;
  waypoints: number;
  rawNodes: number;
  mismatchedAreas: { base: Position; offset: number }[];
}

function nodeBytes(n: Parameters<typeof writeNode>[1]): Uint8Array {
  const s = new ByteSink();
  writeNode(s, n);
  return s.toBytes();
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Stream a map, decode + re-encode every MAP_DATA child, and compare with the original bytes. */
export function roundTripReport(buf: Uint8Array): RoundTripReport {
  const s = openMap(buf);
  const r: RoundTripReport = {
    bytes: buf.length,
    identical: false,
    firstDiff: -1,
    areas: 0,
    tiles: 0,
    houseTiles: 0,
    items: 0,
    inlineItems: 0,
    itemsWithRawTail: 0,
    towns: 0,
    waypoints: 0,
    rawNodes: 0,
    mismatchedAreas: [],
  };
  const out: Uint8Array[] = [];
  for (const lazy of s.children()) {
    const node = s.materialize(lazy);
    const mn = decodeMapNode(node);
    const reencoded = nodeBytes(encodeMapNode(mn));
    const original = buf.subarray(lazy.start, lazy.end);
    switch (mn.kind) {
      case "area":
        r.areas++;
        for (const t of mn.area.tiles) {
          r.tiles++;
          if (t.houseId !== undefined) r.houseTiles++;
          for (const { item } of walkItems(t.items)) {
            r.items++;
            if (item.inline) r.inlineItems++;
            if (item.rawTail) r.itemsWithRawTail++;
          }
        }
        if (!equalBytes(reencoded, original)) {
          r.mismatchedAreas.push({ base: { x: mn.area.x, y: mn.area.y, z: mn.area.z }, offset: lazy.start });
        }
        break;
      case "towns":
        r.towns += mn.towns.length;
        break;
      case "waypoints":
        r.waypoints += mn.waypoints.length;
        break;
      case "raw":
        r.rawNodes++;
        break;
    }
    out.push(reencoded);
  }
  const whole = writeMapStream(s.header, out);
  r.identical = equalBytes(whole, buf);
  if (!r.identical) {
    const n = Math.min(whole.length, buf.length);
    let i = 0;
    while (i < n && whole[i] === buf[i]) i++;
    r.firstDiff = i;
  }
  return r;
}
