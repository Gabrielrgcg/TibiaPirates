import { annotate, type AnnotateReport } from "./annotate.ts";
import type { Catalog } from "./catalog.ts";
import { extractTiles } from "./extract.ts";
import { boundsOf, formatBox, inAny } from "./geometry.ts";
import { inspectTiles, tilesInBoxes, type Feature } from "./inspect.ts";
import { ATTR, allTiles, encodeMap, getAttr, openMap, type OtbmMap, type Position, type Tile } from "./otbm.ts";
import { AWARE_860, BOUNDARY_AID, BOUNDARY_MESSAGE, haloPositions, ringPositions, stampHalo, type StampReport } from "./halo.ts";
import { exitAid, routeTools, scriptedEdge, templateBoxes, toSource, toTemplate, type ResolvedRegion } from "./region.ts";
import { addSpawns, parseSpawnXml, removeSpawns, spawnsForTemplate, type TemplateSpawns } from "./spawns.ts";
import { reachable, Walker } from "./reach.ts";
import { verify, type VerifyReport } from "./verify.ts";
import { slotsAdvice, type SlotsAdvice } from "./memory.ts";
import { viewCheck, MAX_Z, SEA_FLOOR } from "./viewcheck.ts";
import type { Box } from "./geometry.ts";

export interface TemplateReport {
  id: string;
  taskIndex: number;
  title: string;
  origin: { x: number; y: number };
  size: { w: number; h: number; minZ: number; maxZ: number };
  boxes: string[];
  templateBoxes: string[];
  tiles: number;
  tilesByFloor: Record<number, number>;
  start: { source: Position; template: Position };
  objectives: AnnotateReport["objectives"];
  exits: AnnotateReport["exits"];
  strippedUids: AnnotateReport["strippedUids"];
  clearedContainers: AnnotateReport["clearedContainers"];
  strippedAids: AnnotateReport["strippedAids"];
  strippedHouseTiles: { pos: Position; houseId: number }[];
  /** Functional items left in the template (doors, levers, ladders, holes, keys, ...). */
  features: Feature[];
  /** Tools the route needs (user U6: players bring their own). */
  requiredTools: ResolvedRegion["requiredTools"];
  spawns: TemplateSpawns;
  /** Monsters standing on (or next to) a tile the party can reach. */
  reachableMonsters: Record<string, number>;
  /** Instance slots for this template (TwSlots reads it; absent = the server's TW_SLOTS_PER_TASK). */
  slots?: number;
  /** MAINLAND §4.1: MiB per slot at 280 B/tile and a suggested slot count (raids capped at 2). */
  memory: SlotsAdvice;
  /** Highest level door the routes may cross (DECISIONS L31 W2). */
  levelGate?: number;
  /** What the region's aid map did (strip / keep / port / script per item). */
  aidMap?: AnnotateReport["aidMap"];
  verify: VerifyReport;
  /**
   * The view check (user rule 2026-10-22): master-map tiles a player sees from a reachable tile that the template
   * lacks (a flat black cut). Source coordinates. `build --check` fails on any.
   */
  view: { ok: boolean; checked: number; viewers: number; cuts: number; grow: Record<number, { minX: number; maxX: number; minY: number; maxY: number }>; sample: { at: Position; from: Position }[] };
  /**
   * The edge barrier (user 2026-10-25): the halo (tiles carried only for the view) and its stamped tiles. The server's
   * step-in on `aid` sends a creature back where it came from, saying `message`, or the line at its position in
   * `lines` (template coordinates: landings of closed exits).
   */
  boundary: { aid: number; message: string; halo: number; stamped: number; solid: number; edge: number; strippedAids: number; strippedTeleports: number; lines: { pos: Position; message: string }[] };
}

const UP_STEP: Record<string, [number, number]> = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0], southalt: [0, 2], eastalt: [2, 0] };

