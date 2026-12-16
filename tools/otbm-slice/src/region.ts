/**
 * Region extraction config (content/regions/<task>.json). All positions are in SOURCE map
 * coordinates (the master map), so they can be checked against `inspect` output directly.
 */
import { readFileSync } from "node:fs";
import { boundsOf, inAny, parseBoxes, shiftBox, type Box } from "./geometry.ts";
import type { Position } from "./otbm.ts";
import { loadAidMap, validateAidRule, type AidMap, type AidRule } from "./aidmap.ts";
import { isTool, type ScriptedEdge, type ScriptedVia, type Tool } from "./reach.ts";

export interface ObjectiveSpec {
  /** 1..98; the objective's action id is 40000 + taskIndex*100 + n. */
  n: number;
  label: string;
  pos: Position;
  /** Item to tag. Default: the topmost item on the tile that carries a unique id. */
  itemId?: number;
  /** Remove container contents (the original reward). Default true. */
  clearContents?: boolean;
  kind?: string;
  /**
   * Replace the stamped item with this id (keeping the aid). For quest corpses whose 8.60 id decays: TFS starts the
   * decay of every map item without a unique id (Item::canDecay), and the template strips them (Deeper Fibula).
   */
  swapTo?: number;
}

export interface RequiredSpec {
  label: string;
  pos: Position;
  itemId?: number;
  aid?: number;
  /** Item may sit inside a container on that tile. */
}

export interface ExitSpec {
  pos: Position;
  itemId: number;
  reason: string;
}

/**
 * A passage closed in-world (user rule 2026-10-22: restrict the map by closing passages, not by black borders). Stamped
 * with the exit action id like an exit; the server refuses it with `message` and the player stays put: stepping onto a
 * floor change whose landing is outside the template (stairs, holes, ramps), or using a ladder, grate or door.
 */
export interface BlockedTransitionSpec {
  label: string;
  pos: Position;
  itemId: number;
  /** What the player reads when the server refuses it, e.g. "The way up is closed during this task." */
  message: string;
  reason: string;
}

/** A new text for a blackboard, sign or book in the template (texts are ours to write). */
export interface TextEditSpec {
  pos: Position;
  itemId: number;
  text: string;
  reason: string;
}

export interface KitSpec {
  item: string;
  itemId?: number;
  count: number;
  per: "member" | "party";
}

/** A tool the route needs (user U6: players bring their own; nothing is handed out). Same shape as the task data. */
export interface ToolSpec {
  itemId: number;
  name: string;
}

export interface RouteSpec {
  label: string;
  /** Default: the start position. */
  from?: Position;
  to: Position;
  /** Goal counts as reached within this distance on its floor (default 1, e.g. 3 for an NPC). */
  within?: number;
}

/** One task-local spawn (source coordinates). Same shape in the report as a map spawn: radius 1, centred on itself. */
export interface SpawnAddSpec {
  name: string;
  pos: Position;
  /** Seconds; default 60 (every spawn in the 7.72 data). */
  spawntime?: number;
  reason: string;
}

export interface ItemSwapSpec {
  pos: Position;
  from: number;
  to: number;
  reason: string;
}

export interface LeverGateSpec {
  label: string;
  lever: Position;
  gate: Position;
  /** The blocking item on the gate tile. */
  itemId: number;
  reason: string;
}

/**
 * A transition a TibiaWeb script makes (wave B B6, MAINLAND §4.2 item 3). Source coordinates. `verify` and `route`
 * walk it (src/reach.ts ScriptedEdge has the exact semantics):
 *  - via "lever":  the lever moves whoever stands on from[i] to to[i] (the Annihilator's four tiles); no `from` = the
 *                  puller goes to to[0];
 *  - via "portal": stepping on from[i] (a teleport without a map destination) goes to to[i]; with `lever`, only after
 *                  that lever was pulled (a lever-activated portal: the Demon Helmet exit);
 *  - via "use":    using the item on from[i] goes to to[i].
 * `aid` is the action id the server script registers: on the lever (via lever, or a portal with a lever), else on an
 * item of from[0]. With an aid map it must be classified `script`, or be one of the task's objective aids.
 */
