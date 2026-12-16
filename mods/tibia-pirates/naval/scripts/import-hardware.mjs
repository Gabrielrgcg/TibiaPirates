import { readFile, writeFile } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { stripTypeScriptTypes } from 'node:module';
import { execFileSync } from 'node:child_process';
const target = resolve(dirname(fileURLToPath(import.meta.url)), '..'), source = resolve(process.argv[2]);
const hash = text => createHash('sha256').update(text).digest('hex');
const provenancePath = join(target, 'vendor/tibiacraft/provenance.json'), provenance = JSON.parse(await readFile(provenancePath, 'utf8'));
const imported = {};
const modelsPath = join(target, 'assets/models.json'), models = JSON.parse(await readFile(modelsPath, 'utf8'));
for (const name of ['anchor-rope', 'anchor-chain', 'anchor-body', 'rudder']) {
  const path = `public/game-assets/tibiacraft/ship-hardware-24/${name}-model.json`, text = await readFile(join(source, path), 'utf8'), model = JSON.parse(text);
  let low = 0, high = 0;
  for (const p of model.scene.parts) {
    const radius = Math.hypot(p.sx, p.sy, p.sz) / 2, xy = Math.hypot(p.x, p.y) + radius;
    low = Math.min(low, -xy - .5 * (p.z + radius)); high = Math.max(high, xy - .5 * (p.z - radius));
  }
  const size = Math.ceil(high - low + 8);
  models[name] = { width: size, height: size, scene: model.scene, options: { ...model.options, x: 4 - low, y: 4 - low } }; imported[path] = hash(text);
}
const path = 'src/game/ship-anchors.ts', text = await readFile(join(source, path), 'utf8'); imported[path] = hash(text);
const code = stripTypeScriptTypes(text).replace("from './ships.ts'", "from './anchor-ship-adapter.mjs'");
await writeFile(join(target, 'vendor/tibiacraft/ship-anchors.mjs'), `// Imported TibiaCraft working-tree source SHA-256 ${hash(text)}; only the ship adapter import is changed.\n` + code);
provenance.hardware = { baseCommit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: source, encoding: 'utf8' }).trim(), workingTree: true, files: imported };
await writeFile(modelsPath, JSON.stringify(models)); await writeFile(provenancePath, JSON.stringify(provenance, null, 2) + '\n');
console.log('Imported four hardware models and the original anchor solver, including uncommitted TibiaCraft work, with source hashes.');
