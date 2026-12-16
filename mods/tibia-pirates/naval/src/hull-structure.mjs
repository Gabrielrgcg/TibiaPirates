import {hydrateConstructionLayout} from './ship-construction.mjs';
import { shipClass } from './ship-classes.mjs';
import {pointedHull} from './pointed-hull.mjs';

/** One structural assembly for rendering and hull collision; fittings are separate. */
export function hullStructure(ship) {
  if (ship?.layout?.version === 2) return hydrateConstructionLayout(ship.layout).structures;
  const cls = shipClass(ship), half = (cls.length - 1) / 2, beam = (cls.beam - 1) / 2;
  const pieces=pointedHull(cls.length,cls.beam,cls.family);
  const put = (kind, x, y, z = 0, rotation = 0) => pieces.push({ kind, x, y, z, rotation });
  for (let x = -half; x < -half + 2; x++) for (let y = -beam + 1; y <= beam - 1; y++) put('deck', x, y, 1.85);
  return pieces;
}
