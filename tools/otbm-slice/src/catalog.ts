/**
 * Item classification used by inspect/verify. Built at runtime from a datapack (items.xml +
 * the TFS Lua/XML id lists), never from data embedded in this repo.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseItemsOtb } from "./itemsotb.ts";
import { parseItemsXml, type XmlItem } from "./itemsxml.ts";

const FLAG_BLOCK_SOLID = 1 << 0;

export type ItemClass =
  | "floorchange-down"
  | "floorchange-up"
  | "ladder"
  | "use-down"
  | "rope-spot"
  | "rope-hole"
  | "shovel-hole"
  | "pick-ground"
  | "scythe-cut"
  | "machete-cut"
  | "teleport"
  | "door"
  | "door-locked"
  | "door-quest"
  | "door-level"
  | "key"
  | "lever"
  | "container"
  | "depot";

export interface Catalog {
  name(id: number): string | undefined;
  classes(id: number): ItemClass[];
  floorChangeDir(id: number): string | undefined;
  has(id: number): boolean;
  /** Blocks movement (items.otb FLAG_BLOCK_SOLID). */
  blocks(id: number): boolean;
  /** TFS actionIds.pickHole: pick ground with this action id turns into a hole (default 105). */
  pickHoleAid: number;
  /**
   * items.xml decayTo + duration (> 0): TFS decays such an item on its own (Item::canDecay; to = 0 removes it). Map
   * items lose their unique id in a template, so in a slot they decay too (patch 0001 starts it at load and reset).
   */
  decay(id: number): { to: number; duration: number } | undefined;
}

/** TFS data/lib/core/actionids.lua: pickHole = 105 (100 is sandHole, a shovel aid on desert sand). */
export const TFS_PICK_HOLE_AID = 105;

export interface CatalogSources {
  xml: Map<number, XmlItem>;
  ropeSpots?: number[];
  ropeHoles?: number[];
  shovelHoles?: number[];
  /** Grounds a pick turns into a hole when they carry the pick-hole action id (TFS groundIds). */
  pickGrounds?: number[];
  /** Blocking items a scythe cuts down (wheat). */
  scytheCuts?: number[];
  /** Blocking items a machete cuts (TFS actions.lua jungleGrass keys and wildGrowth). */
  macheteCuts?: number[];
  /** TFS global.lua door tables: lockedDoors (a key with the door's aid opens them), closedQuestDoors (open only
   * with storage[aid] set), closedLevelDoors + openLevelDoors (level >= aid - 1000). */
  lockedDoors?: number[];
  questDoors?: number[];
  levelDoors?: number[];
  /** TFS global.lua keys. */
  keys?: number[];
  /** TFS actionIds.pickHole. Default 105. */
  pickHoleAid?: number;
  /** "Use" items that move the player one floor up (ladders). */
  ladders?: number[];
  /** "Use" items that move the player one floor down (sewer grates, trapdoors). */
  useDown?: number[];
  /** Explicit lever ids. When omitted, items named "lever" count as levers. */
  levers?: number[];
  /** Server ids whose items.otb flags include FLAG_BLOCK_SOLID. */
  blocking?: Set<number>;
}

