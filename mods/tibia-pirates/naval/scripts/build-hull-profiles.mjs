import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { convexHull, transformPolygon } from '../src/convex-geometry.mjs';

export function deriveHullProfiles(models) {
  return Object.fromEntries(Object.entries(models).filter(([key]) => /^(boat|caravel)-(side|corner|bow|stern|slope|shoulder)(-port)?$/.test(key)).map(([key, model]) => {
    const points = model.scene.parts.flatMap(part => {
      if (part.kind !== 'Cube' || part.rx || part.ry || model.options.rx || model.options.ry) throw Error(`Unsupported hull solid: ${key}/${part.name}`);
      const corners = [-1, 1].flatMap(x => [-1, 1].map(y => ({ x: x * part.sx / 2, y: y * part.sy / 2 })));
      return transformPolygon(transformPolygon(corners, { ...part, heading: part.rz * Math.PI / 180 }), { x: 0, y: 0, heading: model.options.rz * Math.PI / 180 }, model.options.scale / 32);
    });
    return [key, convexHull(points).map(p => ({ x: +p.x.toFixed(8), y: +p.y.toFixed(8) }))];
  }));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const source = new URL('../assets/models.json', import.meta.url), target = new URL('../assets/hull-profiles.json', import.meta.url);
  const output = JSON.stringify(deriveHullProfiles(JSON.parse(await readFile(source, 'utf8'))), null, 2) + '\n';
  if (process.argv.includes('--check')) {
    if (await readFile(target, 'utf8') !== output) throw Error('Hull collision profiles are out of date; run build-hull-profiles.mjs.');
    console.log('Hull profiles match all original structural recipes.');
  } else { await writeFile(target, output); console.log('Generated hull profiles from original structural solids.'); }
}
