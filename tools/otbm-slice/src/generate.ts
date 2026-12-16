/**
 * Generate a map from a declarative layout (our own maps, e.g. the lobby): an ASCII grid plus a
 * legend that maps each character to stock item ids. Walls are auto-joined from their neighbours.
 */
import type { Catalog } from "./catalog.ts";
import { ATTR, TILEFLAG, allTiles, groupTilesIntoAreas, type Item, type ItemAttr, type OtbmMap, type Position, type Tile } from "./otbm.ts";
import { Walker, reachable } from "./reach.ts";

/** Wall pieces keyed by which sides have a wall neighbour (letters in N,E,S,W order). */
export interface WallSet {
  H: number;
  V: number;
  ES: number;
  SW: number;
  NW: number;
  NE: number;
  NSW: number;
  NES: number;
  NEW: number;
  ESW: number;
  NESW: number;
  pole?: number;
}

export interface LegendItem {
  id?: number;
  /** Wall-mounted item: id chosen by the wall piece's orientation on the same tile. */
  onWall?: { H?: number; V?: number };
  aid?: number;
  depotId?: number;
  text?: string;
}

export interface LegendEntry {
  ground?: number;
  wall?: boolean;
  items?: LegendItem[];
  temple?: boolean;
  npc?: { name: string; direction?: number };
  /** Preview colour "#rrggbb". */
  color?: string;
  label?: string;
  /** Standable but deliberately cut off (e.g. an NPC nook behind a counter): excused from the reachability check. */
  unreachableOk?: boolean;
  /** Something players must get to from the temple (board, shop, depot). All cells with the same name form one target. */
  target?: TargetSpec;
}

export interface TargetSpec {
  name: string;
  /** Reached when a temple-reachable tile is within this many tiles (Chebyshev, same floor). Default 1 (adjacent). */
  within?: number;
  /** A free-standing structure: each of its four sides needs a temple-reachable tile right next to it. */
  allSides?: boolean;
}

export interface LayoutConfig {
  name: string;
  origin: Position;
  town: { id: number; name: string };
  protectionZone: boolean;
  wallSet: WallSet;
  /** Ground under walls (default: none). */
  wallGround?: number;
  legend: Record<string, LegendEntry>;
  /** Rows of cells; " " = no tile. */
  grid: string[];
  spawnFile?: string;
  houseFile?: string;
  itemsMajor?: number;
  itemsMinor?: number;
  [extra: string]: unknown;
}

export interface GenerateResult {
  map: OtbmMap;
  temple: Position;
  npcs: { name: string; pos: Position; direction?: number }[];
  size: { w: number; h: number };
  tiles: number;
  /** Item id → count, for the report. */
  itemsUsed: Record<number, number>;
  labelled: { label: string; pos: Position; ids: number[] }[];
  excused: Position[];
  targets: (TargetSpec & { pos: Position })[];
}

const SIDES: [string, number, number][] = [
  ["N", 0, -1],
  ["E", 1, 0],
  ["S", 0, 1],
  ["W", -1, 0],
];

export function wallPiece(set: WallSet, key: string): { id: number; orient?: "H" | "V" } {
  if (key === "EW" || key === "E" || key === "W") return { id: set.H, orient: "H" };
  if (key === "NS" || key === "N" || key === "S") return { id: set.V, orient: "V" };
  if (key === "") return { id: set.pole ?? set.H };
  const id = (set as unknown as Record<string, number | undefined>)[key];
  if (id === undefined) throw new Error(`wall set has no piece for neighbours "${key}"`);
  return { id };
}