export function buildCatalog(src: CatalogSources): Catalog {
  const extra = new Map<number, Set<ItemClass>>();
  const add = (ids: number[] | undefined, c: ItemClass) => {
    for (const id of ids ?? []) {
      let s = extra.get(id);
      if (!s) extra.set(id, (s = new Set()));
      s.add(c);
    }
  };
  add(src.ropeSpots, "rope-spot");
  add(src.ropeHoles, "rope-hole");
  add(src.shovelHoles, "shovel-hole");
  add(src.pickGrounds, "pick-ground");
  add(src.scytheCuts, "scythe-cut");
  add(src.macheteCuts, "machete-cut");
  add(src.lockedDoors, "door-locked");
  add(src.questDoors, "door-quest");
  add(src.levelDoors, "door-level");
  add(src.keys, "key");
  add(src.ladders, "ladder");
  add(src.useDown, "use-down");
  add(src.levers, "lever");
  const cache = new Map<number, ItemClass[]>();
  return {
    name: (id) => src.xml.get(id)?.name,
    has: (id) => src.xml.has(id),
    blocks: (id) => src.blocking?.has(id) ?? false,
    pickHoleAid: src.pickHoleAid ?? TFS_PICK_HOLE_AID,
    decay(id) {
      const a = src.xml.get(id)?.attributes;
      if (!a || a.decayto === undefined) return undefined;
      const duration = Number(a.duration ?? 0);
      return duration > 0 ? { to: Number(a.decayto), duration } : undefined;
    },
    floorChangeDir: (id) => src.xml.get(id)?.floorchange,
    classes(id) {
      const hit = cache.get(id);
      if (hit) return hit;
      const s = new Set<ItemClass>(extra.get(id) ?? []);
      const x = src.xml.get(id);
      if (x) {
        if (x.floorchange === "down") s.add("floorchange-down");
        else if (x.floorchange) s.add("floorchange-up");
        if (x.type === "teleport") s.add("teleport");
        if (x.type === "door") s.add("door");
        if (x.type === "depot") s.add("depot");
        if (x.type === "container" || x.containerSize !== undefined) s.add("container");
        if (!src.levers && /\blever\b/i.test(x.name)) s.add("lever");
      }
      const r = [...s];
      cache.set(id, r);
      return r;
    },
  };
}

export function parseLuaIdList(lua: string, name: string): number[] {
  const re = new RegExp(`(?:^|[^\\w.])${name}\\s*=\\s*\\{([^}]*)\\}`, "m");
  const m = re.exec(lua);
  if (!m) return [];
  return m[1]!
    .replace(/--[^\n]*/g, "")
    .split(/[,\s]+/)
    .filter((s) => /^\d+$/.test(s))
    .map(Number);
}

/** Keys of a Lua table literal written as `name = { [id] = value, ... }` (e.g. actions.lua jungleGrass). */
export function parseLuaKeyList(lua: string, name: string): number[] {
  const re = new RegExp(`(?:^|[^\\w.])${name}\\s*=\\s*\\{([^}]*)\\}`, "m");
  const m = re.exec(lua);
  if (!m) return [];
  return [...m[1]!.replace(/--[^\n]*/g, "").matchAll(/\[\s*(\d+)\s*\]\s*=/g)].map((x) => Number(x[1]));
}

/** `name = 105` inside a Lua table (lib/core/actionids.lua). */
export function parseLuaNumberField(lua: string, name: string): number | undefined {
  const m = new RegExp(`(?:^|[^\\w.])${name}\\s*=\\s*(\\d+)`, "m").exec(lua);
  return m ? Number(m[1]) : undefined;
}

export function parseTeleportActionIds(actionsXml: string): number[] {
  const out: number[] = [];
  for (const m of actionsXml.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<action\b([^>]*)\/?>/g)) {
    const a = m[1]!;
    if (!/script="other\/teleport\.lua"/.test(a)) continue;
    const id = /\bitemid="(\d+)"/.exec(a);
    const from = /\bfromid="(\d+)"/.exec(a);
    const to = /\btoid="(\d+)"/.exec(a);
    if (id) out.push(Number(id[1]));
    else if (from && to) for (let i = Number(from[1]); i <= Number(to[1]); i++) out.push(i);
  }
  return out;
}

/** The datapack files loadDatapackCatalog reads (relative to the data dir). Every one must exist and be non-empty. */
export const DATAPACK_FILES = [
  "items/items.xml",
  "items/items.otb",
  "global.lua",
  "actions/lib/actions.lua",
  "actions/actions.xml",
  "actions/scripts/other/teleport.lua",
  "lib/core/actionids.lua",
] as const;

/** How to get the pinned datapack (CLAUDE.md: upstreams are fetched, never copied). */
export const DATAPACK_FIX = "fetch the pinned upstream with `bash scripts/fetch-upstream.sh tfs` (or pass --datapack DIR)";

