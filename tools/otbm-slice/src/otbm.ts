/**
 * OTBM map model on top of the generic OTB codec.
 *
 * Mirrors what TFS (iomap.cpp / item.cpp) reads:
 *   root (props: u32 version, u16 width, u16 height, u32 itemsMajor, u32 itemsMinor)
 *   └ MAP_DATA (2) props: attributes 1 description / 11 spawn file / 13 house file (u16-length strings)
 *     ├ TILE_AREA (4) props: u16 x, u16 y, u8 z
 *     │ └ TILE (5) | HOUSETILE (14) props: u8 dx, u8 dy, [u32 houseId], then attributes
 *     │      3 TILE_FLAGS u32, 9 ITEM u16 (inline item with no attributes)
 *     │   └ ITEM (6) props: u16 id, then item attributes; children are container contents
 *     ├ TOWNS (12) └ TOWN (13) props: u32 id, string name, u16 x, u16 y, u8 z
 *     └ WAYPOINTS (15) └ WAYPOINT (16) props: string name, u16 x, u16 y, u8 z
 *
 * Every model object can be written back to exactly the bytes it was read from (proved by tests
 * and by the real-map round trip).
 */
import { ByteSink, lazyChildren, lazyProps, materialize, openOtb, parseOtb, serializeOtb, writeNode, type LazyNode, type OtbNode } from "./otb.ts";

export interface Position {
  x: number;
  y: number;
  z: number;
}

export const NODE = {
  MAP_DATA: 2,
  TILE_AREA: 4,
  TILE: 5,
  ITEM: 6,
  TOWNS: 12,
  TOWN: 13,
  HOUSETILE: 14,
  WAYPOINTS: 15,
  WAYPOINT: 16,
} as const;

export const ATTR = {
  DESCRIPTION: 1,
  EXT_FILE: 2,
  TILE_FLAGS: 3,
  ACTION_ID: 4,
  UNIQUE_ID: 5,
  TEXT: 6,
  DESC: 7,
  TELE_DEST: 8,
  ITEM: 9,
  DEPOT_ID: 10,
  EXT_SPAWN_FILE: 11,
  RUNE_CHARGES: 12,
  EXT_HOUSE_FILE: 13,
  HOUSEDOORID: 14,
  COUNT: 15,
  DURATION: 16,
  DECAYING_STATE: 17,
  WRITTENDATE: 18,
  WRITTENBY: 19,
  SLEEPERGUID: 20,
  SLEEPSTART: 21,
  CHARGES: 22,
} as const;

export const TILEFLAG = {
  PROTECTIONZONE: 1 << 0,
  NOPVPZONE: 1 << 2,
  NOLOGOUT: 1 << 3,
  PVPZONE: 1 << 4,
} as const;

type AttrKind = "u8" | "u16" | "u32" | "i32" | "str" | "pos";

/** Item attribute ids this codec understands, with their wire type. Anything else → rawTail. */
const ITEM_ATTR_KIND: Record<number, AttrKind> = {
  [ATTR.ACTION_ID]: "u16",
  [ATTR.UNIQUE_ID]: "u16",
  [ATTR.TEXT]: "str",
  [ATTR.DESC]: "str",
  [ATTR.TELE_DEST]: "pos",
  [ATTR.DEPOT_ID]: "u16",
  [ATTR.RUNE_CHARGES]: "u8",
  [ATTR.HOUSEDOORID]: "u8",
  [ATTR.COUNT]: "u8",
  [ATTR.DURATION]: "i32",
  [ATTR.DECAYING_STATE]: "u8",
  [ATTR.WRITTENDATE]: "u32",
  [ATTR.WRITTENBY]: "str",
  [ATTR.SLEEPERGUID]: "u32",
  [ATTR.SLEEPSTART]: "u32",
  [ATTR.CHARGES]: "u16",
};

export type AttrValue = number | string | Position;

export interface ItemAttr {
  id: number;
  value: AttrValue;
}

export interface Item {
  id: number;
  attrs: ItemAttr[];
  /** Container contents (OTBM child item nodes). */
  items: Item[];
  /** Stored as an OTBM_ATTR_ITEM (u16 id only) inside the tile props instead of a child node. */
  inline?: boolean;
  /** Unparsed attribute bytes (from the first attribute id this codec does not know). */
  rawTail?: Uint8Array;
}

export interface Tile {
  x: number;
  y: number;
  z: number;
  houseId?: number;
  flags?: number;
  /** Inline items first (props order), then child item nodes. */
  items: Item[];
}

export interface TileArea {
  x: number;
  y: number;
  z: number;
  tiles: Tile[];
}

