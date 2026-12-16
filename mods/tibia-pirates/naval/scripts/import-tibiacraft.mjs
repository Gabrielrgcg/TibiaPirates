/** Import only Gabriel's original Surface Creator models; never the Tibia sprite packs. */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { stripTypeScriptTypes } from 'node:module';
import { execFileSync } from 'node:child_process';
import { STEERING_WHEEL_SCALE } from '../src/fitting-scale.mjs';

const target = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = resolve(process.argv[2] ?? '../TibiaCraft');
const files = [
  ...['boat', 'caravel'].flatMap(f => ['side', 'corner', 'diagonal', 'bow', 'stern', 'slope', 'shoulder', 'shoulder-port'].map(p => [`${f}-${p}`, `ship-hulls-24/${f}-${p}-model.json`])),
  ...['boat-steering-wheel', 'mast-short-open', 'mast-short-folded', 'mast-tall-open', 'mast-tall-folded'].map(p => [p, `ship-props-24/${p}-model.json`]),
  ...['lateen-short', 'lateen-tall'].map(p => [p, `triangular-sails-24/${p}-model.json`]),
  ...['cannon-small', 'cannon-large', 'harpoon-small', 'harpoon-large'].map(p => [p, `ship-weapons-24/${p}-model.json`]),
];
await mkdir(join(target, 'vendor/tibiacraft'), { recursive: true });
await mkdir(join(target, 'assets'), { recursive: true });
const sha = text => createHash('sha256').update(text).digest('hex');
const provenance = { project: 'TibiaCraft', commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: source, encoding: 'utf8' }).trim(), files: {} };
for (const name of ['surface-renderer', 'fluid-physics']) {
  const path = `src/game/${name}.ts`, text = await readFile(join(source, path), 'utf8');
  provenance.files[path] = sha(text);
  await writeFile(join(target, `vendor/tibiacraft/${name}.mjs`), `// Imported from TibiaCraft ${provenance.commit}; see provenance.json and LICENSE.\n` + stripTypeScriptTypes(text));
}
const models = {};
for (const [key, path] of files) {
  const text = await readFile(join(source, 'public/game-assets/tibiacraft', path), 'utf8');
  provenance.files[`public/game-assets/tibiacraft/${path}`] = sha(text);
  const model = JSON.parse(text);
  // Conservative all-angle bounds preserve the original geometry and camera while reducing empty pixels.
  let low = 0, high = 0;
  for (const p of model.scene.parts) {
    const radius = Math.hypot(p.sx, p.sy, p.sz) / 2;
    const xy = Math.hypot(p.x, p.y) + radius;
    low = Math.min(low, -xy - .5 * (p.z + radius));
    high = Math.max(high, xy - .5 * (p.z - radius));
  }
  const size = Math.ceil(high - low + 8);
  models[key] = { width: size, height: size, scene: model.scene, options: { ...model.options, scale: model.options.scale * (key === 'boat-steering-wheel' ? STEERING_WHEEL_SCALE : 1), x: 4 - low, y: 4 - low } };
}
await writeFile(join(target, 'assets/models.json'), JSON.stringify(models));
await writeFile(join(target, 'vendor/tibiacraft/provenance.json'), JSON.stringify(provenance, null, 2) + '\n');
await writeFile(join(target, 'vendor/tibiacraft/LICENSE'), await readFile(join(source, 'public/licenses/ligase-MIT.txt'), 'utf8'));
console.log(`Imported ${Object.keys(models).length} original 3D recipes and two runtime modules from ${provenance.commit.slice(0, 7)}.`);