export interface ScriptedTransitionSpec {
  label: string;
  via: ScriptedVia;
  from?: Position | Position[];
  to: Position | Position[];
  lever?: Position;
  aid?: number;
  reason: string;
}

export const SCRIPTED_VIAS: readonly ScriptedVia[] = ["lever", "portal", "use"];

const asList = (v: Position | Position[] | undefined): Position[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

/** The spec as a walker edge, with every position mapped by `map` (e.g. toTemplate). */
export function scriptedEdge(t: ScriptedTransitionSpec, map: (p: Position) => Position = (p) => p): ScriptedEdge {
  const e: ScriptedEdge = { label: t.label, via: t.via, from: asList(t.from).map(map), to: asList(t.to).map(map) };
  if (t.lever) e.lever = map(t.lever);
  return e;
}

export interface RegionConfig {
  id: string;
  taskIndex: number;
  title: string;
  /** "x1,y1,z1:x2,y2,z2" boxes, source coordinates. */
  boxes: string[];
  start: Position;
  objectives: ObjectiveSpec[];
  required: RequiredSpec[];
  exits: ExitSpec[];
  /** Passages closed in-world with a message (stamped like exits; see BlockedTransitionSpec). */
  blockedTransitions?: BlockedTransitionSpec[];
  /** New texts for blackboards, signs and books. */
  textEdits?: TextEditSpec[];
  /** Tools the route needs; `verify` and the reachability checks walk with them (rope, shovel, pick, scythe, machete). */
  requiredTools?: ToolSpec[];
  /** DEPRECATED (user U6: no task kit). Still read as requiredTools; a config may not have both. */
  kit?: KitSpec[];
  /** Quest containers (they carried a unique id) whose contents stay, e.g. a key corpse. */
  keepContents?: Position[];
  /** Balance: spawns to leave out of the template's spawn table (by name and source position). */
  spawnRemove?: { name: string; pos: Position; reason: string }[];
  /** Task-local spawns added to the template's spawn table (e.g. the real 8.60 counts the 7.72 map lacks). */
  spawnAdd?: SpawnAddSpec[];
  /** Empty every container, not only quest containers (default true: map loot would be farmable). */
  clearAllContainers?: boolean;
  /** Action ids to remove everywhere (scripts that only exist on the mainland server). */
  stripAids?: number[];
  /**
   * Blocking items a lever script moves away (the Bear Room stone). `verify` checks the lever and the gate item exist
   * and the lever is reachable, then walks the gate tile as passable (like doors: the script itself is game code).
   */
  leverGates?: LeverGateSpec[];
  /**
   * Items to put into the template that the source map lacks (a key for a key door: verify then lets the door pass).
   * `into` = the id of a container on that tile to put it in; else on top of the tile.
   */
  addItems?: { label: string; pos: Position; itemId: number; aid?: number; into?: number; reason: string }[];
  /**
   * Non-objective items replaced by another id, contents and attributes kept (wave B B6a): a decaying container that
   * holds a required item, e.g. the Katana key corpse. Objectives use their own `swapTo`.
   */
  swapItems?: { label: string; pos: Position; itemId: number; to: number; reason: string }[];
  /** Transitions a TibiaWeb script makes (levers that move the party, scripted and lever-activated portals). */
  scriptedTransitions?: ScriptedTransitionSpec[];
  /** A raid (wave B B6): the build report's slot advice caps raids at 2 slots (MAINLAND §4.1). */
  raid?: boolean;
  /** Extra reachability checks (every objective is checked automatically). */
  routes?: RouteSpec[];
  /**
   * Highest level door (TFS aid 1000 + level) the routes may cross (DECISIONS L31 W2). Default 0: none. `verify` lists
   * every level door on a route and fails when a route can only be walked through a higher one.
   */
  levelGate?: number;
  /** Instance slots the server loads for this template (TwSlots); default: the server's TW_SLOTS_PER_TASK. */
  slots?: number;
  /**
   * Item swaps at single positions, applied by annotate before anything else (e.g. a 7.72 door that converted to a
   * TFS locked door with no key aid becomes the plain closed door the source server opened). verify checks each swap.
   */
  itemSwaps?: ItemSwapSpec[];
  /** Source-map action-id classification, data/<aidMap>-aids.json (src/aidmap.ts). Turns on strict aid checks. */
  aidMap?: string;
  /** Per-region overrides of the aid map, by aid. */
  aidOverrides?: Record<string, AidRule>;
  notes?: string[];
  /** Optional extra information kept with the config (planned vs verified, etc.). */
  [extra: string]: unknown;
}

export interface ResolvedRegion extends RegionConfig {
  origin: { x: number; y: number };
  parsedBoxes: Box[];
  requiredTools: ToolSpec[];
  /** The loaded aid map (when `aidMap` is set). */
  aidRules?: AidMap;
}

/** The tools the route walker may use, from the region's requiredTools (by name). */
export function routeTools(cfg: ResolvedRegion): Tool[] {
  return cfg.requiredTools.map((t) => t.name.toLowerCase()).filter(isTool);
}

function resolveTools(cfg: RegionConfig): ToolSpec[] {
  if (cfg.requiredTools !== undefined && cfg.kit !== undefined) throw new Error("region has both requiredTools and the deprecated kit; keep requiredTools");
  if (cfg.requiredTools === undefined) {
    return (cfg.kit ?? []).map((k) => ({ itemId: k.itemId ?? 0, name: k.item }));
  }
  cfg.requiredTools.forEach((t, i) => {
    if (!Number.isInteger(t.itemId) || t.itemId < 1) throw new Error(`requiredTools[${i + 1}].itemId must be a positive integer`);
    if (typeof t.name !== "string" || t.name === "") throw new Error(`requiredTools[${i + 1}].name must be a non-empty string`);
  });
  return cfg.requiredTools.map((t) => ({ itemId: t.itemId, name: t.name }));
}

export const OBJECTIVE_AID_BASE = 40000;
export const EXIT_N = 99;

export function objectiveAid(taskIndex: number, n: number): number {
  if (!Number.isInteger(n) || n < 1 || n > 98) {
    throw new Error(`objective number ${n} must be 1..98 (${EXIT_N} is reserved for exits)`);
  }
  return OBJECTIVE_AID_BASE + taskIndex * 100 + n;
}

export function exitAid(taskIndex: number): number {
  return OBJECTIVE_AID_BASE + taskIndex * 100 + EXIT_N;
}

export function toTemplate(p: Position, origin: { x: number; y: number }): Position {
  return { x: p.x - origin.x, y: p.y - origin.y, z: p.z };
}

export function toSource(p: Position, origin: { x: number; y: number }): Position {
  return { x: p.x + origin.x, y: p.y + origin.y, z: p.z };
}

/** `aidMaps`: aid maps by name, instead of data files (tests). */
export function validateRegionConfig(cfg: RegionConfig, opt: { aidMaps?: Record<string, AidMap> } = {}): ResolvedRegion {
  if (!/^[a-z0-9_]+$/.test(cfg.id)) throw new Error(`region id "${cfg.id}" must be [a-z0-9_]+`);
  if (!Number.isInteger(cfg.taskIndex) || cfg.taskIndex < 0 || cfg.taskIndex > 99) throw new Error("taskIndex must be 0..99");
  const parsedBoxes = parseBoxes(cfg.boxes);
  const b = boundsOf(parsedBoxes);
  const check = (p: Position, what: string) => {
    if (!inAny(p, parsedBoxes)) throw new Error(`${what} ${p.x},${p.y},${p.z} is outside every box`);
  };
  check(cfg.start, "start");
  const seen = new Set<number>();
  for (const o of cfg.objectives) {
    objectiveAid(cfg.taskIndex, o.n);
    if (seen.has(o.n)) throw new Error(`duplicate objective number ${o.n}`);
    seen.add(o.n);
    check(o.pos, `objective ${o.n}`);
    if (o.swapTo !== undefined) {
      if (!Number.isInteger(o.swapTo) || o.swapTo < 1) throw new Error(`objective ${o.n}: swapTo must be a positive integer item id`);
      if (o.swapTo === o.itemId) throw new Error(`objective ${o.n}: swapTo must differ from itemId ${o.itemId}`);
    }
  }
  for (const r of cfg.required) check(r.pos, `required "${r.label}"`);
  for (const e of cfg.exits) check(e.pos, "exit");
  (cfg.blockedTransitions ?? []).forEach((b, i) => {
    const where = `blockedTransitions[${i + 1}]`;
    if (typeof b.label !== "string" || b.label === "") throw new Error(`${where}.label must be a non-empty string`);
    if (typeof b.message !== "string" || b.message.trim() === "") throw new Error(`${where}.message must say why the way is closed`);
    if (typeof b.reason !== "string" || b.reason === "") throw new Error(`${where}.reason must be a non-empty string`);
    if (!Number.isInteger(b.itemId) || b.itemId < 1) throw new Error(`${where}.itemId must be a positive integer`);
    check(b.pos, where);
  });
  (cfg.textEdits ?? []).forEach((t, i) => {
    const where = `textEdits[${i + 1}]`;
    if (typeof t.text !== "string" || t.text === "") throw new Error(`${where}.text must be a non-empty string`);
    if (typeof t.reason !== "string" || t.reason === "") throw new Error(`${where}.reason must be a non-empty string`);
    if (!Number.isInteger(t.itemId) || t.itemId < 1) throw new Error(`${where}.itemId must be a positive integer`);
    check(t.pos, where);
  });
  (cfg.spawnAdd ?? []).forEach((a, i) => {
    if (typeof a.name !== "string" || a.name.trim() === "") throw new Error(`spawnAdd[${i + 1}].name must be a non-empty string`);
    if (a.spawntime !== undefined && (!Number.isInteger(a.spawntime) || a.spawntime < 1)) throw new Error(`spawnAdd[${i + 1}].spawntime must be a positive integer`);
    check(a.pos, `spawnAdd "${a.name}"`);
  });
  for (const r of cfg.routes ?? []) {
    check(r.to, `route "${r.label}" target`);
    if (r.from) check(r.from, `route "${r.label}" start`);
  }
  if (cfg.levelGate !== undefined && (!Number.isInteger(cfg.levelGate) || cfg.levelGate < 0 || cfg.levelGate > 999)) {
    throw new Error("levelGate must be an integer 0..999 (the highest level door the routes may cross)");
  }
  (cfg.scriptedTransitions ?? []).forEach((t, i) => {
    const where = `scriptedTransitions[${i + 1}]`;
    if (typeof t.label !== "string" || t.label === "") throw new Error(`${where}.label must be a non-empty string`);
    if (!SCRIPTED_VIAS.includes(t.via)) throw new Error(`${where}.via must be one of ${SCRIPTED_VIAS.join(", ")}`);
    if (typeof t.reason !== "string" || t.reason === "") throw new Error(`${where}.reason must say what the script does`);
    const from = asList(t.from);
    const to = asList(t.to);
    if (t.via === "lever" && !t.lever) throw new Error(`${where}: via "lever" needs the lever position`);
    if (t.via !== "lever" && from.length === 0) throw new Error(`${where}: via "${t.via}" needs from`);
    if (to.length === 0) throw new Error(`${where}.to needs a position`);
    if (to.length !== 1 && to.length !== from.length) throw new Error(`${where}.to must be one position or one per from (${from.length})`);
    if (t.aid !== undefined && (!Number.isInteger(t.aid) || t.aid < 1 || t.aid > 65535)) throw new Error(`${where}.aid must be an action id 1..65535`);
    from.forEach((p, j) => check(p, `${where}.from[${j + 1}]`));
    to.forEach((p, j) => check(p, `${where}.to[${j + 1}]`));
    if (t.lever) check(t.lever, `${where}.lever`);
  });
  if (cfg.raid !== undefined && typeof cfg.raid !== "boolean") throw new Error("raid must be a boolean");
  (cfg.addItems ?? []).forEach((a, i) => {
    const where = `addItems[${i + 1}]`;
    if (typeof a.label !== "string" || a.label === "") throw new Error(`${where}.label must be a non-empty string`);
    if (typeof a.reason !== "string" || a.reason === "") throw new Error(`${where}.reason must say why the item is added`);
    if (!Number.isInteger(a.itemId) || a.itemId < 1) throw new Error(`${where}.itemId must be a positive integer`);
    if (a.aid !== undefined && (!Number.isInteger(a.aid) || a.aid < 1 || a.aid > 65535)) throw new Error(`${where}.aid must be an action id 1..65535`);
    if (a.into !== undefined && (!Number.isInteger(a.into) || a.into < 1)) throw new Error(`${where}.into must be an item id`);
    check(a.pos, `${where}`);
  });
  (cfg.swapItems ?? []).forEach((a, i) => {
    const where = `swapItems[${i + 1}]`;
    if (typeof a.label !== "string" || a.label === "") throw new Error(`${where}.label must be a non-empty string`);
    if (typeof a.reason !== "string" || a.reason === "") throw new Error(`${where}.reason must say why the item is swapped`);
    if (!Number.isInteger(a.itemId) || a.itemId < 1) throw new Error(`${where}.itemId must be a positive integer`);
    if (!Number.isInteger(a.to) || a.to < 1) throw new Error(`${where}.to must be a positive integer item id`);
    if (a.to === a.itemId) throw new Error(`${where}.to must differ from itemId ${a.itemId}`);
    check(a.pos, `${where}`);
  });
  if (cfg.slots !== undefined && (!Number.isInteger(cfg.slots) || cfg.slots < 1 || cfg.slots > 64)) throw new Error("slots must be an integer 1..64");
  if (cfg.aidMap !== undefined && (typeof cfg.aidMap !== "string" || !/^[a-z0-9_-]+$/.test(cfg.aidMap))) {
    throw new Error(`aidMap "${String(cfg.aidMap)}" must name a data file: [a-z0-9_-]+`);
  }
  for (const [k, v] of Object.entries(cfg.aidOverrides ?? {})) {
    if (!/^\d+$/.test(k)) throw new Error(`aidOverrides key "${k}" must be an action id`);
    try {
      validateAidRule(v, `aidOverrides.${k}`, { from: Number(k), to: Number(k) });
    } catch (e) {
      throw new Error(e instanceof Error ? e.message : String(e));
    }
  }
  const resolved: ResolvedRegion = { ...cfg, origin: { x: b.minX, y: b.minY }, parsedBoxes, requiredTools: resolveTools(cfg) };
  if (cfg.aidMap !== undefined) resolved.aidRules = opt.aidMaps?.[cfg.aidMap] ?? loadAidMap(cfg.aidMap);
  return resolved;
}

export function templateBoxes(cfg: ResolvedRegion): Box[] {
  return cfg.parsedBoxes.map((b) => shiftBox(b, -cfg.origin.x, -cfg.origin.y));
}

export function loadRegionConfig(path: string): ResolvedRegion {
  return validateRegionConfig(JSON.parse(readFileSync(path, "utf8")) as RegionConfig);
}
