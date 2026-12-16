/**
 * Reachability (BFS) inside a template: can a player get from the start to a goal?
 * Models what TFS does for walking (8-way), floor changes (stairs/holes/ramps), ladders, sewer
 * grates, teleports, and tool use (rope on rope spots, shovel on shovel holes, pick on pick ground with TFS
 * actionIds.pickHole, scythe through wheat, machete through jungle grass).
 * Doors follow TFS doors.lua: plain and locked doors pass (keys are checked by `verify`; a `doorPasses` filter can
 * seal them), closed quest doors are sealed (they open only with storage[aid] set, which no task sets), level doors
 * (aid 1000 + level) pass up to `maxLevel`.
 */
import type { Catalog, ItemClass } from "./catalog.ts";
import { ATTR, getAttr, type Item, type Position, type Tile } from "./otbm.ts";

export type Tool = "rope" | "shovel" | "pick" | "scythe" | "machete";
export const TOOLS: readonly Tool[] = ["rope", "shovel", "pick", "scythe", "machete"];
export const isTool = (s: string): s is Tool => (TOOLS as readonly string[]).includes(s);
export type How = "walk" | "down" | "up" | "ladder" | "rope" | "use-down" | "shovel" | "pick" | "teleport" | "lever" | "scripted";

/**
 * A transition a TibiaWeb script makes (MAINLAND §4.2 item 3; region config `scriptedTransitions`). Positions are in
 * the walker's coordinates. `to` pairs with `from` by index (one `to` serves every `from`).
 *  - "lever":  whoever stands on from[i] lands on to[i] when the lever is pulled (the Annihilator's four tiles). With no
 *              `from`, whoever pulls it (stands next to `lever`) lands on to[0].
 *  - "portal": stepping onto from[i] (a teleport without a map destination, or any tile) lands on to[i]. With a
 *              `lever`, the portal works only after the walker has stood next to that lever (a lever-activated portal:
 *              the Demon Helmet exit); before that the tile is plain floor.
 *  - "use":    using the item on from[i] (standing on or next to it) lands on to[i].
 */
export type ScriptedVia = "lever" | "portal" | "use";
export interface ScriptedEdge {
  label?: string;
  via: ScriptedVia;
  from: Position[];
  to: Position[];
  lever?: Position;
}

export type DoorKind = "plain" | "locked" | "quest" | "level";
export interface DoorInfo {
  pos: Position;
  itemId: number;
  aid?: number;
  kind: DoorKind;
  /** Level doors: aid - 1000 (TFS actionIds.levelDoor). */
  level?: number;
}
/** TFS actionIds.levelDoor. */
export const LEVEL_DOOR_AID = 1000;

export interface PathResult {
  found: boolean;
  start?: Position;
  steps: number;
  path: Position[];
  transitions: { how: How; from: Position; to: Position; label?: string }[];
  doors: Position[];
  /** Every door the path walks through, with its TFS kind. */
  doorsOnPath: DoorInfo[];
  toolsUsed: Tool[];
  explored: number;
}

const DIRS: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

const UP_DIR: Record<string, [number, number]> = {
  north: [0, -1],
  south: [0, 1],
  east: [1, 0],
  west: [-1, 0],
  southalt: [0, 2],
  eastalt: [2, 0],
};

const key = (x: number, y: number, z: number) => `${x},${y},${z}`;

/** A blocking item a lever script moves out of the way (e.g. the Bear Room stone): walked as passable, like doors. */
export interface Gate {
  pos: Position;
  itemId: number;
}

export interface WalkerOptions {
  gates?: Gate[];
  /** Level doors above this level are sealed. Default: every level door passes. */
  maxLevel?: number;
  /** Extra say on doors that would otherwise pass (plain, locked, level within maxLevel). */
  doorPasses?: (d: DoorInfo) => boolean;
  /** Quest doors pass too (diagnostics only: "what would the route be if it opened"). */
  openQuestDoors?: boolean;
  /** Script-made transitions (levers, scripted and lever-activated portals). */
  scripted?: ScriptedEdge[];
  /**
   * The task's exit action id (user rule 2026-10-22, closed passages): an item carrying it is refused by the server.
   * A door with it stays shut, a floor change, ladder, grate or teleport with it moves nobody (the tile is not entered).
   */
  closedAid?: number;
  /**
   * The edge barrier's action id (region.BOUNDARY_AID, user 2026-10-25): a creature that ends up on a tile carrying it
   * (by walking, a floor change, a teleport, a ladder or a rope) is sent back by the server. No move ends there.
   */
  boundaryAid?: number;
}

