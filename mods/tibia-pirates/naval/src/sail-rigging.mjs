import { fittingItem } from './ship-classes.mjs';
export const SAIL_RIGS = Object.freeze([
  Object.freeze({ id: 'rigging-a', x: -2.8, y: 0, share: 1 / 3, openModel: 'mast-short-open', foldedModel: 'mast-short-folded' }),
  Object.freeze({ id: 'rigging', x: 1.4, y: 0, share: 2 / 3, openModel: 'lateen-tall', foldedModel: 'construction-lateen-tall-folded' }),
]);
export const isSailModel=kind=>/^(mast|lateen|sail-)/.test(kind)||/^construction-(lateen|square)-/.test(kind);
export const createSails = (area = 8) => SAIL_RIGS.map(rig => ({ id: rig.id, x: rig.x, y: rig.y, maxArea: area * rig.share, deployment: .75, trim: 0, previousDeployment: .75 }));
export function setSailDeployment(sail, amount) {
  amount = Math.max(0, Math.min(1, amount));
  if (amount === 0 && sail.deployment > 0) sail.previousDeployment = sail.deployment;
  sail.deployment = amount;
}
export function toggleSail(sail) { setSailDeployment(sail, sail.deployment > 0 ? 0 : sail.previousDeployment || .75); }
/** Legacy values are summaries only. Forces and controls always use the individual sails. */
export function summarizeSails(ship) {
  const area = ship.sails.reduce((sum, sail) => sum + sail.maxArea, 0);
  const openArea = ship.sails.reduce((sum, sail) => sum + sail.maxArea * sail.deployment, 0);
  ship.sail = area ? openArea / area : 0;
  ship.sailTrim = openArea ? ship.sails.reduce((sum, sail) => sum + sail.trim * sail.maxArea * sail.deployment, 0) / openArea : 0;
}
export function sailAppearance(ship, id) {
  const rig = SAIL_RIGS.find(r => r.id === id), sail = ship.sails?.find(s => s.id === id);
  const equipped = ship.layout?.fittings.find(f => f.id === id), item = equipped && fittingItem(ship.layout?.appearances?.[id]??equipped.model);
  const defaults=rig??SAIL_RIGS[1];
  return { kind: (sail?.deployment ?? ship.sail) > 0 ? (item?.model ?? defaults.openModel) : (item?.foldedModel ?? defaults.foldedModel), trim: sail?.trim ?? ship.sailTrim ?? 0 };
}