/** What the server says when a player tries a closed exit that has no message of its own (by the item's class). */
export function defaultExitMessage(classes: readonly string[]): string {
  if (classes.some((c) => c === "floorchange-up" || c === "ladder" || c === "rope-spot")) return "The way up is closed during this task.";
  if (classes.some((c) => c === "floorchange-down" || c === "use-down" || c === "shovel-hole")) return "The way down is closed during this task.";
  if (classes.some((c) => c === "door" || c.startsWith("door-"))) return "This door stays shut during this task.";
  if (classes.includes("teleport")) return "This passage is closed during this task.";
  return "The way is closed during this task.";
}

/** Why a monster cannot be placed on this template tile (the same standability the route walker uses), if it can't. */
function spotProblem(w: Walker): (p: Position) => string | undefined {
  return (p) => {
    const t = w.tile(p.x, p.y, p.z);
    if (!t || t.items.length === 0) return "no tile or no ground there";
    if (!w.standable(t)) return "not walkable (a solid item on the tile)";
    if (w.floorDown(t) || w.upDir(t)) return "floor change (stairs, hole or ramp) on the tile";
    return undefined;
  };
}

/** What the pipeline scans of the master around the boxes: the halo's reach (view, floor shifts above and below). */
export function scanBoxes(boxes: Box[]): Box[] {
  const m = AWARE_860.halfW + SEA_FLOOR + 1;
  const n = AWARE_860.halfH + SEA_FLOOR + 1;
  return boxes.map((b) => ({ x1: b.x1 - m, y1: b.y1 - n, z1: b.z1 <= SEA_FLOOR ? 0 : b.z1, x2: b.x2 + m, y2: b.y2 + n, z2: Math.min(b.z2 + 2, MAX_Z) }));
}

interface Assembled {
  cfg: ResolvedRegion;
  ex: ReturnType<typeof extractTiles>;
  an: AnnotateReport;
  ver: VerifyReport;
  /** Reachable tiles, template coordinates. */
  reachable: Position[];
  halo: Set<string>;
  stamp: StampReport;
}

const pk = (p: Position) => `${p.x},${p.y},${p.z}`;

/** Extract the play boxes plus `halo` (source positions), annotate, make the halo scenery, verify. */
function assemble(inside: Tile[], haloTiles: Tile[], cfg0: ResolvedRegion, header: Omit<OtbmMap, "nodes">, catalog: Catalog): Assembled {
  const b = boundsOf(cfg0.parsedBoxes);
  for (const t of haloTiles) {
    b.minX = Math.min(b.minX, t.x);
    b.minY = Math.min(b.minY, t.y);
    b.maxX = Math.max(b.maxX, t.x);
    b.maxY = Math.max(b.maxY, t.y);
    b.minZ = Math.min(b.minZ, t.z);
    b.maxZ = Math.max(b.maxZ, t.z);
  }
  const cfg: ResolvedRegion = { ...cfg0, origin: { x: b.minX, y: b.minY } };
  const ex = extractTiles([...inside, ...haloTiles], cfg.parsedBoxes, header, `template ${cfg.id}`, b);
  const an = annotate(ex.map, cfg);
  const halo = new Set(haloTiles.map((t) => pk(toTemplate(t, cfg.origin))));
  const isHalo = (p: Position) => halo.has(pk(p));
  const stamp = stampHalo(allTiles(ex.map), isHalo, catalog);
  const walked: { reachable?: Position[] } = {};
  const ver = verify(ex.map, cfg, catalog, walked, { halo: isHalo });
  return { cfg, ex, an, ver, reachable: walked.reachable ?? [], halo, stamp };
}

