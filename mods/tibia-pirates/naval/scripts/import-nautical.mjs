import {cosmeticCatalog} from '../src/cosmetics.mjs';
/** Read-only upstream import: original recipes and previews, never modifies the Aseprite library. */
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { withPiercingCannon } from './register-damage-assets.mjs';
import { STEERING_WHEEL_SCALE, STEERING_WHEEL_FOOTPRINT } from '../src/fitting-scale.mjs';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), repo = resolve(root, '../../..');
const source = resolve(process.argv[2] ?? resolve(repo, '../../TibiaCraft'));
const { nauticalEntries } = await import(pathToFileURL(join(source, 'scripts/lib/nautical-collection.mjs')));
const entries = nauticalEntries(source), models = JSON.parse(await readFile(join(root, 'assets/models.json'), 'utf8'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const classes = [{ id: 'wooden-boat', name: 'Wooden Boat', length: 9, beam: 5, family: 'boat', price: 25000 },
  { id: 'caravel', name: 'Caravel', length: 11, beam: 5, family: 'caravel', price: 0 },
  { id: 'galleon', name: 'Galleon', length: 15, beam: 7, family: 'caravel', price: 75000 }];
const included = new Set(['boat-steering-wheel', 'rudder', 'anchor-rope', 'anchor-chain', 'mast-short-open', 'mast-tall-open', 'lateen-tall', 'cannon-small', 'harpoon-large', 'repair-chest']);
// Upstream TibiaCraft names we don't ship (PR #1 review: franchise-style figureheads). Upstream file paths stay as
// provenance; the catalog id, name and preview use our own names, and the old ids remain aliases for one release.
const RENAMED = { 'merry-sheep': { id: 'carlin-ewe', name: 'Carlin Ewe' }, 'sunny-lion': { id: 'darama-lion', name: 'Darama Lion' }, 'moby-whale': { id: 'svargrond-whale', name: 'Svargrond Whale' } };
const ALIASES = Object.fromEntries(Object.entries(RENAMED).map(([old, r]) => [old, r.id]));
const items = [], inventory = [];
await mkdir(join(root, 'assets/catalog'), { recursive: true });
for (const entry of entries) {
  const bytes = await readFile(join(source, 'public', entry.source));
  const upstream = entry.id.split('/').at(-1), own = RENAMED[upstream];
  const record = { id: own ? entry.id.replace(/[^/]+$/, own.id) : entry.id, libraryId: entry.libraryId, name: own?.name ?? entry.name, category: entry.group, source: entry.source, sourceSha256: hash(bytes), width: entry.width, height: entry.height, frames: entry.frames };
  const geometry = entry.modelKey && entry.pack !== 'whale-surface';
  if (geometry) {
    const file = `${entry.pack}/${upstream}-model.json`, recipe = await readFile(join(source, 'public/game-assets/tibiacraft', file));
    const model = JSON.parse(recipe); let low = 0, high = 0;
    for (const part of model.scene.parts) { const r = Math.hypot(part.sx, part.sy, part.sz) / 2, xy = Math.hypot(part.x, part.y) + r; low = Math.min(low, -xy - .5 * (part.z + r)); high = Math.max(high, xy - .5 * (part.z - r)); }
    const id = own?.id ?? upstream, size = Math.ceil(high - low + 8);
    models[id] = { width: size, height: size, scene: model.scene, options: { ...model.options, scale: model.options.scale * (id === 'boat-steering-wheel' ? STEERING_WHEEL_SCALE : 1), x: 4 - low, y: 4 - low } };
    record.model = id; record.recipe = file; record.recipeSha256 = hash(recipe);
    record.preview = `catalog/${id}.png`; await copyFile(join(source, 'public', entry.icon), join(root, 'assets', record.preview));
    const component = entry.pack === 'ship-hulls-24' || id.endsWith('-folded') || id === 'anchor-body';
    record.compatibility = component ? 'component' : 'fitting';
    if (!component) {
      const sail = /^(sail-|mast-|lateen-)/.test(id), weapon = /^(cannon-|harpoon-)/.test(id);
      const kind = sail ? 'rigging' : id === 'boat-steering-wheel' ? 'helm' : id === 'rudder' ? 'rudder' : id.startsWith('anchor-') ? 'anchor' : id === 'lookout-mast' ? 'lookout' : weapon ? id.startsWith('cannon-') ? 'cannon' : 'harpoon' : 'decoration';
      const mount = sail ? 'mast' : kind === 'helm' ? 'quarterdeck' : kind === 'rudder' ? 'stern' : kind === 'anchor' || weapon || id === 'shield-rail' || id === 'boarding-plank' ? 'rail' : entry.pack === 'ship-prows-24' || id === 'bowsprit' ? 'bow' : id.startsWith('lantern-') || id === 'captain-cabin' ? 'stern-deck' : 'deck';
      const footprint = kind === 'rigging' ? [.16, .16] : kind === 'helm' ? STEERING_WHEEL_FOOTPRINT : kind === 'anchor' ? [.29, .22] : kind === 'cannon' ? [.4, .34] : kind === 'harpoon' ? [.36, .36] : id === 'captain-cabin' ? [.58, .58] : kind === 'lookout' ? [.2, .2] : id === 'bowsprit' ? [.15, .15] : [.28, .28];
      const item = { id, name: own?.name ?? entry.name, category: entry.group, model: id, preview: record.preview, kind, mount, footprint,
        limit: kind === 'lookout' || kind === 'helm' || kind === 'rudder' || mount === 'bow' || id === 'captain-cabin' ? 1 : kind === 'rigging' || kind === 'anchor' || kind === 'harpoon' ? 2 : kind === 'cannon' ? 6 : 8,
        price: included.has(id) ? 0 : id === 'lookout-mast' ? 5000 : sail || weapon ? 2500 : 500,
        included: included.has(id) };
      if (sail) item.foldedModel = id.startsWith('sail-') ? id + '-folded' : /tall/.test(id) ? 'mast-tall-folded' : 'mast-short-folded';
      if (kind === 'lookout') {
        const floor = model.scene.parts.find(p => /nest.*(floor|platform)|platform|nest.*base/i.test(p.name));
        item.nest = floor ? { x: floor.x / 32, y: floor.y / 32, z: (floor.z + floor.sz / 2) / 32 } : { x: 0, y: 0, z: 2.15 };
      }
      items.push(item);
    }
  } else record.compatibility = 'reference-only';
  inventory.push(record);
}
items.push({ id: 'repair-chest', name: 'Repair Chest', category: 'Deck Cargo', kind: 'repair', mount: 'deck', model: 'repair-chest', footprint: [.39, .28], limit: 1, price: 0, included: true });
const layouts = {};
for (const cls of classes) {
  const sx = cls.length / 11, sy = cls.beam / 5, fittings = [];
  const put = (id, model, x, y, rotation = 0) => fittings.push({ id, model, x: +(x * sx).toFixed(3), y: +(y * sy).toFixed(3), rotation });
  put('helm', 'boat-steering-wheel', -4.5, 0); put('rudder', 'rudder', -6.55, 0);
  put('rigging-a', 'mast-short-open', -2.8, 0); put('rigging', 'lateen-tall', 1.4, 0);
  put('repair', 'repair-chest', -3, 1.65);
  put('anchor-port', 'anchor-rope', -4.5, -2.1); put('anchor-starboard', 'anchor-chain', -4.5, 2.1, 180);
  for (const [n, x] of [-2, 0, 2].entries()) { put(`port-${n}`, 'cannon-small', x, -2.15, -90); put(`starboard-${n}`, 'cannon-small', x, 2.15, 90); }
  put('harpoon-port', 'harpoon-large', 3.5, -1.15, -45); put('harpoon-starboard', 'harpoon-large', 3.5, 1.15, 45);
  layouts[cls.id] = { classId: cls.id, fittings };
}
const catalog = { version: 1, maxFittings: 47, aliases: ALIASES, classes, items, defaults: layouts, inventory };
await writeFile(join(root, 'assets/models.json'), JSON.stringify(models));
await writeFile(join(root, 'assets/catalog.json'), JSON.stringify(withPiercingCannon(catalog), null, 2) + '\n');
await mkdir(join(repo, 'server/data-overlay/pirates'), { recursive: true });
await writeFile(join(repo, 'server/data-overlay/pirates/cosmetics.json'), JSON.stringify(cosmeticCatalog(withPiercingCannon(catalog)),null,2)+'\n');
console.log(JSON.stringify({ inventory: inventory.length, recipes: Object.keys(models).length, products: items.length, classes: classes.length }));