export interface Town {
  id: number;
  name: string;
  temple: Position;
}

export interface Waypoint {
  name: string;
  pos: Position;
}

export type MapNode =
  | { kind: "area"; area: TileArea }
  | { kind: "towns"; towns: Town[] }
  | { kind: "waypoints"; waypoints: Waypoint[] }
  | { kind: "raw"; node: OtbNode };

export interface MapHeader {
  identifier: Uint8Array;
  rootType: number;
  version: number;
  width: number;
  height: number;
  itemsMajor: number;
  itemsMinor: number;
  /** Root props after the 16-byte header (normally empty). */
  rootExtra: Uint8Array;
  mapDataType: number;
  attrs: { id: number; value: string }[];
}

export interface OtbmMap extends MapHeader {
  nodes: MapNode[];
}

export class OtbmFormatError extends Error {}

// ---------------------------------------------------------------- byte helpers

/** Bytes → string with one char per byte (true ISO-8859-1; TextDecoder("latin1") is cp1252). */
export function bytesToStr(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return s;
}

function strToBytes(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c > 0xff) throw new OtbmFormatError(`string has a non-latin1 character: ${JSON.stringify(s)}`);
    out[i] = c;
  }
  return out;
}

class Reader {
  pos = 0;
  readonly buf: Uint8Array;
  constructor(buf: Uint8Array) {
    this.buf = buf;
  }
  get left(): number {
    return this.buf.length - this.pos;
  }
  need(n: number, what: string): void {
    if (this.left < n) throw new OtbmFormatError(`truncated ${what}`);
  }
  u8(what = "u8"): number {
    this.need(1, what);
    return this.buf[this.pos++]!;
  }
  u16(what = "u16"): number {
    this.need(2, what);
    const v = this.buf[this.pos]! | (this.buf[this.pos + 1]! << 8);
    this.pos += 2;
    return v;
  }
  u32(what = "u32"): number {
    this.need(4, what);
    const b = this.buf;
    const p = this.pos;
    const v = (b[p]! | (b[p + 1]! << 8) | (b[p + 2]! << 16) | (b[p + 3]! << 24)) >>> 0;
    this.pos += 4;
    return v;
  }
  i32(what = "i32"): number {
    return this.u32(what) | 0;
  }
  str(what = "string"): string {
    const n = this.u16(what);
    this.need(n, what);
    const s = bytesToStr(this.buf.subarray(this.pos, this.pos + n));
    this.pos += n;
    return s;
  }
  pos3(what = "position"): Position {
    return { x: this.u16(what), y: this.u16(what), z: this.u8(what) };
  }
  rest(): Uint8Array {
    const r = this.buf.slice(this.pos);
    this.pos = this.buf.length;
    return r;
  }
}

class Writer {
  private bytes: number[] = [];
  u8(v: number): this {
    this.bytes.push(v & 0xff);
    return this;
  }
  u16(v: number): this {
    this.bytes.push(v & 0xff, (v >> 8) & 0xff);
    return this;
  }
  u32(v: number): this {
    this.bytes.push(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff);
    return this;
  }
  str(s: string): this {
    const b = strToBytes(s);
    if (b.length > 0xffff) throw new OtbmFormatError("string longer than 65535 bytes");
    this.u16(b.length);
    for (const x of b) this.bytes.push(x);
    return this;
  }
  pos3(p: Position): this {
    return this.u16(p.x).u16(p.y).u8(p.z);
  }
  raw(b: Uint8Array): this {
    for (const x of b) this.bytes.push(x);
    return this;
  }
  done(): Uint8Array {
    return Uint8Array.from(this.bytes);
  }
}

// ---------------------------------------------------------------- items

function readItemAttrs(r: Reader, item: Item): void {
  while (r.left > 0) {
    const start = r.pos;
    const id = r.buf[r.pos]!;
    const kind = ITEM_ATTR_KIND[id];
    if (kind === undefined) {
      item.rawTail = r.rest();
      return;
    }
    r.pos++;
    try {
      switch (kind) {
        case "u8":
          item.attrs.push({ id, value: r.u8() });
          break;
        case "u16":
          item.attrs.push({ id, value: r.u16() });
          break;
        case "u32":
          item.attrs.push({ id, value: r.u32() });
          break;
        case "i32":
          item.attrs.push({ id, value: r.i32() });
          break;
        case "str":
          item.attrs.push({ id, value: r.str() });
          break;
        case "pos":
          item.attrs.push({ id, value: r.pos3() });
          break;
      }
    } catch (e) {
      // A known id whose payload is truncated: keep the bytes verbatim rather than lose them.
      if (!(e instanceof OtbmFormatError)) throw e;
      r.pos = start;
      item.rawTail = r.rest();
      return;
    }
  }
}