export function generateMap(cfg: LayoutConfig, opt: { known?: (id: number) => boolean } = {}): GenerateResult {
  const h = cfg.grid.length;
  const w = Math.max(0, ...cfg.grid.map((r) => r.length));
  cfg.grid.forEach((row, i) => {
    if (row.length !== w) throw new Error(`grid row ${i} has ${row.length} cells, expected ${w}`);
  });
  const cell = (x: number, y: number) => (y >= 0 && y < h && x >= 0 && x < w ? cfg.grid[y]![x]! : " ");
  const entry = (c: string) => {
    const e = cfg.legend[c];
    if (!e) throw new Error(`unknown cell "${c}" (not in the legend)`);
    return e;
  };
  const isWall = (x: number, y: number) => {
    const c = cell(x, y);
    return c !== " " && entry(c).wall === true;
  };
  const used: Record<number, number> = {};
  const use = (id: number) => {
    if (opt.known && !opt.known(id)) throw new Error(`unknown item id ${id} (not in the target items.otb)`);
    used[id] = (used[id] ?? 0) + 1;
    return id;
  };

  const tiles: Tile[] = [];
  const temples: Position[] = [];
  const npcs: GenerateResult["npcs"] = [];
  const labelled: GenerateResult["labelled"] = [];
  const excused: Position[] = [];
  const targets: GenerateResult["targets"] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = cell(x, y);
      if (c === " ") continue;
      const e = entry(c);
      const pos = { x: cfg.origin.x + x, y: cfg.origin.y + y, z: cfg.origin.z };
      const items: Item[] = [];
      const ground = e.ground ?? (e.wall ? cfg.wallGround : undefined);
      if (ground !== undefined) items.push({ id: use(ground), attrs: [], items: [], inline: true });
      let orient: "H" | "V" | undefined;
      if (e.wall) {
        const key = SIDES.filter(([, dx, dy]) => isWall(x + dx, y + dy)).map(([s]) => s).join("");
        const p = wallPiece(cfg.wallSet, key);
        orient = p.orient;
        items.push({ id: use(p.id), attrs: [], items: [] });
      }
      for (const li of e.items ?? []) {
        let id = li.id;
        if (li.onWall) {
          if (!orient) throw new Error(`cell "${c}" at ${x},${y}: wall-mounted item needs a straight wall`);
          id = li.onWall[orient];
          if (id === undefined) throw new Error(`cell "${c}" at ${x},${y}: no ${orient} variant for the wall-mounted item`);
        }
        if (id === undefined) throw new Error(`cell "${c}": legend item without id`);
        const attrs: ItemAttr[] = [];
        if (li.aid !== undefined) attrs.push({ id: ATTR.ACTION_ID, value: li.aid });
        if (li.depotId !== undefined) attrs.push({ id: ATTR.DEPOT_ID, value: li.depotId });
        if (li.text !== undefined) attrs.push({ id: ATTR.TEXT, value: li.text });
        items.push({ id: use(id), attrs, items: [] });
      }
      if (e.temple) temples.push(pos);
      if (e.npc) npcs.push({ name: e.npc.name, pos, ...(e.npc.direction !== undefined ? { direction: e.npc.direction } : {}) });
      if (e.unreachableOk) excused.push(pos);
      if (e.target) targets.push({ ...e.target, pos });
      if (e.label) labelled.push({ label: e.label, pos, ids: items.map((i) => i.id) });
      const t: Tile = { ...pos, items };
      if (cfg.protectionZone) t.flags = TILEFLAG.PROTECTIONZONE;
      tiles.push(t);
    }
  }
  if (temples.length !== 1) throw new Error(`layout needs exactly one temple cell, found ${temples.length}`);
  const temple = temples[0]!;
  const map: OtbmMap = {
    identifier: new Uint8Array(4),
    rootType: 0,
    version: 2,
    width: cfg.origin.x + w,
    height: cfg.origin.y + h,
    itemsMajor: cfg.itemsMajor ?? 3,
    itemsMinor: cfg.itemsMinor ?? 20,
    rootExtra: new Uint8Array(0),
    mapDataType: 2,
    attrs: [
      { id: ATTR.DESCRIPTION, value: `${cfg.name} (generated by tools/otbm-slice)` },
      { id: ATTR.EXT_SPAWN_FILE, value: cfg.spawnFile ?? "lobby-spawn.xml" },
      { id: ATTR.EXT_HOUSE_FILE, value: cfg.houseFile ?? "lobby-house.xml" },
    ],
    nodes: [
      ...groupTilesIntoAreas(tiles).map((area) => ({ kind: "area" as const, area })),
      { kind: "towns", towns: [{ id: cfg.town.id, name: cfg.town.name, temple }] },
    ],
  };
  return { map, temple, npcs, size: { w, h }, tiles: tiles.length, itemsUsed: used, labelled, excused, targets };
}

export interface ClosedAreaReport {
  ok: boolean;
  tiles: number;
  standable: number;
  reachableFromTemple: number;
  unreachable: Position[];
  /** Standable tiles excused from the reachability check. */
  excused: number;
  nonPz: Position[];
  /** Standable tiles with a missing neighbour (the void): the room is not closed. */
  openEdges: Position[];
  /** Floor changes, ladders, holes, teleports: a closed lobby has none. */
  exits: { pos: Position; itemId: number; classes: string[] }[];
  /** Per named target, in first-seen order: reached from the temple, and (allSides) which sides are. */
  targets: TargetReport[];
}

export interface TargetReport {
  name: string;
  tiles: number;
  reached: boolean;
  sides?: { N: boolean; E: boolean; S: boolean; W: boolean };
}

