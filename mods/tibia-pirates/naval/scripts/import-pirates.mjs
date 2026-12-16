import { readFile, writeFile, mkdir, copyFile, readdir } from 'node:fs/promises';
import { resolve, basename } from 'node:path';
import { createHash } from 'node:crypto';
import { PIRATE_HEROES as HEROES } from '../src/heroes.mjs';

const source = resolve(process.argv[2] ?? '');
if (!process.argv[2]) throw Error('Usage: node mods/tibia-pirates/naval/scripts/import-pirates.mjs <rigged-pirate-pack>');
const target = new URL('../assets/pirates/', import.meta.url);
const validation = JSON.parse(await readFile(resolve(source, 'validation.json')));
if (validation.riggedModels !== 5 || validation.jointsPerModel !== 24 || validation.glbPixelsPerMetre !== 20) throw Error('Unexpected pirate pack calibration.');
await mkdir(target, { recursive: true });
const provenance = { sourcePack: basename(source), importDate: '2026-11-03',
  artwork: 'User-supplied original LigAse primitive pirate models. No extracted Tibia sprites or original source humanoid mesh/textures included.',
  rig: 'User-supplied humanoid bone hierarchy and motion curves; source-provenance.json retains source hashes. No new third-party license grant is asserted.',
  runtimeWeaponPose: { corsair: 'Supplied lowered swords retained.', quartermaster: 'Both swords rotate 180 degrees around the bind-space grip center on X to point upward, matching the original skeletal pirate reference. Bone transforms, hand poses and skin weights remain unchanged.' },
  calibration: { nativePixelsPerMetre: 20, worldPixelsPerMetre: 32, modelMetresToWorld: 20 / 32 }, files: {} };
for (const hero of HEROES) {
  const name = hero.id + '-rigged.glb', bytes = await readFile(resolve(source, name));
  const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
  if (gltf.skins.length !== 1 || gltf.skins[0].joints.length !== 24 || gltf.animations.map(a => a.name).join(',') !== 'Walk,Run,Jump') throw Error('Unexpected rig: ' + name);
  await writeFile(new URL(name, target), bytes);
  provenance.files[name] = { sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length, heroId: hero.id };
}
for (const name of ['README.txt', 'source-provenance.json', 'validation.json']) await copyFile(resolve(source, name), new URL(name, target));
await copyFile(resolve(source, 'source', 'pirate-scenes.lua'), new URL('pirate-scenes.lua', target));
const packFiles = new Set(await readdir(source)), sourceFiles = new Set(await readdir(resolve(source, 'source')));
for (const name of ['revision-notes.txt', 'anatomy-validation.json']) if (packFiles.has(name)) await copyFile(resolve(source, name), new URL(name, target));
if (sourceFiles.has('pirate-symmetric-scenes.lua')) await copyFile(resolve(source, 'source', 'pirate-symmetric-scenes.lua'), new URL('pirate-symmetric-scenes.lua', target));
await writeFile(new URL('provenance.json', target), JSON.stringify(provenance, null, 2) + '\n');
console.log('Imported five original skinned pirate GLBs with provenance and native modeling recipe.');