/** One move of the walker. `pulled` = the lever-state bitmask after the move (absent: unchanged). */
export interface Move {
  to: Position;
  how: How;
  tool?: Tool;
  door?: DoorInfo;
  label?: string;
  pulled?: number;
}

const near = (a: Position, b: Position) => a.z === b.z && Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) <= 1;
const same = (a: Position, b: Position) => a.x === b.x && a.y === b.y && a.z === b.z;
/** Bounds a teleport chain walk (TFS itself only stops at a real loop). */
const MAX_CHAIN = 16;

export class Walker {
  private tiles = new Map<string, Tile>();
  private cat: Catalog;
  private gates = new Set<string>();
  private opt: WalkerOptions;
  /** Distinct levers that activate portals; bit i of the lever state = levers[i] pulled. */
  readonly levers: Position[] = [];
  private portals = new Map<string, { to: Position; bit: number; label?: string }>();
  constructor(tiles: Iterable<Tile>, cat: Catalog, opt: WalkerOptions = {}) {
    this.cat = cat;
    this.opt = opt;
    for (const t of tiles) this.tiles.set(key(t.x, t.y, t.z), t);
    for (const g of opt.gates ?? []) this.gates.add(`${key(g.pos.x, g.pos.y, g.pos.z)}:${g.itemId}`);
    for (const e of opt.scripted ?? []) {
      if (e.via !== "portal") continue;
      let bit = 0;
      if (e.lever) {
        const lever = e.lever;
        let i = this.levers.findIndex((l) => same(l, lever));
        if (i < 0) i = this.levers.push(lever) - 1;
        if (i >= 30) throw new Error("at most 30 levers may activate portals in one template");
        bit = 1 << i;
      }
      e.from.forEach((f, i) => {
        const entry: { to: Position; bit: number; label?: string } = { to: e.to[i] ?? e.to[0]!, bit };
        if (e.label !== undefined) entry.label = e.label;
        this.portals.set(key(f.x, f.y, f.z), entry);
      });
    }
  }

  /** The active scripted portal on p under lever state `pulled`, if any. */
  private portalAt(p: Position, pulled: number): { to: Position; label?: string } | undefined {
    const e = this.portals.get(key(p.x, p.y, p.z));
    return e && (e.bit === 0 || (pulled & e.bit) !== 0) ? e : undefined;
  }

  /**
   * Where a creature that arrives on p ends up: TFS Teleport::addThing moves it on while the arrival tile holds a
   * teleport (a map destination or an active scripted portal), and refuses a chain that comes back to a tile it
   * passed (the creature then stays where it arrived first). undefined = no landing.
   */
  settle(p: Position | undefined, pulled = 0): Position | undefined {
    let cur = p;
    const seen: Position[] = [];
    for (let i = 0; cur && i < MAX_CHAIN; i++) {
      const here: Position = cur;
      const t = this.tile(here.x, here.y, here.z);
      const next = (t && getTeleDest(t)) ?? this.portalAt(here, pulled)?.to;
      if (!next) return here;
      seen.push(here);
      if (seen.some((q) => same(q, next))) return seen[0];
      cur = this.land(next);
    }
    return cur;
  }

  /** Every tile the walker knows (for whole-template scans). */
  allTiles(): IterableIterator<Tile> {
    return this.tiles.values();
  }

  tile(x: number, y: number, z: number): Tile | undefined {
    return this.tiles.get(key(x, y, z));
  }

  /** The TFS kind of a door item, or undefined when the item is not a door. */
  doorInfo(i: Item, pos: Position): DoorInfo | undefined {
    const cls = this.cat.classes(i.id);
    if (!cls.includes("door") && !cls.some((c) => c.startsWith("door-"))) return undefined;
    const aid = getAttr(i, ATTR.ACTION_ID) as number | undefined;
    const kind: DoorKind = cls.includes("door-level") ? "level" : cls.includes("door-quest") ? "quest" : cls.includes("door-locked") ? "locked" : "plain";
    const d: DoorInfo = { pos: { x: pos.x, y: pos.y, z: pos.z }, itemId: i.id, kind };
    if (aid !== undefined) d.aid = aid;
    if (kind === "level") d.level = aid !== undefined && aid > LEVEL_DOOR_AID ? aid - LEVEL_DOOR_AID : 0;
    return d;
  }

