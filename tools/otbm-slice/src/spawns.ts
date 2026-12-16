/** spawn.xml → per-template creature lists, and datapack-aware filtering of a spawn file. */
import { resolve } from "node:path";
import { DATAPACK_FIX, readDatapackFile } from "./catalog.ts";
import { inAny, type Box } from "./geometry.ts";
import type { Position } from "./otbm.ts";
import { toSource, toTemplate, type SpawnAddSpec } from "./region.ts";

export interface SpawnCreature {
  kind: "monster" | "npc";
  name: string;
  pos: Position;
  spawntime?: number;
  direction?: number;
}

export interface Spawn {
  center: Position;
  radius: number;
  creatures: SpawnCreature[];
}

function attrs(tag: string): Record<string, string> {
  const o: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w-]+)\s*=\s*"([^"]*)"/g)) o[m[1]!] = m[2]!;
  return o;
}

const unxml = (s: string) => s.replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

export function parseSpawnXml(xml: string): Spawn[] {
  const src = xml.replace(/<!--[\s\S]*?-->/g, "");
  const out: Spawn[] = [];
  for (const m of src.matchAll(/<spawn\b([^>]*?)(\/>|>([\s\S]*?)<\/spawn>)/g)) {
    const a = attrs(m[1]!);
    const center = { x: Number(a.centerx), y: Number(a.centery), z: Number(a.centerz) };
    const sp: Spawn = { center, radius: a.radius !== undefined ? Number(a.radius) : -1, creatures: [] };
    for (const c of (m[3] ?? "").matchAll(/<(monster|npc)\b([^>]*?)\/?>/g)) {
      const ca = attrs(c[2]!);
      const cr: SpawnCreature = {
        kind: c[1] as "monster" | "npc",
        name: unxml(ca.name ?? ""),
        // TFS: position = centre + offset, on the centre's floor (the creature's own z is ignored)
        pos: { x: center.x + Number(ca.x ?? 0), y: center.y + Number(ca.y ?? 0), z: center.z },
      };
      if (ca.spawntime !== undefined) cr.spawntime = Number(ca.spawntime);
      if (ca.direction !== undefined) cr.direction = Number(ca.direction);
      sp.creatures.push(cr);
    }
    out.push(sp);
  }
  return out;
}

export interface TemplateSpawns {
  origin: { x: number; y: number };
  total: number;
  byName: Record<string, number>;
  monsters: { name: string; pos: Position; sourcePos: Position; spawntime?: number; radius: number; spawnCenter: Position }[];
  npcs: { name: string; pos: Position; sourcePos: Position; direction?: number }[];
  outsideBoxes: { name: string; sourcePos: Position }[];
  /** Left out on purpose (region config spawnRemove). */
  removed?: { name: string; sourcePos: Position; reason: string }[];
  /** Task-local spawns (region config spawnAdd). They are also in `monsters`, in the same shape. */
  added?: { name: string; sourcePos: Position; reason: string }[];
}

/** Default spawn interval of an added spawn: every spawn in the TLS 7.72 data uses 60 s. */
export const DEFAULT_SPAWNTIME = 60;

/**
 * Append task-local spawns. `problem` gets the template position and returns why a creature cannot stand there
 * (or undefined); a spot already holding a monster is rejected too.
 */
export function addSpawns(r: TemplateSpawns, add: SpawnAddSpec[], origin: { x: number; y: number }, problem: (p: Position) => string | undefined): TemplateSpawns {
  const out: TemplateSpawns = { ...r, monsters: [...r.monsters], byName: { ...r.byName }, added: [] };
  for (const a of add) {
    const where = `spawnAdd: ${a.name.toLowerCase()} at ${a.pos.x},${a.pos.y},${a.pos.z}`;
    const p = toTemplate(a.pos, origin);
    const why = problem(p);
    if (why) throw new Error(`${where}: ${why}`);
    if (out.monsters.some((m) => m.pos.x === p.x && m.pos.y === p.y && m.pos.z === p.z)) throw new Error(`${where}: occupied by another spawn`);
    const name = a.name.toLowerCase();
    out.monsters.push({ name, pos: p, sourcePos: { ...a.pos }, spawntime: a.spawntime ?? DEFAULT_SPAWNTIME, radius: 1, spawnCenter: { ...p } });
    out.byName[name] = (out.byName[name] ?? 0) + 1;
    out.total++;
    out.added!.push({ name, sourcePos: { ...a.pos }, reason: a.reason });
  }
  return out;
}

