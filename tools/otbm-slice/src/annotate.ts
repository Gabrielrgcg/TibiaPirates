/**
 * annotate: turn an extracted template into a TibiaWeb task template.
 *  - strip every unique id (TFS unique ids must be unique per world; slots would collide)
 *  - tag objective items with action id 40000 + taskIndex*100 + n
 *  - clear the original reward out of objective containers (rewards come from the reward roll)
 *  - tag declared exits with the reserved exit action id (n = 99)
 *  - apply the region's source-map aid map (strip / keep / port / script, src/aidmap.ts)
 */
import { applyAidMap, type AidMapReport } from "./aidmap.ts";
import { ATTR, allTiles, getAttr, removeAttr, setAttr, walkItems, type Item, type OtbmMap, type Position, type Tile } from "./otbm.ts";
import { exitAid, objectiveAid, toSource, toTemplate, type ResolvedRegion } from "./region.ts";

export interface AnnotateReport {
  objectives: {
    n: number;
    label: string;
    aid: number;
    itemId: number;
    pos: Position;
    sourcePos: Position;
    previousAid?: number;
    previousUid?: number;
    removedContents: number[];
    /** The objective's `swapTo`: the id the stamped item became. */
    swappedTo?: number;
  }[];
  missingObjectives: { n: number; label: string }[];
  /** Declared exits and blocked transitions (both stamped with the exit aid; the server refuses them in-world). */
  exits: { pos: Position; itemId: number; aid: number; reason: string; neutralizedTeleport?: Position; label?: string; message?: string }[];
  /** Texts the region's textEdits wrote. */
  textEdits: { pos: Position; itemId: number; text: string }[];
  missingExits: { pos: Position; itemId: number }[];
  strippedUids: { pos: Position; sourcePos: Position; itemId: number; uid: number }[];
  /** Containers emptied: quest containers (with the uid they carried) and, unless disabled, all others. */
  clearedContainers: { pos: Position; sourcePos: Position; itemId: number; uid?: number; removed: number[] }[];
  strippedAids: { pos: Position; itemId: number; aid: number }[];
  /**
   * Items swapped in the template: the region's per-position itemSwaps (hotfix 0.11.2, e.g. the tutorial's locked doors
   * 1212 -> 1213: `{ pos, from, to }`) and its swapItems (wave B B6a, non-decaying lookalikes of quest containers:
   * `{ label, pos, sourcePos, itemId, to }`), in that order.
   */
  swappedItems: ({ pos: Position; from: number; to: number } |
    { label: string; pos: Position; sourcePos: Position; itemId: number; to: number })[];
  /** Items the region's addItems put into the template (e.g. a key the source map lacks). */
  addedItems: { label: string; pos: Position; sourcePos: Position; itemId: number; aid?: number; into?: number }[];
  /** Present when the region names an aid map. */
  aidMap?: AidMapReport;
}

export function tileIndex(map: OtbmMap): Map<string, Tile> {
  const m = new Map<string, Tile>();
  for (const t of allTiles(map)) m.set(`${t.x},${t.y},${t.z}`, t);
  return m;
}

function findOnTile(tile: Tile | undefined, pick: (it: Item) => boolean): Item | undefined {
  if (!tile) return undefined;
  // topmost first: OTBM stores bottom → top, so walk the top-level list in reverse, then contents
  const top = [...tile.items].reverse();
  for (const it of top) if (pick(it)) return it;
  for (const it of top) for (const { item } of walkItems(it.items)) if (pick(item)) return item;
  return undefined;
}