  /** An item the server refuses (it carries the task's exit aid). */
  closed(i: Item): boolean {
    return this.opt.closedAid !== undefined && getAttr(i, ATTR.ACTION_ID) === this.opt.closedAid;
  }

  /** A tile whose floor change or teleport the server refuses: nobody enters it. */
  private closedTile(t: Tile): boolean {
    return this.opt.closedAid !== undefined && t.items.some((i) => this.closed(i));
  }

  private doorPasses(d: DoorInfo): boolean {
    if (this.opt.closedAid !== undefined && d.aid === this.opt.closedAid) return false;
    if (d.kind === "quest" && !this.opt.openQuestDoors) return false;
    if (d.kind === "level" && this.opt.maxLevel !== undefined && (d.level ?? 0) > this.opt.maxLevel) return false;
    return this.opt.doorPasses ? this.opt.doorPasses(d) : true;
  }

  private has(t: Tile, c: ItemClass): boolean {
    return t.items.some((i) => this.cat.classes(i.id).includes(c));
  }

  floorDown(t: Tile): boolean {
    return this.has(t, "floorchange-down");
  }

  upDir(t: Tile): [number, number] | undefined {
    for (const i of t.items) {
      if (this.cat.classes(i.id).includes("floorchange-up")) return UP_DIR[this.cat.floorChangeDir(i.id) ?? ""] ?? [0, 0];
    }
    return undefined;
  }

  /** `cut`: a scythe clears scythe-cut items (wheat), a machete machete-cut items (jungle grass), before stepping on. */
  standable(t: Tile | undefined, cut?: "scythe-cut" | "machete-cut"): boolean {
    if (!t || t.items.length === 0) return false;
    for (const i of t.items) {
      const door = this.doorInfo(i, t);
      if (door && !this.doorPasses(door)) return false;
      if (!this.cat.blocks(i.id)) continue;
      const cls = this.cat.classes(i.id);
      if (door || cls.includes("teleport")) continue;
      if (cut && cls.includes(cut)) continue;
      if (this.gates.has(`${key(t.x, t.y, t.z)}:${i.id}`)) continue;
      return false;
    }
    return true;
  }

  /** Where a creature ends up when placed near p (TFS picks a free neighbour when p is blocked). */
  land(p: Position): Position | undefined {
    for (let r = 0; r <= 2; r++) {
      for (let dx = -r; dx <= r; dx++) {
        for (let dy = -r; dy <= r; dy++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const t = this.tile(p.x + dx, p.y + dy, p.z);
          if (t && this.standable(t) && !this.floorDown(t) && !this.upDir(t)) return { x: t.x, y: t.y, z: t.z };
        }
      }
    }
    return undefined;
  }

  /** A tile carrying the boundary aid: the server sends whoever arrives there back. */
  bounces(p: Position): boolean {
    if (this.opt.boundaryAid === undefined) return false;
    const t = this.tile(p.x, p.y, p.z);
    return !!t && t.items.some((i) => getAttr(i, ATTR.ACTION_ID) === this.opt.boundaryAid);
  }

  *moves(p: Position, tools: Set<Tool>, pulled = 0): Generator<Move> {
    for (const m of this.rawMoves(p, tools, pulled)) if (!this.bounces(m.to)) yield m;
  }

