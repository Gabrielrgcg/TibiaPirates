/**
 * Source-map action-id maps (docs/MAINLAND.md §4.2 item 4). The TLS 7.72 map carries action ids its own server
 * scripted; on our TFS 8.60 datapack each one either works as is, means something else, or means nothing. A map
 * file (data/<name>-aids.json) classifies them, and a region opts in with `"aidMap": "<name>"`:
 *   strip   remove the aid (the script only existed on the source server; the item becomes plain)
 *   keep    stock TFS already does the right thing (level doors, key doors with their key, pickHole 105, ...)
 *   port    rewrite to what TFS expects: `to` = new aid (none = remove), `items` = item id swaps (old -> new)
 *   script  kept for a TibiaWeb script (slot-relative port, e.g. a lever); verify treats doors with it as openable
 * `on` limits a rule to those item ids (an aid can mean different things on different items).
 * Regions may override single aids (`aidOverrides`); `stripAids` stays as a shorthand for strip.
 * With an aid map, verify is strict: every aid left in the template must be classified.
 */
import { readFileSync } from "node:fs";
import { ATTR, allTiles, getAttr, removeAttr, setAttr, walkItems, type OtbmMap, type Position } from "./otbm.ts";

export const AID_ACTIONS = ["strip", "keep", "port", "script"] as const;
export type AidAction = (typeof AID_ACTIONS)[number];

export interface AidRule {
  action: AidAction;
  /** port: the new action id (omit to drop the aid). */
  to?: number;
  /** port: item id swaps, "old id" -> new id. */
  items?: Record<string, number>;
  /** Only these item ids (default: any item). */
  on?: number[];
  why: string;
  /** Where it was seen (documentation only). */
  seen?: string[];
}

export interface AidMap {
  name: string;
  aids: Record<string, AidRule>;
  /** Inclusive aid ranges (e.g. level doors 1001..1999). Single-aid rules win over ranges. */
  ranges?: (AidRule & { from: number; to: number })[];
}

const DATA_DIR = new URL("../data/", import.meta.url);

/**
 * Action ids no map or region may leave on an item (security review WB-12): our objective / exit space, stamped only by
 * annotate, and the TFS citizenship teleports (stepping on one sets the player's town). Stripping them is allowed.
 */
export const RESERVED_AIDS: readonly { from: number; to: number; what: string }[] = [
  { from: 40000, to: 49999, what: "TibiaWeb objective and exit aids" },
  { from: 30020, to: 30050, what: "TFS citizenship teleports" },
];

/** The reserved range an aid (or an inclusive aid range) touches, if any. */
export function reservedAid(from: number, to = from): (typeof RESERVED_AIDS)[number] | undefined {
  return RESERVED_AIDS.find((r) => from <= r.to && to >= r.from);
}

function refuseReserved(where: string, from: number, to: number, how: string): void {
  const r = reservedAid(from, to);
  if (r) throw new Error(`${where} ${how} ${from === to ? from : `${from}-${to}`}, a reserved action id (${r.from}-${r.to}: ${r.what}); only strip is allowed there`);
}

/** `aid` / `range`: the source aids the rule applies to (keep or script must not leave a reserved one in place). */
export function validateAidRule(r: unknown, where: string, applies?: { from: number; to: number }): AidRule {
  const x = r as AidRule;
  if (typeof x !== "object" || x === null) throw new Error(`${where} must be an object`);
  if (!AID_ACTIONS.includes(x.action)) throw new Error(`${where}.action must be one of ${AID_ACTIONS.join(", ")}`);
  if (typeof x.why !== "string") throw new Error(`${where}.why must be a string`);
  if (x.on !== undefined && (!Array.isArray(x.on) || !x.on.every((n) => Number.isInteger(n) && n > 0))) throw new Error(`${where}.on must be a list of item ids`);
  if (applies && (x.action === "keep" || x.action === "script")) refuseReserved(where, applies.from, applies.to, `would ${x.action}`);
  if (x.action === "port") {
    if (x.to !== undefined && (!Number.isInteger(x.to) || x.to < 1 || x.to > 65535)) throw new Error(`${where}.to must be an action id 1..65535`);
    if (x.to !== undefined) refuseReserved(`${where}.to`, x.to, x.to, "would port to");
    for (const [k, v] of Object.entries(x.items ?? {})) {
      if (!/^\d+$/.test(k) || !Number.isInteger(v) || v < 1) throw new Error(`${where}.items must map item ids to item ids`);
    }
  }
  return x;
}