export function buildTemplate(buf: Uint8Array, cfg0: ResolvedRegion, opt: { spawnXml: string; catalog: Catalog }): { bytes: Uint8Array; report: TemplateReport } {
  const header = openMap(buf).header;
  // one pass over the master: the boxes plus everything the client may draw around them
  const master = new Map<string, Tile>();
  const inside: Tile[] = [];
  for (const t of tilesInBoxes(buf, scanBoxes(cfg0.parsedBoxes))) {
    master.set(pk(t), t);
    if (inAny(t, cfg0.parsedBoxes)) inside.push(t);
  }
  const inPlay = (p: Position) => inAny(p, cfg0.parsedBoxes);
  // the play area alone first (what the party can reach), then the halo it sees; a halo can open a way the play area
  // alone didn't have (a hole landing in a box): then the halo grows with what is reachable now (at most 4 rounds)
  let built = assemble(inside, [], cfg0, header, opt.catalog);
  const seenFrom = new Map<string, Position>();
  for (let round = 0; round < 4; round++) {
    let grew = false;
    for (const q of built.reachable) {
      const s = toSource(q, built.cfg.origin);
      if (!seenFrom.has(pk(s))) {
        seenFrom.set(pk(s), s);
        grew = true;
      }
    }
    if (!grew) break;
    const halo = haloPositions({ reachable: seenFrom.values(), master: (p) => master.get(pk(p)), inPlay, catalog: opt.catalog });
    built = assemble(inside, halo.map((p) => master.get(pk(p))!), cfg0, header, opt.catalog);
  }
  const { cfg, ex, an, ver, halo, stamp } = built;
  const tb = templateBoxes(cfg);
  const walked = { reachable: built.reachable };
  if (an.missingObjectives.length) {
    for (const m of an.missingObjectives) ver.errors.push({ kind: "objective-not-annotated", pos: { x: -1, y: -1, z: -1 }, sourcePos: { x: -1, y: -1, z: -1 }, detail: `objective ${m.n} "${m.label}" not found by annotate` });
    ver.ok = false;
  }
  if (an.missingExits.length) {
    for (const m of an.missingExits) ver.errors.push({ kind: "exit-not-found", pos: m.pos, sourcePos: toSource(m.pos, cfg.origin), itemId: m.itemId, detail: "declared exit item not found" });
    ver.ok = false;
  }
  const allTilesList = ex.map.nodes.flatMap((n) => (n.kind === "area" ? n.area.tiles : []));
  const ins = inspectTiles(allTilesList, tb, opt.catalog);
  const bytes = encodeMap(ex.map);
  const allSpawns = spawnsForTemplate(parseSpawnXml(opt.spawnXml), tb, cfg.origin);
  const kept = cfg.spawnRemove?.length ? removeSpawns(allSpawns, cfg.spawnRemove) : allSpawns;
  const spawns = cfg.spawnAdd?.length ? addSpawns(kept, cfg.spawnAdd, cfg.origin, spotProblem(new Walker(allTilesList, opt.catalog))) : kept;
  const tools = routeTools(cfg);
  const scripted = (cfg.scriptedTransitions ?? []).map((t) => scriptedEdge(t, (p) => toTemplate(p, cfg.origin)));
  const gates = (cfg.leverGates ?? []).map((g) => ({ pos: toTemplate(g.gate, cfg.origin), itemId: g.itemId }));
  const reach = reachable(new Walker(allTilesList, opt.catalog, { scripted, gates, closedAid: exitAid(cfg.taskIndex), boundaryAid: BOUNDARY_AID }), opt.catalog, toTemplate(cfg.start, cfg.origin), { tools });
  const vc = viewCheck({ tiles: allTilesList, reachable: walked.reachable ?? reach.list, catalog: opt.catalog, view: AWARE_860, source: (q) => master.has(`${q.x + cfg.origin.x},${q.y + cfg.origin.y},${q.z}`) });
  const shift = (q: Position) => toSource(q, cfg.origin);
  const view: TemplateReport["view"] = {
    ok: vc.ok,
    checked: vc.checked,
    viewers: vc.viewers,
    cuts: vc.cuts.length,
    grow: Object.fromEntries(Object.entries(vc.grow).map(([z, g]) => [z, { minX: g.minX + cfg.origin.x, maxX: g.maxX + cfg.origin.x, minY: g.minY + cfg.origin.y, maxY: g.maxY + cfg.origin.y }])),
    sample: vc.cuts.slice(0, 10).map((c) => ({ at: shift(c.at), from: shift(c.from) })),
  };
  // every closed exit carries the line the server says (a blocked transition's own, else one by the item's class)
  const exits = an.exits.map((e) => (e.message !== undefined ? e : { ...e, message: defaultExitMessage(opt.catalog.classes(e.itemId)) }));
  // the edge barrier: stamped halo tiles; the ones next to a reachable tile are the edge a player can actually touch.
  // A closed exit whose landing is now a halo tile (TFS moves the player there, the exit tile's own step-in never runs)
  // keeps its line: the landing says it instead of the barrier's.
  const stampedAt = new Set<string>();
  for (const t of allTilesList) if (t.items[0] && getAttr(t.items[0], ATTR.ACTION_ID) === BOUNDARY_AID) stampedAt.add(pk(t));
  const reachList = walked.reachable ?? reach.list;
  const edge = ringPositions(reachList, (q) => !halo.has(pk(q))).filter((q) => stampedAt.has(pk(q))).length;
  const lines: { pos: Position; message: string }[] = [];
  const lined = new Set<string>();
  for (const e of exits) {
    const cls = opt.catalog.classes(e.itemId);
    const nominal: Position[] = [];
    if (cls.includes("floorchange-down") || cls.includes("use-down") || cls.includes("shovel-hole")) nominal.push({ x: e.pos.x, y: e.pos.y, z: e.pos.z + 1 });
    if (cls.includes("floorchange-up")) {
      const d = UP_STEP[opt.catalog.floorChangeDir(e.itemId) ?? ""] ?? [0, 0];
      nominal.push({ x: e.pos.x + d[0], y: e.pos.y + d[1], z: e.pos.z - 1 });
    }
    if (cls.includes("ladder") || cls.includes("rope-spot")) nominal.push({ x: e.pos.x, y: e.pos.y + 1, z: e.pos.z - 1 });
    for (const n of nominal) {
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const q = { x: n.x + dx, y: n.y + dy, z: n.z };
        if (!stampedAt.has(pk(q)) || lined.has(pk(q)) || !e.message) continue;
        lined.add(pk(q));
        lines.push({ pos: q, message: e.message });
      }
    }
  }
  const boundary: TemplateReport["boundary"] = { aid: BOUNDARY_AID, message: BOUNDARY_MESSAGE, halo: halo.size, stamped: stamp.stamped, solid: stamp.solid, edge, strippedAids: stamp.strippedAids, strippedTeleports: stamp.strippedTeleports, lines };
  const reachableMonsters: Record<string, number> = {};
  for (const m of spawns.monsters) {
    let ok = false;
    for (let dx = -1; dx <= 1 && !ok; dx++) for (let dy = -1; dy <= 1 && !ok; dy++) ok = reach.has({ x: m.pos.x + dx, y: m.pos.y + dy, z: m.pos.z });
    if (ok) reachableMonsters[m.name] = (reachableMonsters[m.name] ?? 0) + 1;
  }
  return {
    bytes,
    report: {
      id: cfg.id,
      taskIndex: cfg.taskIndex,
      title: cfg.title,
      origin: ex.origin,
      size: ex.size,
      boxes: cfg.boxes,
      templateBoxes: tb.map(formatBox),
      tiles: ex.tiles,
      tilesByFloor: ins.tilesByFloor,
      start: { source: cfg.start, template: toTemplate(cfg.start, cfg.origin) },
      objectives: an.objectives,
      exits,
      strippedUids: an.strippedUids,
      clearedContainers: an.clearedContainers,
      strippedAids: an.strippedAids,
      strippedHouseTiles: ex.strippedHouseTiles,
      features: ins.features.filter((f) => f.classes.some((c) => c !== "container") || f.aid !== undefined || f.teleDest !== undefined),
      requiredTools: cfg.requiredTools,
      spawns,
      reachableMonsters,
      memory: slotsAdvice(ex.tiles, { raid: cfg.raid === true }),
      ...(cfg.slots !== undefined ? { slots: cfg.slots } : {}),
      ...(cfg.levelGate !== undefined ? { levelGate: cfg.levelGate } : {}),
      ...(an.aidMap ? { aidMap: an.aidMap } : {}),
      verify: ver,
      view,
      boundary,
    },
  };
}