  private *rawMoves(p: Position, tools: Set<Tool>, pulled: number): Generator<Move> {
    // stepping onto neighbours
    for (const [dx, dy] of DIRS) {
      const t = this.tile(p.x + dx, p.y + dy, p.z);
      if (!t) continue;
      const tp = { x: t.x, y: t.y, z: t.z };
      // a closed exit (stairs, hole, teleport): the server sends the walker back
      if (this.closedTile(t) && (getTeleDest(t) || this.floorDown(t) || this.upDir(t) || this.has(t, "teleport"))) continue;
      const portal = getTeleDest(t) ? undefined : this.portalAt(tp, pulled);
      if (getTeleDest(t) || (portal && this.standable(t))) {
        // TFS refuses a looping chain: the creature then simply stands on the portal
        const to = this.settle(tp, pulled);
        if (to && !same(to, tp)) {
          const m: Move = { to, how: portal ? "scripted" : "teleport" };
          if (portal?.label !== undefined) m.label = portal.label;
          yield m;
        } else if (to) {
          yield { to, how: "walk" };
        }
        continue;
      }
      if (this.floorDown(t)) {
        const to = this.settle(this.land({ x: t.x, y: t.y, z: t.z + 1 }), pulled);
        if (to) yield { to, how: "down" };
        continue;
      }
      const up = this.upDir(t);
      if (up) {
        const to = this.settle(this.land({ x: t.x + up[0], y: t.y + up[1], z: t.z - 1 }), pulled);
        if (to) yield { to, how: "up" };
        continue;
      }
      if (this.standable(t)) {
        let door: DoorInfo | undefined;
        for (const i of t.items) door ??= this.doorInfo(i, tp);
        yield door ? { to: tp, how: "walk", door } : { to: tp, how: "walk" };
      } else if (tools.has("scythe") && this.standable(t, "scythe-cut")) {
        yield { to: tp, how: "walk", tool: "scythe" };
      } else if (tools.has("machete") && this.standable(t, "machete-cut")) {
        yield { to: tp, how: "walk", tool: "machete" };
      }
    }
    // using things on this tile or next to it
    const use = (q: Position): Position | undefined => this.settle(this.land(q), pulled);
    for (const [dx, dy] of [[0, 0] as [number, number], ...DIRS]) {
      const t = this.tile(p.x + dx, p.y + dy, p.z);
      if (!t) continue;
      for (const i of t.items) {
        if (this.closed(i)) continue; // a closed ladder, grate or rope spot: refused
        const cls = this.cat.classes(i.id);
        if (cls.includes("ladder")) {
          const to = use({ x: t.x, y: t.y + 1, z: t.z - 1 });
          if (to) yield { to, how: "ladder" };
        }
        if (cls.includes("rope-spot") && tools.has("rope")) {
          const to = use({ x: t.x, y: t.y + 1, z: t.z - 1 });
          if (to) yield { to, how: "rope", tool: "rope" };
        }
        if (cls.includes("use-down")) {
          const to = use({ x: t.x, y: t.y, z: t.z + 1 });
          if (to) yield { to, how: "use-down" };
        }
        if (cls.includes("pick-ground") && tools.has("pick") && getAttr(i, ATTR.ACTION_ID) === this.cat.pickHoleAid) {
          const to = use({ x: t.x, y: t.y, z: t.z + 1 });
          if (to) yield { to, how: "pick", tool: "pick" };
        }
        if (cls.includes("shovel-hole") && tools.has("shovel")) {
          const to = use({ x: t.x, y: t.y, z: t.z + 1 });
          if (to) yield { to, how: "shovel", tool: "shovel" };
        }
      }
    }
    // levers that activate portals: a pull changes the lever state, not the position
    for (let i = 0; i < this.levers.length; i++) {
      if (near(p, this.levers[i]!) && (pulled & (1 << i)) === 0) yield { to: p, how: "lever", pulled: pulled | (1 << i) };
    }
    // script-made moves: party levers and use edges
    for (const e of this.opt.scripted ?? []) {
      if (e.via === "portal") continue;
      const go = (i: number): Move | undefined => {
        const to = use(e.to[i] ?? e.to[0]!);
        if (!to) return undefined;
        const m: Move = { to, how: "scripted" };
        if (e.label !== undefined) m.label = e.label;
        return m;
      };
      if (e.via === "lever" && e.from.length === 0) {
        const m = e.lever && near(p, e.lever) ? go(0) : undefined;
        if (m) yield m;
        continue;
      }
      for (let i = 0; i < e.from.length; i++) {
        const f = e.from[i]!;
        const m = (e.via === "lever" ? same(p, f) : near(p, f)) ? go(i) : undefined;
        if (m) yield m;
      }
    }
  }
}

function getTeleDest(t: Tile): Position | undefined {
  for (const i of t.items) {
    const d = getAttr(i, ATTR.TELE_DEST) as Position | undefined;
    if (d && (d.x || d.y || d.z)) return d;
  }
  return undefined;
}

export interface PathOptions {
  tools?: Tool[];
  /** Goal counts as reached within this Chebyshev distance on the goal's floor (default 1). */
  within?: number;
}

