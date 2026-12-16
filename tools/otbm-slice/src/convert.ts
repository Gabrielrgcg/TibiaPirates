/**
 * Item-set conversion: rewrite a map's header for a target items.otb and map server ids that the
 * target doesn't know. Streams tile areas so it works on full world maps.
 */
import { OTB_GROUP, type ItemsOtb } from "./itemsotb.ts";
import { ATTR, decodeArea, encodeArea, openMap, walkItems, writeMapStream, type Item, type MapHeader, type Position } from "./otbm.ts";
import { NODE } from "./otbm.ts";

export function collectItemIds(buf: Uint8Array): Map<number, number> {
  const s = openMap(buf);
  const counts = new Map<number, number>();
  for (const lazy of s.children()) {
    if (lazy.type !== NODE.TILE_AREA) continue;
    const area = decodeArea(s.materialize(lazy));
    for (const t of area.tiles) for (const { item } of walkItems(t.items)) counts.set(item.id, (counts.get(item.id) ?? 0) + 1);
  }
  return counts;
}

export interface IdNote {
  id: number;
  count: number;
  srcName?: string;
  dstName?: string;
  srcClientId?: number;
  dstClientId?: number;
}

export interface ItemSetComparison {
  usedIds: number;
  usedInstances: number;
  inBoth: number;
  inBothInstances: number;
  sameClientId: number;
  sameName: number;
  missingInTarget: IdNote[];
  deprecatedInTarget: IdNote[];
  clientIdChanged: IdNote[];
  nameChanged: IdNote[];
}

export function compareItemSets(
  used: Map<number, number>,
  src: ItemsOtb,
  dst: ItemsOtb,
  srcNames: Map<number, string>,
  dstNames: Map<number, string>,
): ItemSetComparison {
  const r: ItemSetComparison = {
    usedIds: used.size,
    usedInstances: 0,
    inBoth: 0,
    inBothInstances: 0,
    sameClientId: 0,
    sameName: 0,
    missingInTarget: [],
    deprecatedInTarget: [],
    clientIdChanged: [],
    nameChanged: [],
  };
  for (const id of [...used.keys()].sort((a, b) => a - b)) {
    const count = used.get(id)!;
    r.usedInstances += count;
    const s = src.items.get(id);
    const d = dst.items.get(id);
    const note: IdNote = { id, count };
    const sn = srcNames.get(id);
    const dn = dstNames.get(id);
    if (sn !== undefined) note.srcName = sn;
    if (dn !== undefined) note.dstName = dn;
    if (s) note.srcClientId = s.clientId;
    if (d) note.dstClientId = d.clientId;
    if (!d) {
      r.missingInTarget.push(note);
      continue;
    }
    if (d.group === OTB_GROUP.DEPRECATED) {
      r.deprecatedInTarget.push(note);
      continue;
    }
    r.inBoth++;
    r.inBothInstances += count;
    if (s && s.clientId === d.clientId) r.sameClientId++;
    else r.clientIdChanged.push(note);
    if (sn !== undefined && dn !== undefined) {
      if (sn.toLowerCase() === dn.toLowerCase()) r.sameName++;
      else r.nameChanged.push(note);
    }
  }
  return r;
}

export type MapRule = "sprite+name" | "name" | "sprite";

export interface IdMapSuggestion {
  map: Map<number, number>;
  notes: (IdNote & { to: number; rule: MapRule })[];
  /** Target keeps the id but both its name and sprite differ, and nothing better was found. */
  flagged: IdNote[];
  /** No usable target id at all: these get dropped by convert. */
  unresolved: IdNote[];
}

/**
 * Decide which source server ids need a different target id. The client id is the sprite, i.e.
 * what the player sees, so when a server id's sprite moved we follow the sprite; names confirm.
 *  1. target id usable and (same sprite or same name) → keep
 *  2. a usable target id with the same sprite AND the same name → map ("sprite+name")
 *  3. a unique usable target id with the same name → map ("name")
 *  4. unnamed source item, or target id unusable: nearest usable id with the same sprite ("sprite")
 *  5. target id usable → keep, flagged for review; otherwise unresolved
 */