function checkTargets(targets: GenerateResult["targets"], reached: (x: number, y: number, z: number) => boolean): TargetReport[] {
  const groups = new Map<string, GenerateResult["targets"]>();
  for (const t of targets) groups.set(t.name, [...(groups.get(t.name) ?? []), t]);
  return [...groups].map(([name, ts]) => {
    const within = Math.max(...ts.map((t) => t.within ?? 1));
    let hit = false;
    for (const t of ts) {
      for (let dx = -within; dx <= within && !hit; dx++) for (let dy = -within; dy <= within && !hit; dy++) hit = reached(t.pos.x + dx, t.pos.y + dy, t.pos.z);
    }
    const r: TargetReport = { name, tiles: ts.length, reached: hit };
    if (ts.some((t) => t.allSides)) {
      const xs = ts.map((t) => t.pos.x), ys = ts.map((t) => t.pos.y), z = ts[0]!.pos.z;
      const [x1, x2, y1, y2] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const row = (y: number) => { for (let x = x1; x <= x2; x++) if (reached(x, y, z)) return true; return false; };
      const col = (x: number) => { for (let y = y1; y <= y2; y++) if (reached(x, y, z)) return true; return false; };
      r.sides = { N: row(y1 - 1), E: col(x2 + 1), S: row(y2 + 1), W: col(x1 - 1) };
    }
    return r;
  });
}

/** Closed-room checks for a generated area: PZ everywhere, no exits, temple reachable from every floor tile and from
 *  every declared target (board, shops, depot). */
export function checkClosedArea(map: OtbmMap, temple: Position, cat: Catalog, opt: { excused?: Position[]; targets?: GenerateResult["targets"] } = {}): ClosedAreaReport {
  const excusedKeys = new Set((opt.excused ?? []).map((p) => `${p.x},${p.y},${p.z}`));
  const tiles = [...allTiles(map)];
  const walker = new Walker(tiles, cat);
  const reach = reachable(walker, cat, temple);
  const r: ClosedAreaReport = { ok: false, tiles: tiles.length, standable: 0, reachableFromTemple: 0, unreachable: [], excused: 0, nonPz: [], openEdges: [], exits: [], targets: [] };
  const exitClasses = new Set(["floorchange-down", "floorchange-up", "ladder", "rope-spot", "rope-hole", "shovel-hole", "use-down", "teleport"]);
  for (const t of tiles) {
    const pos = { x: t.x, y: t.y, z: t.z };
    if (((t.flags ?? 0) & TILEFLAG.PROTECTIONZONE) === 0) r.nonPz.push(pos);
    for (const it of t.items) {
      const cls = cat.classes(it.id).filter((c) => exitClasses.has(c));
      if (cls.length || getTele(it)) r.exits.push({ pos, itemId: it.id, classes: cls.length ? cls : ["teleport"] });
    }
    if (!walker.standable(t)) continue;
    r.standable++;
    if (reach.has(pos)) r.reachableFromTemple++;
    else if (excusedKeys.has(`${pos.x},${pos.y},${pos.z}`)) r.excused++;
    else r.unreachable.push(pos);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      if ((dx || dy) && !walker.tile(t.x + dx, t.y + dy, t.z)) {
        r.openEdges.push(pos);
        dx = dy = 2;
      }
    }
  }
  // non-PZ is only reported for standable tiles
  const standableKeys = new Set(tiles.filter((t) => walker.standable(t)).map((t) => `${t.x},${t.y},${t.z}`));
  r.nonPz = r.nonPz.filter((p) => standableKeys.has(`${p.x},${p.y},${p.z}`));
  const reached = (x: number, y: number, z: number) => {
    const t = walker.tile(x, y, z);
    return t !== undefined && walker.standable(t) && reach.has({ x, y, z });
  };
  r.targets = checkTargets(opt.targets ?? [], reached);
  const targetsOk = r.targets.every((t) => t.reached && (!t.sides || Object.values(t.sides).every(Boolean)));
  r.ok = r.unreachable.length === 0 && r.nonPz.length === 0 && r.openEdges.length === 0 && r.exits.length === 0 && targetsOk;
  return r;
}

function getTele(it: Item): boolean {
  return it.attrs.some((a) => a.id === ATTR.TELE_DEST);
}

const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/'/g, "&apos;");

/** One spawn (radius 1) per NPC, centred on the NPC's spot. */
export function spawnXml(npcs: GenerateResult["npcs"]): string {
  const lines = ['<?xml version="1.0"?>', "<spawns>"];
  for (const n of npcs) {
    lines.push(`\t<spawn centerx="${n.pos.x}" centery="${n.pos.y}" centerz="${n.pos.z}" radius="1">`);
    lines.push(`\t\t<npc name="${xmlEsc(n.name)}" x="0" y="0" z="${n.pos.z}" spawntime="60"${n.direction !== undefined ? ` direction="${n.direction}"` : ""} />`);
    lines.push("\t</spawn>");
  }
  lines.push("</spawns>", "");
  return lines.join("\n");
}

export function houseXml(): string {
  return '<?xml version="1.0"?>\n<houses>\n</houses>\n';
}
