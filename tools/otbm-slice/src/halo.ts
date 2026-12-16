/**
 * The view halo and the edge barrier (user 2026-10-25, DECISIONS U25 for every task: "We shouldn't just add those black
 * lines ... If we can't [close it] because it's something too open, then we add teleports that will teleport them back
 * to their last step").
 *
 *  - haloPositions: every master-map tile outside the play boxes that the client draws for some reachable tile. The
 *    template carries them, so the view never stops at a flat black edge. The view is the 8.60 awareness area while
 *    walking (AWARE_860: the 15x11 view plus the row/column that slides in during a step), on the camera floor, the
 *    floors drawn below it (through see-through tiles, one tile up-left per floor) and, on the surface, the floors
 *    drawn above it (one tile down-right per floor: roofs, towers, bridges).
 *  - stampHalo: the halo is scenery. Every halo tile a creature could end up on carries the boundary action id
 *    (BOUNDARY_AID); the server's step-in sends whoever arrives there back to the tile they came from. Halo items lose
 *    their action ids, unique ids and teleport destinations (no quest script, chest or portal works out there).
 * Positions here are whatever the caller uses consistently (source coordinates in the pipeline).
 */
import type { Catalog } from "./catalog.ts";
import { ATTR, removeAttr, setAttr, walkItems, type Position, type Tile } from "./otbm.ts";
import { SEA_FLOOR, visibleFloors } from "./viewcheck.ts";

/** What the 8.60 client can show around the player while walking: 15x11 plus the tile row/column sliding in. */
export const AWARE_860 = { halfW: 8, halfH: 6 } as const;

/** The edge barrier's action id (one for every task; outside the task aid range 40000 + taskIndex*100 + n). */
export const BOUNDARY_AID = 39990;
/** What the server says when it sends a player back from the edge. */
export const BOUNDARY_MESSAGE = "You can't stray that far during this task.";

const key = (x: number, y: number, z: number) => `${x},${y},${z}`;

export interface HaloInput {
  reachable: Iterable<Position>;
  /** The master map's tile at p, if any. */
  master: (p: Position) => Tile | undefined;
  /** Inside the play boxes (already in the template). */
  inPlay: (p: Position) => boolean;
  catalog: Catalog;
  view?: { halfW: number; halfH: number };
}

/** A tile the client looks through to the floor below: none at all, or a see-through floor change (a hole, stairs). */
export function seeThrough(t: Tile | undefined, catalog: Catalog): boolean {
  return !t || t.items.length === 0 || t.items.some((i) => catalog.classes(i.id).includes("floorchange-down"));
}

/** Master tiles outside the play boxes that some reachable tile sees (unique, in discovery order). */
export function haloPositions(input: HaloInput): Position[] {
  const view = input.view ?? AWARE_860;
  const out = new Map<string, Position>();
  const take = (x: number, y: number, z: number): Tile | undefined => {
    const p = { x, y, z };
    const t = input.master(p);
    if (t && !input.inPlay(p)) {
      const k = key(x, y, z);
      if (!out.has(k)) out.set(k, p);
    }
    return t;
  };
  // the same column is looked at from many reachable tiles: walk each (screen column, camera floor) once
  const done = new Set<string>();
  for (const c of input.reachable) {
    const floors = visibleFloors(c.z);
    for (let sx = -view.halfW; sx <= view.halfW; sx++) {
      for (let sy = -view.halfH; sy <= view.halfH; sy++) {
        const cx = c.x + sx;
        const cy = c.y + sy;
        const ck = key(cx, cy, c.z);
        if (done.has(ck)) continue;
        done.add(ck);
        // the camera floor and the floors below, until a tile covers them
        for (const f of floors) {
          const k = f - c.z;
          const t = take(cx - k, cy - k, f);
          if (!seeThrough(t, input.catalog)) break;
        }
        // on the surface, the floors above are drawn on top (one tile down-right per floor up)
        if (c.z <= SEA_FLOOR) for (let f = c.z - 1; f >= 0; f--) take(cx + (c.z - f), cy + (c.z - f), f);
      }
    }
  }
  return [...out.values()];
}

/** Every 8-neighbour of a reachable tile that lies outside the play boxes: the ring the barrier must close. */
export function ringPositions(reachable: Iterable<Position>, inPlay: (p: Position) => boolean): Position[] {
  const out = new Map<string, Position>();
  for (const c of reachable) {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        if (!dx && !dy) continue;
        const p = { x: c.x + dx, y: c.y + dy, z: c.z };
        if (!inPlay(p)) out.set(key(p.x, p.y, p.z), p);
      }
    }
  }
  return [...out.values()];
}

export interface StampReport {
  /** Halo tiles that got the boundary aid. */
  stamped: number;
  /** Halo tiles left without it: a blocking ground (rock, water, void edge) nobody stands on. */
  solid: number;
  strippedAids: number;
  strippedUids: number;
  strippedTeleports: number;
}

/**
 * Make the halo tiles scenery (in place). A tile gets the boundary aid on its ground unless that ground blocks: then
 * nothing can stand there (whatever lies on top), and the tile stays as it is apart from the stripped ids.
 */
export function stampHalo(tiles: Iterable<Tile>, isHalo: (p: Position) => boolean, catalog: Catalog): StampReport {
  const r: StampReport = { stamped: 0, solid: 0, strippedAids: 0, strippedUids: 0, strippedTeleports: 0 };
  for (const t of tiles) {
    if (!isHalo(t)) continue;
    for (const { item } of walkItems(t.items)) {
      if (removeAttr(item, ATTR.ACTION_ID) !== undefined) r.strippedAids++;
      if (removeAttr(item, ATTR.UNIQUE_ID) !== undefined) r.strippedUids++;
      if (removeAttr(item, ATTR.TELE_DEST) !== undefined) r.strippedTeleports++;
    }
    const g = t.items[0];
    if (!g) continue;
    if (catalog.blocks(g.id)) {
      r.solid++;
      continue;
    }
    // an inline item can't carry attributes; and inline items must precede child items (the encoder's invariant)
    for (const it of t.items) delete it.inline;
    setAttr(g, ATTR.ACTION_ID, BOUNDARY_AID);
    r.stamped++;
  }
  return r;
}
