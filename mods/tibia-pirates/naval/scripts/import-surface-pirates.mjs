import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, basename } from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { PIRATE_HEROES as HEROES } from '../src/heroes.mjs';
import { localPirateDirectory } from '../src/hero-assets.mjs';
import { surfaceGLB } from './surface-pirates.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
export async function importSurfacePirates(source, animations, target = localPirateDirectory) {
  const manifest = JSON.parse(await readFile(resolve(source, 'group-manifest.json')));
  if (manifest.group !== 'TibiaPirates' || manifest.models.length !== 5) throw Error('Expected the five TibiaPirates models.');
  const provenance = { sourcePack: basename(source), group: manifest.group, importDate: new Date().toISOString().slice(0,10),
    artwork: 'Local-only Surface Creator models. Confirmed sprite texels are excluded from git under the repository asset rules.',
    conversion: 'Native 20 px/metre; exact saved reference pivots and bone orientations; saved hand/head attachments; six planar atlas faces split at normal boundaries; confirmed paint unlit, original materials lit. No runtime weapon correction on painted models.',
    calibration: { nativePixelsPerMetre: 20, worldPixelsPerMetre: 32, modelMetresToWorld: .625 }, files: {} };
  const outputs = [];
  for (const hero of HEROES) {
    if (!manifest.models.some(model => model.model === hero.id && model.id === 'tibia-pirates-' + hero.id)) throw Error('Missing hero mapping: ' + hero.id);
    const modelBytes = await readFile(resolve(source,'models',hero.id+'.json'));
    const motionBytes = await readFile(resolve(animations,hero.id+'-rigged.glb'));
    const { bytes, report } = surfaceGLB(JSON.parse(modelBytes), motionBytes);
    const name = hero.id + '-rigged.glb';
    outputs.push({ name, bytes });
    provenance.files[name] = { heroId: hero.id, sha256: sha(bytes), bytes: bytes.length, sourceModelSha256: sha(modelBytes), animationSourceSha256: sha(motionBytes), ...report };
  }
  await mkdir(target, { recursive: true });
  for (const { name, bytes } of outputs) await writeFile(new URL(name, target), bytes);
  await writeFile(new URL('provenance.json', target), JSON.stringify(provenance,null,2)+'\n');
  return provenance;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (!process.argv[2] || !process.argv[3]) throw Error('Usage: node import-surface-pirates.mjs <TibiaPirates-pack> <animation-GLB-pack>');
  const provenance = await importSurfacePirates(resolve(process.argv[2]), resolve(process.argv[3]));
  await writeFile(new URL('../assets/pirates/runtime-provenance.json', import.meta.url), JSON.stringify(provenance,null,2)+'\n');
  console.log(JSON.stringify(provenance,null,2));
}