function writeItemAttrs(w: Writer, item: Item): void {
  for (const a of item.attrs) {
    const kind = ITEM_ATTR_KIND[a.id];
    if (kind === undefined) throw new OtbmFormatError(`cannot encode unknown item attribute ${a.id}`);
    w.u8(a.id);
    switch (kind) {
      case "u8":
        w.u8(a.value as number);
        break;
      case "u16":
        w.u16(a.value as number);
        break;
      case "u32":
      case "i32":
        w.u32(a.value as number);
        break;
      case "str":
        w.str(a.value as string);
        break;
      case "pos":
        w.pos3(a.value as Position);
        break;
    }
  }
  if (item.rawTail) w.raw(item.rawTail);
}

export function decodeItem(node: OtbNode): Item {
  if (node.type !== NODE.ITEM) throw new OtbmFormatError(`expected item node, got type ${node.type}`);
  const r = new Reader(node.props);
  const item: Item = { id: r.u16("item id"), attrs: [], items: [] };
  readItemAttrs(r, item);
  for (const c of node.children) item.items.push(decodeItem(c));
  return item;
}

export function encodeItem(item: Item): OtbNode {
  const w = new Writer().u16(item.id);
  writeItemAttrs(w, item);
  return { type: NODE.ITEM, props: w.done(), children: item.items.map(encodeItem) };
}

// ---------------------------------------------------------------- tiles / areas

export function decodeTile(node: OtbNode, area: { x: number; y: number; z: number }): Tile {
  if (node.type !== NODE.TILE && node.type !== NODE.HOUSETILE) {
    throw new OtbmFormatError(`unknown tile node type ${node.type}`);
  }
  const r = new Reader(node.props);
  const tile: Tile = { x: area.x + r.u8("tile x"), y: area.y + r.u8("tile y"), z: area.z, items: [] };
  if (node.type === NODE.HOUSETILE) tile.houseId = r.u32("house id");
  let sawInline = false;
  while (r.left > 0) {
    const attr = r.u8();
    if (attr === ATTR.TILE_FLAGS) {
      if (tile.flags !== undefined || sawInline) {
        throw new OtbmFormatError(`tile ${tile.x},${tile.y},${tile.z}: unsupported tile attribute order`);
      }
      tile.flags = r.u32("tile flags");
    } else if (attr === ATTR.ITEM) {
      tile.items.push({ id: r.u16("inline item"), attrs: [], items: [], inline: true });
      sawInline = true;
    } else {
      throw new OtbmFormatError(`tile ${tile.x},${tile.y},${tile.z}: unknown tile attribute ${attr}`);
    }
  }
  for (const c of node.children) tile.items.push(decodeItem(c));
  return tile;
}

export function encodeTile(tile: Tile, area: { x: number; y: number; z: number }): OtbNode {
  const dx = tile.x - area.x;
  const dy = tile.y - area.y;
  if (tile.z !== area.z) throw new OtbmFormatError(`tile ${tile.x},${tile.y},${tile.z} is on another floor than its area`);
  if (dx < 0 || dx > 255 || dy < 0 || dy > 255) {
    throw new OtbmFormatError(`tile ${tile.x},${tile.y} offset does not fit area ${area.x},${area.y}`);
  }
  const w = new Writer().u8(dx).u8(dy);
  if (tile.houseId !== undefined) w.u32(tile.houseId);
  if (tile.flags !== undefined) w.u8(ATTR.TILE_FLAGS).u32(tile.flags);
  const children: OtbNode[] = [];
  for (const it of tile.items) {
    if (it.inline) {
      if (children.length > 0) throw new OtbmFormatError(`tile ${tile.x},${tile.y},${tile.z}: inline item after child items`);
      if (it.attrs.length || it.items.length || it.rawTail) {
        throw new OtbmFormatError(`tile ${tile.x},${tile.y},${tile.z}: inline item ${it.id} carries attributes`);
      }
      w.u8(ATTR.ITEM).u16(it.id);
    } else {
      children.push(encodeItem(it));
    }
  }
  return { type: tile.houseId !== undefined ? NODE.HOUSETILE : NODE.TILE, props: w.done(), children };
}

export function decodeArea(node: OtbNode): TileArea {
  if (node.type !== NODE.TILE_AREA) throw new OtbmFormatError(`expected tile area, got ${node.type}`);
  const r = new Reader(node.props);
  const area: TileArea = { x: r.u16("area x"), y: r.u16("area y"), z: r.u8("area z"), tiles: [] };
  if (r.left > 0) throw new OtbmFormatError("tile area has extra props");
  for (const c of node.children) area.tiles.push(decodeTile(c, area));
  return area;
}

