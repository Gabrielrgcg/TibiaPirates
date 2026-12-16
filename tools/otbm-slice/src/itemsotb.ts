/** items.otb reader (same OTB container as maps). Layout per TFS items.cpp Items::loadFromOtb. */
import { parseOtb } from "./otb.ts";

export const OTB_GROUP = {
  NONE: 0,
  GROUND: 1,
  CONTAINER: 2,
  WEAPON: 3,
  AMMUNITION: 4,
  ARMOR: 5,
  CHARGES: 6,
  TELEPORT: 7,
  MAGICFIELD: 8,
  WRITEABLE: 9,
  KEY: 10,
  SPLASH: 11,
  FLUID: 12,
  DOOR: 13,
  DEPRECATED: 14,
} as const;

const ROOT_ATTR_VERSION = 0x01;
const ITEM_ATTR_SERVERID = 0x10;
const ITEM_ATTR_CLIENTID = 0x11;

export interface OtbItem {
  serverId: number;
  clientId: number;
  group: number;
  flags: number;
}

export interface ItemsOtb {
  major: number;
  minor: number;
  build: number;
  csd: string;
  items: Map<number, OtbItem>;
}

function u16(b: Uint8Array, o: number): number {
  return b[o]! | (b[o + 1]! << 8);
}
function u32(b: Uint8Array, o: number): number {
  return (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;
}

export function parseItemsOtb(buf: Uint8Array): ItemsOtb {
  const f = parseOtb(buf);
  const rp = f.root.props;
  const out: ItemsOtb = { major: 0, minor: 0, build: 0, csd: "", items: new Map() };
  if (rp.length >= 4 + 3 + 140 && rp[4] === ROOT_ATTR_VERSION && u16(rp, 5) === 140) {
    out.major = u32(rp, 7);
    out.minor = u32(rp, 11);
    out.build = u32(rp, 15);
    const csd = rp.subarray(19, 19 + 128);
    const end = csd.indexOf(0);
    out.csd = String.fromCharCode(...csd.subarray(0, end < 0 ? csd.length : end));
  } else {
    throw new Error("items.otb: missing version block");
  }
  for (const n of f.root.children) {
    const p = n.props;
    const it: OtbItem = { serverId: 0, clientId: 0, group: n.type, flags: u32(p, 0) };
    let o = 4;
    while (o + 3 <= p.length) {
      const attr = p[o]!;
      const len = u16(p, o + 1);
      o += 3;
      if (o + len > p.length) throw new Error(`items.otb: truncated attribute ${attr}`);
      if (attr === ITEM_ATTR_SERVERID) it.serverId = u16(p, o);
      else if (attr === ITEM_ATTR_CLIENTID) it.clientId = u16(p, o);
      o += len;
    }
    out.items.set(it.serverId, it);
  }
  return out;
}