export function suggestIdMap(
  used: Map<number, number>,
  src: ItemsOtb,
  dst: ItemsOtb,
  srcNames: Map<number, string>,
  dstNames: Map<number, string>,
): IdMapSuggestion {
  const usable = (id: number) => {
    const d = dst.items.get(id);
    return d !== undefined && d.group !== OTB_GROUP.DEPRECATED && id !== 0;
  };
  const byClient = new Map<number, number[]>();
  for (const d of dst.items.values()) {
    if (!usable(d.serverId)) continue;
    const l = byClient.get(d.clientId);
    if (l) l.push(d.serverId);
    else byClient.set(d.clientId, [d.serverId]);
  }
  const byName = new Map<string, number[]>();
  for (const [id, n] of dstNames) {
    if (!n || !usable(id)) continue;
    const k = n.toLowerCase();
    const l = byName.get(k);
    if (l) l.push(id);
    else byName.set(k, [id]);
  }
  const res: IdMapSuggestion = { map: new Map(), notes: [], flagged: [], unresolved: [] };
  for (const id of [...used.keys()].sort((a, b) => a - b)) {
    const s = src.items.get(id);
    const d = dst.items.get(id);
    const sn = (srcNames.get(id) ?? "").toLowerCase();
    const dn = (dstNames.get(id) ?? "").toLowerCase();
    const note: IdNote = { id, count: used.get(id)! };
    if (sn) note.srcName = srcNames.get(id)!;
    if (dn) note.dstName = dstNames.get(id)!;
    if (s) note.srcClientId = s.clientId;
    if (d) note.dstClientId = d.clientId;
    const ok = usable(id);
    if (ok && ((s && d && s.clientId === d.clientId) || (sn !== "" && sn === dn))) continue;
    const add = (to: number, rule: MapRule) => {
      res.map.set(id, to);
      res.notes.push({ ...note, to, rule });
    };
    const cands = s ? (byClient.get(s.clientId) ?? []) : [];
    const named = sn ? cands.find((c) => (dstNames.get(c) ?? "").toLowerCase() === sn) : undefined;
    if (named !== undefined) {
      add(named, "sprite+name");
      continue;
    }
    const sameName = sn ? (byName.get(sn) ?? []) : [];
    if (sameName.length === 1) {
      add(sameName[0]!, "name");
      continue;
    }
    if ((!sn || !ok) && cands.length) {
      add([...cands].sort((a, b) => Math.abs(a - id) - Math.abs(b - id) || a - b)[0]!, "sprite");
      continue;
    }
    if (ok) res.flagged.push(note);
    else res.unresolved.push(note);
  }
  return res;
}

export interface ConvertOptions {
  target: ItemsOtb;
  /** Source server id → target server id (applied before the existence check). */
  idMap?: Map<number, number>;
  description?: string;
  spawnFile?: string;
  houseFile?: string;
  /** Override the OTBM header version (default: keep). */
  version?: number;
}

export interface ConvertResult {
  bytes: Uint8Array;
  header: MapHeader;
  dropped: Map<number, number>;
  /** Items removed together with a dropped container. */
  droppedChildren: number;
  remapped: Map<string, number>;
  droppedPositions: ({ id: number } & Position)[];
}

export function convertMap(buf: Uint8Array, opt: ConvertOptions): ConvertResult {
  const s = openMap(buf);
  const header: MapHeader = { ...s.header, attrs: s.header.attrs.map((a) => ({ ...a })) };
  header.itemsMajor = opt.target.major;
  header.itemsMinor = opt.target.minor;
  if (opt.version !== undefined) header.version = opt.version;
  const setAttr = (id: number, v: string | undefined) => {
    if (v === undefined) return;
    const a = header.attrs.find((x) => x.id === id);
    if (a) a.value = v;
    else header.attrs.push({ id, value: v });
  };
  setAttr(ATTR.DESCRIPTION, opt.description);
  setAttr(ATTR.EXT_SPAWN_FILE, opt.spawnFile);
  setAttr(ATTR.EXT_HOUSE_FILE, opt.houseFile);

  const known = (id: number) => {
    const t = opt.target.items.get(id);
    return t !== undefined && t.group !== OTB_GROUP.DEPRECATED && id !== 0;
  };
  const res: ConvertResult = { bytes: new Uint8Array(), header, dropped: new Map(), droppedChildren: 0, remapped: new Map(), droppedPositions: [] };

  const fix = (items: Item[], pos: Position): { items: Item[]; changed: boolean } => {
    let changed = false;
    const out: Item[] = [];
    for (const it of items) {
      const mapped = opt.idMap?.get(it.id);
      if (mapped !== undefined && mapped !== it.id) {
        const k = `${it.id}>${mapped}`;
        res.remapped.set(k, (res.remapped.get(k) ?? 0) + 1);
        it.id = mapped;
        changed = true;
      }
      if (!known(it.id)) {
        res.dropped.set(it.id, (res.dropped.get(it.id) ?? 0) + 1);
        res.droppedPositions.push({ id: it.id, ...pos });
        for (const _ of walkItems(it.items)) res.droppedChildren++;
        changed = true;
        continue;
      }
      if (it.items.length) {
        const sub = fix(it.items, pos);
        if (sub.changed) {
          it.items = sub.items;
          changed = true;
        }
      }
      out.push(it);
    }
    return { items: out, changed };
  };

  res.bytes = writeMapStream(
    header,
    (function* () {
      for (const lazy of s.children()) {
        const raw = buf.subarray(lazy.start, lazy.end);
        if (lazy.type !== NODE.TILE_AREA) {
          yield raw;
          continue;
        }
        const area = decodeArea(s.materialize(lazy));
        let changed = false;
        for (const t of area.tiles) {
          const r = fix(t.items, { x: t.x, y: t.y, z: t.z });
          if (r.changed) {
            changed = true;
            t.items = r.items;
          }
        }
        yield changed ? encodeArea(area) : raw;
      }
    })(),
  );
  return res;
}