/** Drop the listed spawns; every entry must match exactly one monster (name, case-insensitive, and source position). */
export function removeSpawns(r: TemplateSpawns, remove: { name: string; pos: Position; reason: string }[]): TemplateSpawns {
  const out: TemplateSpawns = { ...r, monsters: [...r.monsters], byName: { ...r.byName }, removed: [] };
  for (const x of remove) {
    const i = out.monsters.findIndex((m) => m.name === x.name.toLowerCase() && m.sourcePos.x === x.pos.x && m.sourcePos.y === x.pos.y && m.sourcePos.z === x.pos.z);
    if (i < 0) throw new Error(`spawnRemove: no ${x.name} at ${x.pos.x},${x.pos.y},${x.pos.z}`);
    const [m] = out.monsters.splice(i, 1);
    out.byName[m!.name] = (out.byName[m!.name] ?? 1) - 1;
    if (out.byName[m!.name] === 0) delete out.byName[m!.name];
    out.total--;
    out.removed!.push({ name: m!.name, sourcePos: x.pos, reason: x.reason });
  }
  return out;
}

/** `boxes` are template-relative; spawns are in source coordinates. */
export function spawnsForTemplate(spawns: Spawn[], boxes: Box[], origin: { x: number; y: number }): TemplateSpawns {
  const r: TemplateSpawns = { origin, total: 0, byName: {}, monsters: [], npcs: [], outsideBoxes: [] };
  const rel = (p: Position) => ({ x: p.x - origin.x, y: p.y - origin.y, z: p.z });
  for (const s of spawns) {
    const centerRel = rel(s.center);
    const centerIn = inAny(centerRel, boxes);
    for (const c of s.creatures) {
      const p = rel(c.pos);
      if (!inAny(p, boxes)) {
        if (centerIn) r.outsideBoxes.push({ name: c.name, sourcePos: c.pos });
        continue;
      }
      if (c.kind === "npc") {
        const n: TemplateSpawns["npcs"][number] = { name: c.name, pos: p, sourcePos: toSource(p, origin) };
        if (c.direction !== undefined) n.direction = c.direction;
        r.npcs.push(n);
        continue;
      }
      const key = c.name.toLowerCase();
      r.byName[key] = (r.byName[key] ?? 0) + 1;
      r.total++;
      const mo: TemplateSpawns["monsters"][number] = { name: key, pos: p, sourcePos: c.pos, radius: s.radius, spawnCenter: centerRel };
      if (c.spawntime !== undefined) mo.spawntime = c.spawntime;
      r.monsters.push(mo);
    }
  }
  return r;
}

export interface FilterResult {
  xml: string;
  keptMonsters: number;
  droppedMonsters: Map<string, number>;
  droppedNpcs: Record<string, number>;
  droppedEmptySpawns: number;
}

/** Rewrite a spawn file keeping only monsters the datapack knows (monsters.xml) and, optionally, NPCs. */
export function filterSpawnXml(xml: string, monsterDir: string, opt: { keepNpcs: boolean }): FilterResult {
  const reg = readDatapackFile(monsterDir, "monsters.xml").toString("latin1");
  const known = new Set([...reg.matchAll(/<monster\b[^>]*\bname="([^"]*)"/g)].map((m) => unxml(m[1]!).toLowerCase()));
  if (known.size === 0) throw new Error(`TFS monster registry ${resolve(monsterDir, "monsters.xml")} lists no <monster> entries; ${DATAPACK_FIX}`);
  const r: FilterResult = { xml: "", keptMonsters: 0, droppedMonsters: new Map(), droppedNpcs: {}, droppedEmptySpawns: 0 };
  const withoutEmpty = xml.replace(/<spawn\b[^>]*?\/>\s*/g, () => {
    r.droppedEmptySpawns++;
    return "";
  });
  const body = withoutEmpty.replace(/<spawn\b([^>]*?)>([\s\S]*?)<\/spawn>\s*/g, (_whole, head: string, inner: string) => {
    const kept: string[] = [];
    for (const c of inner.matchAll(/[ \t]*<(monster|npc)\b([^>]*?)\/?>[^\S\n]*\n?/g)) {
      const name = unxml(attrs(c[2]!).name ?? "");
      if (c[1] === "npc") {
        if (opt.keepNpcs) kept.push(c[0]);
        else r.droppedNpcs[name] = (r.droppedNpcs[name] ?? 0) + 1;
      } else if (known.has(name.toLowerCase())) {
        kept.push(c[0]);
        r.keptMonsters++;
      } else {
        const k = name.toLowerCase();
        r.droppedMonsters.set(k, (r.droppedMonsters.get(k) ?? 0) + 1);
      }
    }
    if (!kept.length) {
      r.droppedEmptySpawns++;
      return "";
    }
    return `<spawn${head}>\n${kept.map((k) => `\t\t${k.trim()}\n`).join("")}\t</spawn>\n\t`;
  });
  r.xml = body;
  return r;
}
