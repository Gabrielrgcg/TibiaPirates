/**
 * verify: is a template self-contained and complete?
 *  - every floor change / ladder / rope spot / hole / teleport inside the template leads to a tile
 *    inside the template, unless it is a declared exit carrying the exit action id
 *  - no unique ids left
 *  - every objective item carries its objective action id; every required item is present
 *  - the start tile exists and has ground
 */
import type { Catalog, ItemClass } from "./catalog.ts";
import { inAny } from "./geometry.ts";
import { ATTR, allTiles, getAttr, walkItems, type Item, type OtbmMap, type Position } from "./otbm.ts";
import { allowedAid, ruleFor } from "./aidmap.ts";
import { findPath, reachable, Walker, type DoorInfo, type WalkerOptions } from "./reach.ts";
import { BOUNDARY_AID } from "./halo.ts";
import { exitAid, objectiveAid, routeTools, scriptedEdge, templateBoxes, toTemplate, type ResolvedRegion } from "./region.ts";

export interface VerifyError {
  kind: string;
  /** Template coordinates. */
  pos: Position;
  /** Source (master map) coordinates. */
  sourcePos: Position;
  itemId?: number;
  detail: string;
}

export interface VerifyReport {
  ok: boolean;
  errors: VerifyError[];
  warnings: VerifyError[];
  checks: {
    tiles: number;
    tilesOutsideBoxes: number;
    transitions: number;
    allowedExits: number;
    objectives: { n: number; aid: number; found: boolean }[];
    required: { label: string; found: boolean }[];
    actionIds: Record<number, number>;
    /** Standable tiles reachable from the start (with the required tools), per floor. */
    reachableTiles: Record<number, number>;
    routes: { label: string; found: boolean; steps: number; transitions: string[]; toolsUsed: string[]; doors: number; explored: number }[];
    /** Every level door (TFS aid 1000 + level) in the template, with the routes that walk through it. */
    levelDoors: { pos: Position; sourcePos: Position; level: number; itemId: number; routes: string[] }[];
    /** The region's declared gate and the highest level door any route actually needs. */
    levelGate: { declared: number; needed: number };
    /** The region's scriptedTransitions: lever / portal / item and aid found, every landing usable. */
    scripted: { label: string; via: string; ok: boolean }[];
  };
}

const UP_DIR: Record<string, [number, number]> = {
  north: [0, -1],
  south: [0, 1],
  east: [1, 0],
  west: [-1, 0],
  southalt: [0, 2],
  eastalt: [2, 0],
};