export function findPath(tiles: Iterable<Tile> | Walker, cat: Catalog, from: Position, goal: Position, opt: PathOptions = {}): PathResult {
  const w = tiles instanceof Walker ? tiles : new Walker(tiles, cat);
  const tools = new Set<Tool>(opt.tools ?? []);
  const within = opt.within ?? 1;
  const res: PathResult = { found: false, steps: 0, path: [], transitions: [], doors: [], doorsOnPath: [], toolsUsed: [], explored: 0 };
  const start = w.land(from);
  if (!start) return res;
  res.start = start;
  // BFS over (position, lever state): a lever-activated portal is a different graph after the pull
  type Node = { p: Position; s: number };
  type Prev = { n: Node; how: How; tool?: Tool; door?: DoorInfo; label?: string } | null;
  const sk = (n: Node) => `${key(n.p.x, n.p.y, n.p.z)}|${n.s}`;
  const first: Node = { p: start, s: 0 };
  const prev = new Map<string, Prev>([[sk(first), null]]);
  const queue: Node[] = [first];
  const positions = new Set<string>([key(start.x, start.y, start.z)]);
  let end: Node | undefined;
  for (let qi = 0; qi < queue.length; qi++) {
    const n = queue[qi]!;
    const p = n.p;
    if (p.z === goal.z && Math.max(Math.abs(p.x - goal.x), Math.abs(p.y - goal.y)) <= within) {
      end = n;
      break;
    }
    for (const m of w.moves(p, tools, n.s)) {
      const next: Node = { p: m.to, s: m.pulled ?? n.s };
      const k = sk(next);
      if (prev.has(k)) continue;
      const entry: NonNullable<Prev> = { n, how: m.how };
      if (m.tool) entry.tool = m.tool;
      if (m.door) entry.door = m.door;
      if (m.label !== undefined) entry.label = m.label;
      prev.set(k, entry);
      positions.add(key(m.to.x, m.to.y, m.to.z));
      queue.push(next);
    }
  }
  res.explored = positions.size;
  if (!end) return res;
  res.found = true;
  const used = new Set<Tool>();
  let cur: Node | undefined = end;
  const rev: Position[] = [];
  while (cur) {
    const pv: Prev | undefined = prev.get(sk(cur));
    // a lever pull keeps the position: one path entry, one transition
    if (!pv || pv.how !== "lever") rev.push(cur.p);
    if (!pv) break;
    if (pv.how !== "walk") {
      const tr: PathResult["transitions"][number] = { how: pv.how, from: pv.n.p, to: cur.p };
      if (pv.label !== undefined) tr.label = pv.label;
      res.transitions.unshift(tr);
    }
    if (pv.door) {
      res.doors.unshift(pv.door.pos);
      res.doorsOnPath.unshift(pv.door);
    }
    if (pv.tool) used.add(pv.tool);
    cur = pv.n;
  }
  res.path = rev.reverse();
  res.steps = res.path.length - 1;
  res.toolsUsed = [...used].sort();
  return res;
}

export interface ReachableSet {
  byFloor: Record<number, number>;
  size: number;
  has(p: Position): boolean;
  /** Every reachable position, in discovery order. */
  list: Position[];
}

/** Flood fill from `from`: every position the party can stand on (any lever state). */
export function reachable(tiles: Iterable<Tile> | Walker, cat: Catalog, from: Position, opt: { tools?: Tool[] } = {}): ReachableSet {
  const w = tiles instanceof Walker ? tiles : new Walker(tiles, cat);
  const tools = new Set<Tool>(opt.tools ?? []);
  const seenState = new Set<string>();
  const seen = new Set<string>();
  const list: Position[] = [];
  const byFloor: Record<number, number> = {};
  const start = w.land(from);
  if (start) {
    const queue: { p: Position; s: number }[] = [{ p: start, s: 0 }];
    seenState.add(`${key(start.x, start.y, start.z)}|0`);
    for (let qi = 0; qi < queue.length; qi++) {
      const { p, s } = queue[qi]!;
      const pk = key(p.x, p.y, p.z);
      if (!seen.has(pk)) {
        seen.add(pk);
        list.push(p);
        byFloor[p.z] = (byFloor[p.z] ?? 0) + 1;
      }
      for (const m of w.moves(p, tools, s)) {
        const ns = m.pulled ?? s;
        const k = `${key(m.to.x, m.to.y, m.to.z)}|${ns}`;
        if (seenState.has(k)) continue;
        seenState.add(k);
        queue.push({ p: m.to, s: ns });
      }
    }
  }
  return { byFloor, size: seen.size, has: (p) => seen.has(key(p.x, p.y, p.z)), list };
}
