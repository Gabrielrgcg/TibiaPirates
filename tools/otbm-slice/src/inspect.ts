import type { Catalog, ItemClass } from "./catalog.ts";
import { inAny, type Box } from "./geometry.ts";
import { ATTR, NODE, decodeArea, getAttr, openMap, walkItems, type OtbmMap, type Position, type Tile } from "./otbm.ts";

export interface Feature {
  pos: Position;
  itemId: number;
  name?: string;
  depth: number;
  parentId?: number;
  classes: ItemClass[];
  floorChange?: string;
  aid?: number;
  uid?: number;
  text?: string;
  desc?: string;
  teleDest?: Position;
  houseId?: number;
  houseDoorId?: number;
  depotId?: number;
  count?: number;
  contents?: number[];
}

export interface InspectReport {
  boxes: Box[];
  tiles: number;
  tilesByFloor: Record<number, number>;
  houseTiles: number;
  items: number;
  features: Feature[];
}

/** True when the 256×256 tile area at (ax, ay, z) can contain a position inside some box. */
export function areaTouches(ax: number, ay: number, z: number, boxes: Box[]): boolean {
  for (const b of boxes) {
    if (z < b.z1 || z > b.z2) continue;
    if (ax + 255 < b.x1 || ax > b.x2 || ay + 255 < b.y1 || ay > b.y2) continue;
    return true;
  }
  return false;
}

/** Stream a (possibly huge) map and yield the decoded tiles inside the boxes. */
export function* tilesInBoxes(buf: Uint8Array, boxes: Box[]): Generator<Tile> {
  const s = openMap(buf);
  for (const lazy of s.children()) {
    if (lazy.type !== NODE.TILE_AREA) continue;
    const base = s.areaBase(lazy);
    if (!areaTouches(base.x, base.y, base.z, boxes)) continue;
    const area = decodeArea(s.materialize(lazy));
    for (const t of area.tiles) if (inAny(t, boxes)) yield t;
  }
}

export function inspectTiles(tiles: Iterable<Tile>, boxes: Box[], catalog: Catalog, opt: { all?: boolean } = {}): InspectReport {
  const r: InspectReport = { boxes, tiles: 0, tilesByFloor: {}, houseTiles: 0, items: 0, features: [] };
  for (const t of tiles) {
    r.tiles++;
    r.tilesByFloor[t.z] = (r.tilesByFloor[t.z] ?? 0) + 1;
    if (t.houseId !== undefined) r.houseTiles++;
    for (const { item, depth, parent } of walkItems(t.items)) {
      r.items++;
      const classes = catalog.classes(item.id);
      const f: Feature = { pos: { x: t.x, y: t.y, z: t.z }, itemId: item.id, depth, classes };
      const name = catalog.name(item.id);
      if (name) f.name = name;
      if (parent) f.parentId = parent.id;
      const fc = catalog.floorChangeDir(item.id);
      if (fc) f.floorChange = fc;
      const num = (id: number) => getAttr(item, id) as number | undefined;
      const set = <K extends keyof Feature>(k: K, v: Feature[K] | undefined) => {
        if (v !== undefined) f[k] = v;
      };
      set("aid", num(ATTR.ACTION_ID));
      set("uid", num(ATTR.UNIQUE_ID));
      set("text", getAttr(item, ATTR.TEXT) as string | undefined);
      set("desc", getAttr(item, ATTR.DESC) as string | undefined);
      set("teleDest", getAttr(item, ATTR.TELE_DEST) as Position | undefined);
      set("houseDoorId", num(ATTR.HOUSEDOORID));
      set("depotId", num(ATTR.DEPOT_ID));
      set("count", num(ATTR.COUNT) ?? num(ATTR.CHARGES));
      if (t.houseId !== undefined && (f.houseDoorId !== undefined || classes.includes("door"))) f.houseId = t.houseId;
      if (item.items.length) f.contents = item.items.map((i) => i.id);
      const functional = classes.some((c) => c !== "container");
      const hasAttr = f.aid !== undefined || f.uid !== undefined || f.text !== undefined || f.desc !== undefined || f.teleDest !== undefined || f.houseDoorId !== undefined || f.depotId !== undefined;
      if (opt.all || functional || hasAttr || depth > 0 || f.contents) r.features.push(f);
    }
  }
  return r;
}

export function inspectStream(buf: Uint8Array, boxes: Box[], catalog: Catalog, opt: { all?: boolean } = {}): InspectReport {
  return inspectTiles(tilesInBoxes(buf, boxes), boxes, catalog, opt);
}

export function inspectMap(map: OtbmMap, boxes: Box[], catalog: Catalog, opt: { all?: boolean } = {}): InspectReport {
  const tiles = function* () {
    for (const n of map.nodes) if (n.kind === "area") for (const t of n.area.tiles) if (inAny(t, boxes)) yield t;
  };
  return inspectTiles(tiles(), boxes, catalog, opt);
}

export function formatFeature(f: Feature): string {
  const p = `${f.pos.x},${f.pos.y},${f.pos.z}`.padEnd(16);
  const parts = [`${"  ".repeat(f.depth)}${f.itemId} ${f.name ?? "?"}`];
  if (f.classes.length) parts.push(`[${f.classes.join(",")}${f.floorChange ? `:${f.floorChange}` : ""}]`);
  if (f.aid !== undefined) parts.push(`aid=${f.aid}`);
  if (f.uid !== undefined) parts.push(`uid=${f.uid}`);
  if (f.teleDest) parts.push(`tele=>${f.teleDest.x},${f.teleDest.y},${f.teleDest.z}`);
  if (f.houseId !== undefined) parts.push(`house=${f.houseId}`);
  if (f.houseDoorId !== undefined) parts.push(`doorid=${f.houseDoorId}`);
  if (f.depotId !== undefined) parts.push(`depot=${f.depotId}`);
  if (f.count !== undefined) parts.push(`count=${f.count}`);
  if (f.parentId !== undefined) parts.push(`in=${f.parentId}`);
  if (f.contents) parts.push(`contents=[${f.contents.join(",")}]`);
  if (f.text !== undefined) parts.push(`text=${JSON.stringify(f.text.slice(0, 60))}`);
  return `${p}${parts.join(" ")}`;
}

export function formatInspect(r: InspectReport, _opt: { all?: boolean } = {}): string {
  const lines = [
    `tiles: ${r.tiles} (${Object.entries(r.tilesByFloor).map(([z, n]) => `z${z}=${n}`).join(" ")}), house tiles: ${r.houseTiles}, items: ${r.items}`,
    `features: ${r.features.length}`,
    ...r.features.map(formatFeature),
  ];
  return lines.join("\n") + "\n";
}