const NEIGHBOURS: [number, number][] = [
  [0, 0],
  [0, 1],
  [0, -1],
  [1, 0],
  [-1, 0],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

/** `out.reachable`: receives every position the route walker reaches from the start (the view check walks from them). */
/**
 * `opt.halo`: template tiles outside the boxes that the template carries only for the view (pipeline: the view halo,
 * stamped with the boundary aid). They are scenery: not checked as tiles outside the boxes or as transitions, and the
 * walker treats the boundary aid as the server does (whoever arrives there is sent back). A reachable tile outside
 * the boxes is a `boundary-leak`.
 */
export function verify(map: OtbmMap, cfg: ResolvedRegion, catalog: Catalog, out?: { reachable?: Position[] }, opt: { halo?: (p: Position) => boolean } = {}): VerifyReport {
  const isHalo = opt.halo ?? (() => false);
  const boxes = templateBoxes(cfg);
  const exitAidValue = exitAid(cfg.taskIndex);
  const tiles = new Map<string, { hasGround: boolean }>();
  for (const t of allTiles(map)) tiles.set(`${t.x},${t.y},${t.z}`, { hasGround: t.items.length > 0 });
  const exists = (p: Position) => inAny(p, boxes) && tiles.has(`${p.x},${p.y},${p.z}`);
  const blockedKeys = new Set((cfg.blockedTransitions ?? []).map((e) => {
    const p = toTemplate(e.pos, cfg.origin);
    return `${p.x},${p.y},${p.z}:${e.itemId}`;
  }));
  const exitKeys = new Set([...cfg.exits, ...(cfg.blockedTransitions ?? [])].map((e) => {
    const p = toTemplate(e.pos, cfg.origin);
    return `${p.x},${p.y},${p.z}:${e.itemId}`;
  }));

  const r: VerifyReport = {
    ok: false,
    errors: [],
    warnings: [],
    checks: {
      tiles: 0,
      tilesOutsideBoxes: 0,
      transitions: 0,
      allowedExits: 0,
      objectives: [],
      required: [],
      actionIds: {},
      routes: [],
      reachableTiles: {},
      levelDoors: [],
      levelGate: { declared: cfg.levelGate ?? 0, needed: 0 },
      scripted: [],
    },
  };
  const tpl = (p: Position) => toTemplate(p, cfg.origin);
  const pkey = (p: Position) => `${p.x},${p.y},${p.z}`;
  const scriptedSpecs = cfg.scriptedTransitions ?? [];
  // portal tiles a script drives: their missing map destination is expected
  const scriptedPortals = new Set(scriptedSpecs.filter((t) => t.via === "portal").flatMap((t) => (Array.isArray(t.from) ? t.from : t.from ? [t.from] : []).map((p) => pkey(tpl(p)))));
  // strict mode (an aid map is set): every aid must be classified, and locked doors need their key
  const strict = cfg.aidRules;
  const overrides = cfg.aidOverrides ?? {};
  const reservedLo = objectiveAid(cfg.taskIndex, 1);
  const keyAids = new Set<number>();
  const src = (p: Position) => ({ x: p.x + cfg.origin.x, y: p.y + cfg.origin.y, z: p.z });
  const err = (kind: string, pos: Position, detail: string, itemId?: number) =>
    r.errors.push({ kind, pos, sourcePos: src(pos), detail, ...(itemId !== undefined ? { itemId } : {}) });

  for (const t of allTiles(map)) {
    r.checks.tiles++;
    const pos = { x: t.x, y: t.y, z: t.z };
    const halo = isHalo(pos);
    if (!halo && !inAny(pos, boxes)) {
      r.checks.tilesOutsideBoxes++;
      err("tile-outside-boxes", pos, "tile outside every box");
    }
    for (const { item } of walkItems(t.items)) {
      const aid = getAttr(item, ATTR.ACTION_ID) as number | undefined;
      if (aid !== undefined) r.checks.actionIds[aid] = (r.checks.actionIds[aid] ?? 0) + 1;
      if (aid !== undefined && catalog.classes(item.id).includes("key")) keyAids.add(aid);
      if (halo) continue; // scenery: its ids are stripped and its ground carries the boundary aid
      if (strict && aid !== undefined && aid !== BOUNDARY_AID && !(aid >= reservedLo && aid <= exitAidValue) && !allowedAid(strict, overrides, aid, item.id)) {
        err("aid-unclassified", pos, `action id ${aid} on ${catalog.name(item.id) ?? item.id} is not classified by aid map "${strict.name}" (add it, or an aidOverrides entry)`, item.id);
      }
      if (getAttr(item, ATTR.UNIQUE_ID) !== undefined) err("unique-id", pos, `unique id ${getAttr(item, ATTR.UNIQUE_ID)} left`, item.id);

      const classes = catalog.classes(item.id);
      const tele = getAttr(item, ATTR.TELE_DEST) as Position | undefined;
      const candidates: { kind: ItemClass | "teleport"; dests: Position[] }[] = [];
      if (tele) {
        candidates.push({ kind: "teleport", dests: [tele] });
      } else if (classes.includes("teleport") && !scriptedPortals.has(pkey(pos))) {
        r.warnings.push({ kind: "teleport-no-dest", pos, sourcePos: src(pos), itemId: item.id, detail: "teleport without destination (inactive)" });
      }
      for (const c of classes) {
        // (rope holes are not a way for the player to move: the rope pulls things up from below)
        if (c === "floorchange-down" || c === "use-down" || c === "shovel-hole") {
          candidates.push({ kind: c, dests: NEIGHBOURS.map(([dx, dy]) => ({ x: t.x + dx, y: t.y + dy, z: t.z + 1 })) });
        } else if (c === "floorchange-up") {
          const d = UP_DIR[catalog.floorChangeDir(item.id) ?? ""] ?? [0, 0];
          candidates.push({ kind: c, dests: [{ x: t.x + d[0], y: t.y + d[1], z: t.z - 1 }] });
        } else if (c === "ladder" || c === "rope-spot") {
          // Position:moveUpstairs(): z-1, south of the spot, else the first walkable neighbour
          candidates.push({ kind: c, dests: [[0, 1] as [number, number], ...NEIGHBOURS].map(([dx, dy]) => ({ x: t.x + dx, y: t.y + dy, z: t.z - 1 })) });
        }
      }
      for (const cand of candidates) {
        if (cand.dests.some(exists)) {
          // a blocked floor change is refused by a step-in script, which never runs when TFS has a landing to move to
          if ((cand.kind === "floorchange-down" || cand.kind === "floorchange-up") && blockedKeys.has(`${t.x},${t.y},${t.z}:${item.id}`)) {
            err("blocked-leads-inside", pos, `blocked ${catalog.name(item.id) ?? item.id} lands inside the template; TFS moves the player before the block can refuse it (drop the landing from the boxes)`, item.id);
          }
          r.checks.transitions++;
          continue;
        }
        if (exitKeys.has(`${t.x},${t.y},${t.z}:${item.id}`)) {
          if (aid === exitAidValue) r.checks.allowedExits++;
          else err("exit-not-stamped", pos, `declared exit lacks action id ${exitAidValue}`, item.id);
          continue;
        }
        const d = cand.dests[0]!;
        err(`${cand.kind}-outside`, pos, `${catalog.name(item.id) ?? item.id} leads to ${d.x},${d.y},${d.z}, outside the template`, item.id);
      }
    }
  }

  const tileItems = (p: Position) => {
    for (const t of allTiles(map)) if (t.x === p.x && t.y === p.y && t.z === p.z) return [...walkItems(t.items)].map((w) => w.item);
    return [];
  };

  for (const o of cfg.objectives) {
    const pos = toTemplate(o.pos, cfg.origin);
    const aid = objectiveAid(cfg.taskIndex, o.n);
    const found = tileItems(pos).some((it) => getAttr(it, ATTR.ACTION_ID) === aid && (o.itemId === undefined || it.id === (o.swapTo ?? o.itemId)));
    r.checks.objectives.push({ n: o.n, aid, found });
    if (!found) err("objective-missing", pos, `objective ${o.n} "${o.label}" has no item with aid ${aid}`);
  }
  for (const q of cfg.required) {
    const pos = toTemplate(q.pos, cfg.origin);
    const found = tileItems(pos).some((it) => (q.itemId === undefined || it.id === q.itemId) && (q.aid === undefined || getAttr(it, ATTR.ACTION_ID) === q.aid));
    r.checks.required.push({ label: q.label, found });
    if (!found) err("required-missing", pos, `required "${q.label}" not found (item ${q.itemId ?? "any"}, aid ${q.aid ?? "any"})`);
  }
  // wave B B6a: quest items that can decay in a slot. TFS never decays an item with a unique id, and the template strips
  // them. A plain item starts decaying at load and at every reset (patch 0001/0002 call startDecaying); a container
  // (this fork's Container::startDecaying only starts its contents) starts as soon as anyone moves it, with its full
  // items.xml duration (Game::internalMoveItem), e.g. a pushed quest corpse. Flagged: the item itself and every
  // container holding it. Fix: the objective's swapTo, or swapItems for a container. Strict regions fail, others warn.
  const decaying = (pos: Position, match: (it: Item) => boolean, kind: string, label: string) => {
    const seen = new Set<Item>();
    const walk = (items: Item[], chain: Item[]) => {
      for (const it of items) {
        const path = [...chain, it];
        if (match(it)) for (const c of path) if (!seen.has(c) && catalog.decay(c.id)) seen.add(c);
        walk(it.items, path);
      }
    };
    for (const t of allTiles(map)) if (t.x === pos.x && t.y === pos.y && t.z === pos.z) walk(t.items, []);
    for (const c of seen) {
      const d = catalog.decay(c.id)!;
      const f = { kind, pos, sourcePos: src(pos), itemId: c.id, detail: `${label}: ${catalog.name(c.id) ?? c.id} (${c.id}) decays to ${d.to || "nothing"} after ${d.duration} s (${catalog.classes(c.id).includes("container") ? "once moved" : "from the slot reset"}; no unique id in a template); give it a non-decaying id (swapTo / swapItems)` };
      if (strict) r.errors.push(f);
      else r.warnings.push(f);
    }
  };
  for (const o of cfg.objectives) {
    const aid = objectiveAid(cfg.taskIndex, o.n);
    decaying(toTemplate(o.pos, cfg.origin), (it) => getAttr(it, ATTR.ACTION_ID) === aid, "objective-decays", `objective ${o.n} "${o.label}"`);
  }
  for (const q of cfg.required) {
    decaying(toTemplate(q.pos, cfg.origin), (it) => (q.itemId === undefined || it.id === q.itemId) && (q.aid === undefined || getAttr(it, ATTR.ACTION_ID) === q.aid), "required-decays", `required "${q.label}"`);
  }

  for (const te of cfg.textEdits ?? []) {
    const p = toTemplate(te.pos, cfg.origin);
    if (!tileItems(p).some((it) => it.id === te.itemId && getAttr(it, ATTR.TEXT) === te.text)) {
      err("text-edit-missing", p, `text edit at ${te.pos.x},${te.pos.y},${te.pos.z}: no item ${te.itemId} with the new text`, te.itemId);
    }
  }

  const start = toTemplate(cfg.start, cfg.origin);
  if (!tiles.get(`${start.x},${start.y},${start.z}`)?.hasGround) err("start-not-walkable", start, "start tile missing or without ground");

  // reachability: every objective, plus declared routes, from the start with the required tools
  const tools = routeTools(cfg);
  for (const sw of cfg.itemSwaps ?? []) {
    const p = toTemplate(sw.pos, cfg.origin);
    const items = tileItems(p);
    if (!items.some((it) => it.id === sw.to) || items.some((it) => it.id === sw.from)) err("item-swap-missing", p, `item swap at ${sw.pos.x},${sw.pos.y},${sw.pos.z}: expected ${sw.to} in place of ${sw.from}`);
  }
  const gates = cfg.leverGates ?? [];
  for (const g of gates) {
    const lever = toTemplate(g.lever, cfg.origin);
    const gate = toTemplate(g.gate, cfg.origin);
    if (!tileItems(lever).some((it) => catalog.classes(it.id).includes("lever"))) err("lever-gate-missing", lever, `lever gate "${g.label}": no lever at ${g.lever.x},${g.lever.y},${g.lever.z}`);
    if (!tileItems(gate).some((it) => it.id === g.itemId)) err("lever-gate-missing", gate, `lever gate "${g.label}": no item ${g.itemId} at ${g.gate.x},${g.gate.y},${g.gate.z}`);
  }
  const gateItems = gates.map((g) => ({ pos: toTemplate(g.gate, cfg.origin), itemId: g.itemId }));
  const scripted = scriptedSpecs.map((t) => scriptedEdge(t, tpl));
  const declared = cfg.levelGate ?? 0;
  /** Strict: a locked door opens only with its key in the template, or by a ported script (aid classified "script"). */
  const lockedOpens = (d: DoorInfo) => d.aid !== undefined && (keyAids.has(d.aid) || ruleFor(strict!, overrides, d.aid, d.itemId)?.action === "script");
  // closed exits and blocked transitions carry the exit aid: the server refuses them, so the walker does too
  const policy: WalkerOptions = { gates: gateItems, maxLevel: declared, scripted, closedAid: exitAidValue, boundaryAid: BOUNDARY_AID };
  if (strict) policy.doorPasses = (d) => d.kind !== "locked" || lockedOpens(d);
  const walker = new Walker(allTiles(map), catalog, policy);
  // diagnostics only: every door opens, so a failed route can say which door stopped it
  const anyDoor = new Walker(allTiles(map), catalog, { gates: gateItems, openQuestDoors: true, scripted, boundaryAid: BOUNDARY_AID });
  // scripted transitions: the lever (or the item a portal/use edge sits on) exists and carries the script's aid; every
  // landing is usable; with an aid map the aid is a `script` aid or one of the task's own objective aids
  const scriptAids = new Set<number>();
  scriptedSpecs.forEach((t, i) => {
    const e = scripted[i]!;
    let ok = true;
    const fail = (kind: string, at: Position, detail: string) => {
      ok = false;
      err(kind, at, `scripted transition "${t.label}": ${detail}`);
    };
    if (e.lever && !tileItems(e.lever).some((it) => catalog.classes(it.id).includes("lever"))) fail("scripted-lever", e.lever, `no lever at ${t.lever!.x},${t.lever!.y},${t.lever!.z}`);
    for (const f of e.from) if (!walker.tile(f.x, f.y, f.z)) fail("scripted-source", f, "no tile at a from position");
    for (const d of e.to) if (!walker.land(d)) fail("scripted-target", d, `nowhere to land at or next to ${src(d).x},${src(d).y},${src(d).z}`);
    if (t.aid !== undefined) {
      scriptAids.add(t.aid);
      const host = e.lever ?? e.from[0];
      const items = host ? tileItems(host) : [];
      const carrier = items.find((it) => getAttr(it, ATTR.ACTION_ID) === t.aid);
      if (!carrier) fail("scripted-aid", host ?? e.to[0]!, `no item with aid ${t.aid} on the ${e.lever ? "lever" : "from"} tile`);
      else if (strict && !(t.aid >= reservedLo && t.aid <= exitAidValue) && ruleFor(strict, overrides, t.aid, carrier.id)?.action !== "script") {
        fail("scripted-aid", host!, `aid ${t.aid} is not classified "script" by aid map "${strict.name}" (override it to script, or stamp an objective aid)`);
      }
    }
    r.checks.scripted.push({ label: t.label, via: t.via, ok });
  });
  for (const g of gates) for (const it of tileItems(toTemplate(g.lever, cfg.origin))) {
    const a = getAttr(it, ATTR.ACTION_ID) as number | undefined;
    if (a !== undefined) scriptAids.add(a);
  }
  if (strict) {
    // every aid the map hands to a TibiaWeb script should be modelled (a scripted transition or a lever gate)
    for (const t of walker.allTiles()) for (const { item } of walkItems(t.items)) {
      const a = getAttr(item, ATTR.ACTION_ID) as number | undefined;
      if (a === undefined || scriptAids.has(a) || ruleFor(strict, overrides, a, item.id)?.action !== "script") continue;
      const pos = { x: t.x, y: t.y, z: t.z };
      r.warnings.push({ kind: "script-aid-unmodelled", pos, sourcePos: src(pos), itemId: item.id, detail: `aid ${a} is left to a TibiaWeb script, but no scriptedTransitions / leverGates entry models what it does` });
    }
  }
  const levelDoors = new Map<string, VerifyReport["checks"]["levelDoors"][number]>();
  for (const t of walker.allTiles()) {
    for (const it of t.items) {
      const d = walker.doorInfo(it, t);
      if (d?.kind === "level") levelDoors.set(`${t.x},${t.y},${t.z}`, { pos: d.pos, sourcePos: src(d.pos), level: d.level ?? 0, itemId: d.itemId, routes: [] });
    }
  }
  const targets = [
    ...gates.map((g) => ({ label: `lever for ${g.label}`, from: cfg.start, to: g.lever, within: 1 })),
    ...scriptedSpecs.filter((t) => t.lever).map((t) => ({ label: `lever for ${t.label}`, from: cfg.start, to: t.lever!, within: 1 })),
    ...cfg.objectives.map((o) => ({ label: `objective ${o.n} ${o.label}`, from: cfg.start, to: o.pos, within: 1 })),
    ...(cfg.routes ?? []).map((x) => ({ label: x.label, from: x.from ?? cfg.start, to: x.to, within: x.within ?? 1 })),
  ];
  const reach = reachable(walker, catalog, toTemplate(cfg.start, cfg.origin), { tools });
  r.checks.reachableTiles = reach.byFloor;
  if (out) out.reachable = reach.list;
  const leaks = reach.list.filter((p) => !inAny(p, boxes));
  for (const p of leaks.slice(0, 20)) err("boundary-leak", p, `reachable outside the boxes at ${src(p).x},${src(p).y},${src(p).z} (the edge barrier misses it)`);
  if (leaks.length > 20) err("boundary-leak", leaks[20]!, `${leaks.length - 20} more reachable tiles outside the boxes`);
  for (const tg of targets) {
    const p = findPath(walker, catalog, toTemplate(tg.from, cfg.origin), toTemplate(tg.to, cfg.origin), { tools, within: tg.within });
    r.checks.routes.push({ label: tg.label, found: p.found, steps: p.steps, transitions: p.transitions.map((t) => t.how), toolsUsed: p.toolsUsed, doors: p.doors.length, explored: p.explored });
    for (const d of p.doorsOnPath) {
      if (d.kind !== "level") continue;
      const e = levelDoors.get(`${d.pos.x},${d.pos.y},${d.pos.z}`);
      if (e && !e.routes.includes(tg.label)) e.routes.push(tg.label);
      r.checks.levelGate.needed = Math.max(r.checks.levelGate.needed, d.level ?? 0);
    }
    if (p.found) continue;
    const goal = toTemplate(tg.to, cfg.origin);
    const from = `${tg.from.x},${tg.from.y},${tg.from.z}`;
    const q = findPath(anyDoor, catalog, toTemplate(tg.from, cfg.origin), goal, { tools, within: tg.within });
    const blockers = q.found ? q.doorsOnPath.filter((d) => (d.kind === "level" && (d.level ?? 0) > declared) || d.kind === "quest" || (strict && d.kind === "locked" && !lockedOpens(d))) : [];
    if (!blockers.length) {
      err("unreachable", goal, `"${tg.label}" not reachable from ${from} with tools [${tools.join(",")}] (explored ${p.explored} tiles)`);
      continue;
    }
    for (const d of blockers) {
      const at = `${src(d.pos).x},${src(d.pos).y},${src(d.pos).z}`;
      if (d.kind === "level") err("level-gate", d.pos, `"${tg.label}" needs the level ${d.level} door at ${at}, above the region's gate ${declared} (set levelGate, or route around it)`, d.itemId);
      else if (d.kind === "quest") err("quest-door", d.pos, `"${tg.label}" needs the quest door at ${at} (aid ${d.aid ?? 0}); TFS keeps it sealed: port it in the aid map`, d.itemId);
      else err("locked-door", d.pos, `"${tg.label}" needs the locked door at ${at} (aid ${d.aid ?? "none"}), and no key with that aid is in the template`, d.itemId);
    }
  }
  r.checks.levelDoors = [...levelDoors.values()];

  r.ok = r.errors.length === 0;
  return r;
}
