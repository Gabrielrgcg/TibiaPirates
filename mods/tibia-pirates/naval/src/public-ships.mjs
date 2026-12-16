import { defaultLayout, fittingItem } from './ship-classes.mjs';

/** Public appearances never change the authoritative hull, station geometry or tuning. */
export function publicShipLayout(mode, crewSize, cosmetics = {}) {
  if (!Number.isInteger(crewSize) || crewSize < 1 || crewSize > 5) throw Error('Choose a crew size from one to five.');
  const layout = defaultLayout(crewSize === 1 ? 'wooden-boat' : crewSize <= 3 ? 'caravel' : 'galleon');
  if (crewSize === 1) {
    // A fixed seven-tile hull keeps every manual job within a short solo walk.
    layout.preset = 'harbor-small';
    layout.fittings = [
      { id: 'helm', model: 'boat-steering-wheel', x: -2.8, y: 0, rotation: 0 },
      { id: 'rudder', model: 'rudder', x: -4.55, y: 0, rotation: 0 },
      { id: 'rigging', model: 'lateen-short', x: 0, y: 0, rotation: 0 },
      { id: 'anchor-port', model: 'anchor-rope', x: -2.8, y: -2.1, rotation: 0 },
      { id: 'anchor-starboard', model: 'anchor-chain', x: -2.8, y: 2.1, rotation: 180 },
      { id: 'port-0', model: 'cannon-small', x: -.65, y: -2.15, rotation: -90 },
      { id: 'starboard-0', model: 'cannon-small', x: -.65, y: 2.15, rotation: 90 },
      { id: 'harpoon-bow', model: 'harpoon-small', x: 2.45, y: 0, rotation: 0 },
    ];
  } else if (crewSize <= 3) {
    layout.fittings = layout.fittings.filter(f => fittingItem(f.model)?.kind !== 'cannon' || !f.id.endsWith('-2'));
  } else {
    layout.fittings.push({ id: 'lookout', model: 'lookout-mast', x: 0, y: 0, rotation: 0 });
  }
  if (mode === 'fishing') layout.fittings = layout.fittings.filter(f => fittingItem(f.model)?.kind !== 'cannon');
  for(const station of layout.fittings)if(station.id.startsWith('port-')&&fittingItem(station.model)?.kind==='cannon')station.model='cannon-piercing';
  layout.appearances = Object.fromEntries(Object.entries(cosmetics).filter(([id, model]) => {
    const station = layout.fittings.find(f => f.id === id);
    return id==='decoration'?fittingItem(model)?.kind==='decoration':station && fittingItem(station.model)?.kind === fittingItem(model)?.kind
      && (fittingItem(station.model)?.kind !== 'cannon' || (fittingItem(station.model)?.shotType ?? 'explosive') === (fittingItem(model)?.shotType ?? 'explosive'));
  }));
  return layout;
}
