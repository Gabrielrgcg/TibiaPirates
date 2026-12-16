import { boundsOf, inAny, type Bounds, type Box } from "./geometry.ts";
import { tilesInBoxes } from "./inspect.ts";
import { ATTR, groupTilesIntoAreas, openMap, removeAttr, walkItems, type OtbmMap, type Position, type Tile } from "./otbm.ts";

export interface ExtractResult {
  map: OtbmMap;
  origin: { x: number; y: number };
  size: { w: number; h: number; minZ: number; maxZ: number };
  tiles: number;
  teleportsRebased: number;
  teleportsOutside: { pos: Position; dest: Position }[];
  strippedHouseTiles: { pos: Position; houseId: number }[];
}

/**
 * Copy every tile inside the boxes into a new map whose minimum corner is (0,0). z is unchanged.
 * Teleport destinations inside the boxes are rebased; outside ones are left as they are and
 * reported (verify fails on them). House tiles become plain tiles.
 */
export function extractTiles(tiles: Iterable<Tile>, boxes: Box[], header: Omit<OtbmMap, "nodes">, label = "template", grown?: Bounds): ExtractResult {
  // grown: the bounds of the boxes plus the view halo (pipeline: tiles drawn around the play area, outside the boxes)
  const b = grown ?? boundsOf(boxes);
  const origin = { x: b.minX, y: b.minY };
  const out: Tile[] = [];
  const res: ExtractResult = {
    map: undefined as unknown as OtbmMap,
    origin,
    size: { w: b.maxX - b.minX + 1, h: b.maxY - b.minY + 1, minZ: b.minZ, maxZ: b.maxZ },
    tiles: 0,
    teleportsRebased: 0,
    teleportsOutside: [],
    strippedHouseTiles: [],
  };
  for (const src of tiles) {
    const t: Tile = structuredClone(src);
    t.x -= origin.x;
    t.y -= origin.y;
    if (t.houseId !== undefined) {
      res.strippedHouseTiles.push({ pos: { x: t.x, y: t.y, z: t.z }, houseId: t.houseId });
      delete t.houseId;
      for (const { item } of walkItems(t.items)) removeAttr(item, ATTR.HOUSEDOORID);
    }
    for (const { item } of walkItems(t.items)) {
      const a = item.attrs.find((x) => x.id === ATTR.TELE_DEST);
      if (!a) continue;
      const dest = a.value as Position;
      if (inAny(dest, boxes)) {
        a.value = { x: dest.x - origin.x, y: dest.y - origin.y, z: dest.z };
        res.teleportsRebased++;
      } else {
        res.teleportsOutside.push({ pos: { x: t.x, y: t.y, z: t.z }, dest });
      }
    }
    out.push(t);
    res.tiles++;
  }
  res.map = {
    ...header,
    width: res.size.w,
    height: res.size.h,
    attrs: [{ id: ATTR.DESCRIPTION, value: `TibiaWeb ${label}; origin ${origin.x},${origin.y}; boxes ${boxes.length}` }],
    nodes: groupTilesIntoAreas(out).map((area) => ({ kind: "area", area })),
  };
  return res;
}

export function extractStream(buf: Uint8Array, boxes: Box[], label?: string): ExtractResult {
  const header = openMap(buf).header;
  return extractTiles(tilesInBoxes(buf, boxes), boxes, header, label);
}