/** One row of the closed-map audit (`otbm-slice check`, user rule 2026-10-22). Source coordinates. */
export interface RegionAudit {
  id: string;
  ok: boolean;
  /** Floor changes, ladders and teleports that lead out of the template and aren't closed (no exit aid). */
  openExits: { kind: string; pos: Position; itemId?: number; detail: string }[];
  /** Closed exits and blocked transitions, with what the server says. */
  closedExits: { pos: Position; itemId: number; message: string }[];
  view: TemplateReport["view"];
  /** Every other verify error (unreachable objectives, missing items...). */
  otherErrors: number;
  /** Their kinds and a sample (the first 5). */
  otherSample: { kind: string; detail: string }[];
  boundary: TemplateReport["boundary"];
  tiles: number;
  memory: TemplateReport["memory"];
}

const OPEN_EXIT = /-outside$|^exit-not-stamped$|^exit-not-found$|^blocked-leads-inside$/;

export function auditRegion(buf: Uint8Array, cfg: ResolvedRegion, opt: { spawnXml: string; catalog: Catalog }): RegionAudit {
  const { report } = buildTemplate(buf, cfg, opt);
  const openExits = report.verify.errors.filter((e) => OPEN_EXIT.test(e.kind)).map((e) => ({ kind: e.kind, pos: e.sourcePos, ...(e.itemId !== undefined ? { itemId: e.itemId } : {}), detail: e.detail }));
  const otherErrors = report.verify.errors.length - openExits.length;
  return {
    id: cfg.id,
    ok: openExits.length === 0 && report.view.ok && report.verify.ok,
    openExits,
    closedExits: report.exits.map((e) => ({ pos: toSource(e.pos, cfg.origin), itemId: e.itemId, message: e.message ?? "" })),
    view: report.view,
    otherErrors,
    otherSample: report.verify.errors.filter((e) => !OPEN_EXIT.test(e.kind)).slice(0, 5).map((e) => ({ kind: e.kind, detail: e.detail })),
    boundary: report.boundary,
    tiles: report.tiles,
    memory: report.memory,
  };
}

export function formatAudit(a: RegionAudit): string {
  const p = (q: Position) => `${q.x},${q.y},${q.z}`;
  const lines = [`${a.id.padEnd(16)} ${a.ok ? "ok  " : "FAIL"}  view: ${a.view.ok ? "ok" : `${a.view.cuts} cut tiles seen from ${a.view.viewers}/${a.view.checked} reachable tiles`}  open exits: ${a.openExits.length}  closed exits: ${a.closedExits.length}  tiles: ${a.tiles}  halo: ${a.boundary.halo} (edge ${a.boundary.edge})${a.otherErrors ? `  verify errors: ${a.otherErrors}` : ""}`];
  for (const e of a.otherSample) lines.push(`    ${e.kind}: ${e.detail}`);
  for (const [z, g] of Object.entries(a.view.grow)) lines.push(`    grow z${z} to cover x${g.minX}..${g.maxX} y${g.minY}..${g.maxY}`);
  for (const e of a.openExits) lines.push(`    open exit ${p(e.pos)} ${e.kind}: ${e.detail}`);
  return lines.join("\n");
}