export function parseAidMap(name: string, raw: unknown): AidMap {
  const j = raw as { aids?: Record<string, unknown>; ranges?: unknown[] };
  if (typeof j !== "object" || j === null || typeof j.aids !== "object") throw new Error(`aid map ${name}: needs "aids"`);
  const aids: Record<string, AidRule> = {};
  for (const [k, v] of Object.entries(j.aids!)) {
    if (!/^\d+$/.test(k)) continue; // "_comment" keys
    aids[k] = validateAidRule(v, `aid map ${name}: aids.${k}`, { from: Number(k), to: Number(k) });
  }
  const ranges = (j.ranges ?? []).map((r, i) => {
    const x = r as AidRule & { from: number; to: number };
    if (!Number.isInteger(x.from) || !Number.isInteger(x.to) || x.from > x.to) throw new Error(`aid map ${name}: ranges[${i}] needs integer from <= to`);
    const { from, to, ...rule } = x;
    if (rule.action === "port") throw new Error(`aid map ${name}: ranges[${i}] can't port (list those aids one by one)`);
    return { ...validateAidRule(rule, `aid map ${name}: ranges[${i}]`, { from, to }), from, to };
  });
  return { name, aids, ranges };
}

/** data/<name>-aids.json next to the tool. */
export function loadAidMap(name: string): AidMap {
  if (!/^[a-z0-9_-]+$/.test(name)) throw new Error(`aidMap "${name}" must be [a-z0-9_-]+`);
  return parseAidMap(name, JSON.parse(readFileSync(new URL(`${name}-aids.json`, DATA_DIR), "utf8")));
}

/** The rule for an aid on an item (region overrides first, then the map's single aids, then its ranges). */
export function ruleFor(map: AidMap, overrides: Record<string, AidRule>, aid: number, itemId: number | undefined): AidRule | undefined {
  const fits = (r: AidRule | undefined) => r !== undefined && (r.on === undefined || itemId === undefined || r.on.includes(itemId));
  const o = overrides[String(aid)];
  if (fits(o)) return o;
  const a = map.aids[String(aid)];
  if (fits(a)) return a;
  for (const r of map.ranges ?? []) if (aid >= r.from && aid <= r.to && fits(r)) return r;
  return undefined;
}

/** Aids that a classified rule leaves on items (keep / script as they are, port targets). */
export function allowedAid(map: AidMap, overrides: Record<string, AidRule>, aid: number, itemId: number): boolean {
  const r = ruleFor(map, overrides, aid, itemId);
  if (r && (r.action === "keep" || r.action === "script")) return true;
  const isTarget = (x: AidRule) => x.action === "port" && x.to === aid && (x.on === undefined || x.on.includes(itemId));
  return Object.values(overrides).some(isTarget) || Object.values(map.aids).some(isTarget);
}

export interface AidMapReport {
  applied: { pos: Position; itemId: number; aid: number; action: AidAction; to?: number; newItemId?: number }[];
  unclassified: { pos: Position; itemId: number; aid: number }[];
}

/**
 * Apply the map to every item of a template (in place). `reserved(aid)` = aids TibiaWeb itself stamped (this task's
 * objective and exit aids); they are left alone.
 */
export function applyAidMap(map: OtbmMap, rules: AidMap, overrides: Record<string, AidRule>, opt: { reserved?: (aid: number) => boolean } = {}): AidMapReport {
  const r: AidMapReport = { applied: [], unclassified: [] };
  for (const t of allTiles(map)) {
    const pos = { x: t.x, y: t.y, z: t.z };
    for (const { item } of walkItems(t.items)) {
      const aid = getAttr(item, ATTR.ACTION_ID) as number | undefined;
      if (aid === undefined || opt.reserved?.(aid)) continue;
      const rule = ruleFor(rules, overrides, aid, item.id);
      if (!rule) {
        r.unclassified.push({ pos, itemId: item.id, aid });
        continue;
      }
      // defence in depth (WB-12): maps built in code skip parseAidMap's checks
      if (rule.action === "keep" || rule.action === "script") refuseReserved(`aid map ${rules.name}: rule for aid ${aid}`, aid, aid, `would ${rule.action}`);
      if (rule.action === "port" && rule.to !== undefined) refuseReserved(`aid map ${rules.name}: rule for aid ${aid}`, rule.to, rule.to, "would port to");
      const entry: AidMapReport["applied"][number] = { pos, itemId: item.id, aid, action: rule.action };
      if (rule.action === "strip") removeAttr(item, ATTR.ACTION_ID);
      if (rule.action === "port") {
        const swap = rule.items?.[String(item.id)];
        if (swap !== undefined) {
          item.id = swap;
          entry.newItemId = swap;
        }
        if (rule.to !== undefined) {
          if (item.inline) delete item.inline; // an inline item can't carry attributes
          setAttr(item, ATTR.ACTION_ID, rule.to);
          entry.to = rule.to;
        } else {
          removeAttr(item, ATTR.ACTION_ID);
        }
      }
      r.applied.push(entry);
    }
  }
  return r;
}
