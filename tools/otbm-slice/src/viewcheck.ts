/**
 * View check (user rule 2026-10-22: "restrict the map by closing passages, not by black borders"). From every tile a
 * player can reach, the 8.60 client shows 15x11 tiles around them (OTClient MapView visible dimension), on the camera
 * floor and on the floors it draws below it:
 *  - on the surface (z <= 7) the floors from z down to 7, underground z .. z+2 (OTClient calcLastVisibleFloor);
 *  - floor z+k is drawn k tiles down-right, so the screen cell (sx, sy) shows tile (cx+sx-k, cy+sy-k, z+k);
 *  - a lower floor only shows through tiles that don't cover it: no tile at all, or a see-through floor change (a hole,
 *    stairs down). Floors above the camera are drawn on top and can't open a black hole, so they're not checked.
 * A screen cell is a cut when the first tile it would show is missing from the template while the master map has one
 * there (the template stops but the world goes on: a flat black edge). Without the master map lookup (strict) every
 * missing tile counts. Void that is void in the master too is how the world looks, and passes.
 */
import type { Catalog } from "./catalog.ts";
import type { Position, Tile } from "./otbm.ts";

export const VIEW_860 = { halfW: 7, halfH: 5 } as const;
export const SEA_FLOOR = 7;
export const UNDERGROUND_RANGE = 2;
export const MAX_Z = 15;

/** The floors the client draws for a camera on floor z, nearest first. */
export function visibleFloors(z: number): number[] {
  const last = z <= SEA_FLOOR ? SEA_FLOOR : Math.min(z + UNDERGROUND_RANGE, MAX_Z);
  const out: number[] = [];
  for (let f = z; f <= last; f++) out.push(f);
  return out;
}

export interface ViewCut {
  /** The master-map tile the template lacks (template coordinates). */
  at: Position;
  /** The first reachable tile that sees it. */
  from: Position;
}

export interface ViewCheckReport {
  ok: boolean;
  view: { halfW: number; halfH: number };
  /** Reachable tiles checked. */
  checked: number;
  /** Reachable tiles that see at least one cut. */
  viewers: number;
  /** Unique missing tiles, in discovery order. */
  cuts: ViewCut[];
  /** Per floor, the bounding box of the missing tiles: how far the region's box on that floor must grow. */
  grow: Record<number, { minX: number; maxX: number; minY: number; maxY: number }>;
}

export interface ViewCheckInput {
  /** Template tiles (template coordinates). */
  tiles: Iterable<Tile>;
  /** Every position a player can stand on (template coordinates). */
  reachable: Iterable<Position>;
  catalog: Catalog;
  /** Does the master map have a tile here (template coordinates)? Omitted: strict, every missing tile is a cut. */
  source?: (p: Position) => boolean;
  view?: { halfW: number; halfH: number };
}

const key = (x: number, y: number, z: number) => `${x},${y},${z}`;

export function viewCheck(input: ViewCheckInput): ViewCheckReport {
  const view = input.view ?? VIEW_860;
  const tiles = new Map<string, Tile>();
  for (const t of input.tiles) tiles.set(key(t.x, t.y, t.z), t);
  const seeThrough = (t: Tile) => t.items.length === 0 || t.items.some((i) => input.catalog.classes(i.id).includes("floorchange-down"));
  const cuts = new Map<string, ViewCut>();
  const grow: ViewCheckReport["grow"] = {};
  let checked = 0;
  let viewers = 0;
  for (const c of input.reachable) {
    checked++;
    let sees = false;
    const floors = visibleFloors(c.z);
    for (let sx = -view.halfW; sx <= view.halfW; sx++) {
      for (let sy = -view.halfH; sy <= view.halfH; sy++) {
        for (const f of floors) {
          const k = f - c.z;
          const x = c.x + sx - k;
          const y = c.y + sy - k;
          const t = tiles.get(key(x, y, f));
          if (t) {
            if (seeThrough(t)) continue;
            break;
          }
          const p = { x, y, z: f };
          if (input.source && !input.source(p)) continue; // void in the world too: look further down
          sees = true;
          const pk = key(x, y, f);
          if (!cuts.has(pk)) {
            cuts.set(pk, { at: p, from: { x: c.x, y: c.y, z: c.z } });
            const g = (grow[f] ??= { minX: x, maxX: x, minY: y, maxY: y });
            g.minX = Math.min(g.minX, x);
            g.maxX = Math.max(g.maxX, x);
            g.minY = Math.min(g.minY, y);
            g.maxY = Math.max(g.maxY, y);
          }
          break;
        }
      }
    }
    if (sees) viewers++;
  }
  return { ok: cuts.size === 0, view: { ...view }, checked, viewers, cuts: [...cuts.values()], grow };
}