export function encodeArea(area: TileArea): OtbNode {
  return {
    type: NODE.TILE_AREA,
    props: new Writer().u16(area.x).u16(area.y).u8(area.z).done(),
    children: area.tiles.map((t) => encodeTile(t, area)),
  };
}

/** Bucket tiles into 256×256 areas per floor, in first-seen order (RME convention). */
export function groupTilesIntoAreas(tiles: Iterable<Tile>): TileArea[] {
  const byKey = new Map<string, TileArea>();
  for (const t of tiles) {
    const ax = t.x & ~0xff;
    const ay = t.y & ~0xff;
    const key = `${ax},${ay},${t.z}`;
    let a = byKey.get(key);
    if (!a) {
      a = { x: ax, y: ay, z: t.z, tiles: [] };
      byKey.set(key, a);
    }
    a.tiles.push(t);
  }
  return [...byKey.values()];
}

// ---------------------------------------------------------------- towns / waypoints

function decodeTowns(node: OtbNode): Town[] {
  return node.children.map((c) => {
    if (c.type !== NODE.TOWN) throw new OtbmFormatError(`unknown town node ${c.type}`);
    const r = new Reader(c.props);
    const town = { id: r.u32(), name: r.str(), temple: r.pos3() };
    if (r.left) throw new OtbmFormatError("town has extra props");
    return town;
  });
}

function encodeTowns(towns: Town[]): OtbNode {
  return {
    type: NODE.TOWNS,
    props: new Uint8Array(0),
    children: towns.map((t) => ({
      type: NODE.TOWN,
      props: new Writer().u32(t.id).str(t.name).pos3(t.temple).done(),
      children: [],
    })),
  };
}

function decodeWaypoints(node: OtbNode): Waypoint[] {
  return node.children.map((c) => {
    if (c.type !== NODE.WAYPOINT) throw new OtbmFormatError(`unknown waypoint node ${c.type}`);
    const r = new Reader(c.props);
    const wp = { name: r.str(), pos: r.pos3() };
    if (r.left) throw new OtbmFormatError("waypoint has extra props");
    return wp;
  });
}

function encodeWaypoints(wps: Waypoint[]): OtbNode {
  return {
    type: NODE.WAYPOINTS,
    props: new Uint8Array(0),
    children: wps.map((w) => ({ type: NODE.WAYPOINT, props: new Writer().str(w.name).pos3(w.pos).done(), children: [] })),
  };
}

export function decodeMapNode(node: OtbNode): MapNode {
  switch (node.type) {
    case NODE.TILE_AREA:
      return { kind: "area", area: decodeArea(node) };
    case NODE.TOWNS:
      return { kind: "towns", towns: decodeTowns(node) };
    case NODE.WAYPOINTS:
      return { kind: "waypoints", waypoints: decodeWaypoints(node) };
    default:
      return { kind: "raw", node };
  }
}

export function encodeMapNode(n: MapNode): OtbNode {
  switch (n.kind) {
    case "area":
      return encodeArea(n.area);
    case "towns":
      return encodeTowns(n.towns);
    case "waypoints":
      return encodeWaypoints(n.waypoints);
    case "raw":
      return n.node;
  }
}

// ---------------------------------------------------------------- header

function decodeHeader(identifier: Uint8Array, root: { type: number; props: Uint8Array }, mapData: { type: number; props: Uint8Array }): MapHeader {
  const r = new Reader(root.props);
  const h: MapHeader = {
    identifier,
    rootType: root.type,
    version: r.u32("header version"),
    width: r.u16("width"),
    height: r.u16("height"),
    itemsMajor: r.u32("items major"),
    itemsMinor: r.u32("items minor"),
    rootExtra: r.rest(),
    mapDataType: mapData.type,
    attrs: [],
  };
  if (mapData.type !== NODE.MAP_DATA) throw new OtbmFormatError(`expected map data node, got ${mapData.type}`);
  const m = new Reader(mapData.props);
  while (m.left > 0) {
    const id = m.u8();
    if (id !== ATTR.DESCRIPTION && id !== ATTR.EXT_SPAWN_FILE && id !== ATTR.EXT_HOUSE_FILE && id !== ATTR.EXT_FILE) {
      throw new OtbmFormatError(`unknown map data attribute ${id}`);
    }
    h.attrs.push({ id, value: m.str() });
  }
  return h;
}