export function annotate(map: OtbmMap, cfg: ResolvedRegion): AnnotateReport {
  const tiles = tileIndex(map);
  const r: AnnotateReport = { objectives: [], missingObjectives: [], exits: [], missingExits: [], swappedItems: [], strippedUids: [], clearedContainers: [], strippedAids: [], addedItems: [], textEdits: [] };

  const keep = new Set((cfg.keepContents ?? []).map((p) => {
    const t = toTemplate(p, cfg.origin);
    return `${t.x},${t.y},${t.z}`;
  }));
  const strip = new Set(cfg.stripAids ?? []);
  const tileAt = (p: Position) => tiles.get(`${p.x},${p.y},${p.z}`);

  for (const sw of cfg.itemSwaps ?? []) {
    const pos = toTemplate(sw.pos, cfg.origin);
    const item = findOnTile(tileAt(pos), (it) => it.id === sw.from);
    if (!item) continue; // verify reports it (item-swap-missing)
    item.id = sw.to;
    r.swappedItems.push({ pos, from: sw.from, to: sw.to });
  }

  // objectives first, so "the item that carried the unique id" can still be found
  for (const o of cfg.objectives) {
    const pos = toTemplate(o.pos, cfg.origin);
    const item = findOnTile(tileAt(pos), (it) => (o.itemId !== undefined ? it.id === o.itemId : getAttr(it, ATTR.UNIQUE_ID) !== undefined));
    if (!item) {
      r.missingObjectives.push({ n: o.n, label: o.label });
      continue;
    }
    const aid = objectiveAid(cfg.taskIndex, o.n);
    const entry: AnnotateReport["objectives"][number] = { n: o.n, label: o.label, aid, itemId: item.id, pos, sourcePos: o.pos, removedContents: [] };
    const prevAid = getAttr(item, ATTR.ACTION_ID) as number | undefined;
    const prevUid = getAttr(item, ATTR.UNIQUE_ID) as number | undefined;
    if (prevAid !== undefined) entry.previousAid = prevAid;
    if (prevUid !== undefined) entry.previousUid = prevUid;
    setAttr(item, ATTR.ACTION_ID, aid);
    if (o.clearContents !== false && item.items.length) {
      for (const { item: c } of walkItems(item.items)) entry.removedContents.push(c.id);
      item.items = [];
    }
    // wave B B6a: a non-decaying lookalike (TFS decays a map corpse once its unique id is gone)
    if (o.swapTo !== undefined) {
      item.id = o.swapTo;
      entry.swappedTo = o.swapTo;
    }
    r.objectives.push(entry);
  }

  // wave B B6a: non-decaying lookalikes for quest containers that are not objectives (the Katana key corpse)
  for (const w of cfg.swapItems ?? []) {
    const pos = toTemplate(w.pos, cfg.origin);
    const it = findOnTile(tileAt(pos), (x) => x.id === w.itemId);
    if (!it) throw new Error(`swapItems "${w.label}": no item ${w.itemId} at ${w.pos.x},${w.pos.y},${w.pos.z}`);
    it.id = w.to;
    r.swappedItems.push({ label: w.label, pos, sourcePos: w.pos, itemId: w.itemId, to: w.to });
  }

  const closed: { pos: Position; itemId: number; reason: string; label?: string; message?: string }[] = [
    ...cfg.exits,
    ...(cfg.blockedTransitions ?? []),
  ];
  for (const e of closed) {
    const pos = toTemplate(e.pos, cfg.origin);
    const item = findOnTile(tileAt(pos), (it) => it.id === e.itemId);
    if (!item) {
      r.missingExits.push({ pos, itemId: e.itemId });
      continue;
    }
    const aid = exitAid(cfg.taskIndex);
    if (item.inline) delete item.inline; // an inline item can't carry attributes; becomes a child node
    setAttr(item, ATTR.ACTION_ID, aid);
    const entry: AnnotateReport["exits"][number] = { pos, itemId: e.itemId, aid, reason: e.reason };
    if (e.label !== undefined) entry.label = e.label;
    if (e.message !== undefined) entry.message = e.message;
    // a teleport out of the template would land in another slot or the void once shifted
    const dest = removeAttr(item, ATTR.TELE_DEST) as Position | undefined;
    if (dest) entry.neutralizedTeleport = dest;
    r.exits.push(entry);
  }

  for (const te of cfg.textEdits ?? []) {
    const pos = toTemplate(te.pos, cfg.origin);
    const it = findOnTile(tileAt(pos), (x) => x.id === te.itemId);
    if (!it) continue; // verify reports it (text-edit-missing)
    if (it.inline) delete it.inline;
    setAttr(it, ATTR.TEXT, te.text);
    r.textEdits.push({ pos, itemId: te.itemId, text: te.text });
  }

  // A region may port single aids without a whole map (e.g. bear_room's TLS mud hole 100 -> 105).
  if (cfg.aidRules || Object.keys(cfg.aidOverrides ?? {}).length > 0) {
    const lo = objectiveAid(cfg.taskIndex, 1);
    const hi = exitAid(cfg.taskIndex);
    // stripAids stay a shorthand for "strip" (handled below); everything else goes through the map
    r.aidMap = applyAidMap(map, cfg.aidRules ?? { name: "none", aids: {} }, cfg.aidOverrides ?? {}, { reserved: (a) => (a >= lo && a <= hi) || strip.has(a) });
  }

  const objectiveItems = new Set<Item>();
  for (const o of r.objectives) {
    const t = tileAt(o.pos);
    for (const { item } of walkItems(t?.items ?? [])) if (getAttr(item, ATTR.ACTION_ID) === o.aid) objectiveItems.add(item);
  }
  for (const t of tiles.values()) {
    const pos = { x: t.x, y: t.y, z: t.z };
    const k = `${t.x},${t.y},${t.z}`;
    for (const { item } of walkItems(t.items)) {
      const aid = getAttr(item, ATTR.ACTION_ID) as number | undefined;
      if (aid !== undefined && strip.has(aid)) {
        removeAttr(item, ATTR.ACTION_ID);
        r.strippedAids.push({ pos, itemId: item.id, aid });
      }
      const uid = removeAttr(item, ATTR.UNIQUE_ID) as number | undefined;
      if (uid !== undefined) r.strippedUids.push({ pos, sourcePos: toSource(pos, cfg.origin), itemId: item.id, uid });
      // a quest container's contents are the original reward, and plain containers' contents would
      // be free loot every run: empty them unless kept on purpose
      if (!item.items.length || objectiveItems.has(item) || keep.has(k)) continue;
      if (uid === undefined && cfg.clearAllContainers === false) continue;
      const removed = [...walkItems(item.items)].map((w) => w.item.id);
      item.items = [];
      const entry: AnnotateReport["clearedContainers"][number] = { pos, sourcePos: toSource(pos, cfg.origin), itemId: item.id, removed };
      if (uid !== undefined) entry.uid = uid;
      r.clearedContainers.push(entry);
    }
    // keep the encoder's invariant: inline items must precede child items
    const firstChild = t.items.findIndex((i) => !i.inline);
    if (firstChild >= 0) for (let i = firstChild; i < t.items.length; i++) delete t.items[i]!.inline;
  }

  // wave B B6: items the template needs that the source map lacks (Deeper Fibula's keys 3940/3980). Added last, so
  // container clearing never removes them. They are map items like any other: confiscated on exit, restored by the reset.
  for (const a of cfg.addItems ?? []) {
    const pos = toTemplate(a.pos, cfg.origin);
    const t = tileAt(pos);
    if (!t) throw new Error(`addItems "${a.label}": no tile at ${a.pos.x},${a.pos.y},${a.pos.z}`);
    const it: Item = { id: a.itemId, attrs: [], items: [] };
    if (a.aid !== undefined) setAttr(it, ATTR.ACTION_ID, a.aid);
    if (a.into !== undefined) {
      const box = findOnTile(t, (x) => x.id === a.into);
      if (!box) throw new Error(`addItems "${a.label}": no container ${a.into} at ${a.pos.x},${a.pos.y},${a.pos.z}`);
      if (box.inline) delete box.inline;
      box.items.push(it);
    } else {
      t.items.push(it);
    }
    const entry: AnnotateReport["addedItems"][number] = { label: a.label, pos, sourcePos: a.pos, itemId: a.itemId };
    if (a.aid !== undefined) entry.aid = a.aid;
    if (a.into !== undefined) entry.into = a.into;
    r.addedItems.push(entry);
  }
  return r;
}