/** Read a datapack file; a missing or empty one is a hard error (an empty catalog makes every route "not found"). */
export function readDatapackFile(dataDir: string, rel: string): Buffer {
  const path = resolve(dataDir, rel);
  const buf = existsSync(path) ? readFileSync(path) : undefined;
  if (!buf || buf.length === 0) throw new Error(`TFS datapack file ${buf ? "empty" : "missing"}: ${path}; ${DATAPACK_FIX}`);
  return buf;
}

/** Load a catalog from a TFS datapack directory (e.g. third_party/tfs/data). Fails hard on missing data. */
export function loadDatapackCatalog(dataDir: string): Catalog {
  if (!existsSync(dataDir)) throw new Error(`TFS datapack directory missing: ${resolve(dataDir)}; ${DATAPACK_FIX}`);
  const read = (p: string) => readDatapackFile(dataDir, p).toString("latin1");
  /** A table the catalog relies on must parse to something, or the file is not the datapack we pin. */
  const need = <T,>(file: string, table: string, v: T[] | T | undefined): T[] | T => {
    if (v === undefined || (Array.isArray(v) && v.length === 0)) {
      throw new Error(`TFS datapack file ${resolve(dataDir, file)} has no ${table}; ${DATAPACK_FIX}`);
    }
    return v;
  };
  const xml = parseItemsXml(read("items/items.xml"));
  if (xml.size === 0) need("items/items.xml", "<item> entries", [] as number[]);
  const global = read("global.lua");
  const actionsLib = read("actions/lib/actions.lua");
  const actionsXml = read("actions/actions.xml");
  const actionIdsLua = read("lib/core/actionids.lua");
  const teleportLua = read("actions/scripts/other/teleport.lua");
  const useIds = need("actions/actions.xml", "other/teleport.lua actions", parseTeleportActionIds(actionsXml)) as number[];
  const up = need("actions/scripts/other/teleport.lua", "upFloorIds", parseLuaIdList(teleportLua, "upFloorIds")) as number[];
  const otb = parseItemsOtb(readDatapackFile(dataDir, "items/items.otb"));
  if (otb.items.size === 0) need("items/items.otb", "items", [] as number[]);
  const blocking = new Set<number>();
  for (const it of otb.items.values()) if (it.flags & FLAG_BLOCK_SOLID) blocking.add(it.serverId);
  const list = (file: string, src: string, name: string) => need(file, name, parseLuaIdList(src, name)) as number[];
  const G = "global.lua";
  const A = "actions/lib/actions.lua";
  return buildCatalog({
    xml,
    blocking,
    ropeSpots: list(G, global, "ropeSpots"),
    ropeHoles: list(A, actionsLib, "holeId"),
    shovelHoles: list(A, actionsLib, "holes"),
    pickGrounds: list(A, actionsLib, "groundIds"),
    // onUseScythe (actions/lib/actions.lua): wheat 2739 becomes cut wheat 2737 plus a bunch of wheat
    scytheCuts: [2739],
    // onUseMachete (actions/lib/actions.lua): jungle grass transforms, wild growth is removed
    macheteCuts: [...(need(A, "jungleGrass", parseLuaKeyList(actionsLib, "jungleGrass")) as number[]), ...list(A, actionsLib, "wildGrowth")],
    // door tables (TFS scripts/actions/others/doors.lua reads them from global.lua)
    lockedDoors: list(G, global, "lockedDoors"),
    questDoors: list(G, global, "closedQuestDoors"),
    levelDoors: [...list(G, global, "closedLevelDoors"), ...list(G, global, "openLevelDoors")],
    keys: list(G, global, "keys"),
    pickHoleAid: need("lib/core/actionids.lua", "pickHole", parseLuaNumberField(actionIdsLua, "pickHole")) as number,
    // other/teleport.lua: ids in upFloorIds go one floor up, every other id it handles goes down
    ladders: useIds.filter((id) => up.includes(id)),
    useDown: useIds.filter((id) => !up.includes(id)),
  });
}