function encodeRootProps(h: MapHeader): Uint8Array {
  return new Writer().u32(h.version).u16(h.width).u16(h.height).u32(h.itemsMajor).u32(h.itemsMinor).raw(h.rootExtra).done();
}

function encodeMapDataProps(h: MapHeader): Uint8Array {
  const w = new Writer();
  for (const a of h.attrs) w.u8(a.id).str(a.value);
  return w.done();
}

export function headerOf(map: OtbmMap): MapHeader {
  const { nodes: _nodes, ...h } = map;
  return h;
}

// ---------------------------------------------------------------- whole map

export function decodeMap(buf: Uint8Array): OtbmMap {
  const f = parseOtb(buf);
  if (f.root.children.length !== 1) throw new OtbmFormatError("root must hold exactly one map data node");
  const md = f.root.children[0]!;
  const header = decodeHeader(f.identifier, f.root, md);
  return { ...header, nodes: md.children.map(decodeMapNode) };
}

export function encodeMap(map: OtbmMap): Uint8Array {
  return serializeOtb({
    identifier: map.identifier,
    root: {
      type: map.rootType,
      props: encodeRootProps(map),
      children: [{ type: map.mapDataType, props: encodeMapDataProps(map), children: map.nodes.map(encodeMapNode) }],
    },
  });
}

export function* allTiles(map: OtbmMap): Generator<Tile> {
  for (const n of map.nodes) if (n.kind === "area") yield* n.area.tiles;
}

// ---------------------------------------------------------------- streaming (large maps)

export interface MapStream {
  header: MapHeader;
  /** Lazily enumerates MAP_DATA children (tile areas, towns, waypoints) without decoding them. */
  children(): Generator<LazyNode>;
  materialize(n: LazyNode): OtbNode;
  /** Base position of a TILE_AREA node, read without decoding its tiles. */
  areaBase(n: LazyNode): Position;
}

export function openMap(buf: Uint8Array): MapStream {
  const { identifier, root } = openOtb(buf);
  const kids = [...lazyChildren(buf, root)];
  if (kids.length !== 1) throw new OtbmFormatError("root must hold exactly one map data node");
  const md = kids[0]!;
  const header = decodeHeader(identifier, { type: root.type, props: lazyProps(buf, root) }, { type: md.type, props: lazyProps(buf, md) });
  return {
    header,
    children: () => lazyChildren(buf, md),
    materialize: (n) => materialize(buf, n),
    areaBase: (n) => {
      const r = new Reader(lazyProps(buf, n));
      return { x: r.u16(), y: r.u16(), z: r.u8() };
    },
  };
}

/** Write a map from a header plus MAP_DATA children given as nodes or raw (already escaped) byte ranges. */
export function writeMapStream(header: MapHeader, children: Iterable<OtbNode | Uint8Array>): Uint8Array {
  const sink = new ByteSink();
  sink.bytes(header.identifier);
  writeNodeOpen(sink, header.rootType, encodeRootProps(header));
  writeNodeOpen(sink, header.mapDataType, encodeMapDataProps(header));
  for (const c of children) {
    if (c instanceof Uint8Array) sink.bytes(c);
    else writeNode(sink, c);
  }
  sink.byte(0xff);
  sink.byte(0xff);
  return sink.toBytes();
}

function writeNodeOpen(sink: ByteSink, type: number, props: Uint8Array): void {
  // Write node start + escaped props, without children/end (closed by caller).
  const tmp = new ByteSink();
  writeNode(tmp, { type, props, children: [] });
  const b = tmp.toBytes();
  sink.bytes(b.subarray(0, b.length - 1));
}

// ---------------------------------------------------------------- attribute helpers

export function getAttr(item: Item, id: number): AttrValue | undefined {
  return item.attrs.find((a) => a.id === id)?.value;
}

export function setAttr(item: Item, id: number, value: AttrValue): void {
  const a = item.attrs.find((x) => x.id === id);
  if (a) a.value = value;
  else item.attrs.push({ id, value });
}

export function removeAttr(item: Item, id: number): AttrValue | undefined {
  const i = item.attrs.findIndex((a) => a.id === id);
  if (i < 0) return undefined;
  const [a] = item.attrs.splice(i, 1);
  return a!.value;
}

/** Depth-first walk over every item of a tile, including container contents. */
export function* walkItems(items: Item[], depth = 0, parent?: Item): Generator<{ item: Item; depth: number; parent?: Item }> {
  for (const it of items) {
    yield { item: it, depth, parent };
    yield* walkItems(it.items, depth + 1, it);
  }
}

export function posKey(p: Position): string {
  return `${p.x},${p.y},${p.z}`;
}
