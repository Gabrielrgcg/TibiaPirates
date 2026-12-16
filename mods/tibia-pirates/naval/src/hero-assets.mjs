import { fileURLToPath } from 'node:url';
import {readFile} from 'node:fs/promises';
import { PIRATE_HEROES as HEROES } from './heroes.mjs';

export const localPirateDirectory = new URL('../../../../assets/client/860/naval-pirates/', import.meta.url);
const names = new Set(HEROES.map(hero => hero.id + '-rigged.glb'));

/** Serve only the five generated models, never arbitrary files from the local art directory. */
export function localPiratePath(path, directory = localPirateDirectory) {
  const name = path.replace(/^(?:\/modules\/naval)?\/assets\/pirates\//, '');
  return name !== path && names.has(name) ? fileURLToPath(new URL(name, directory)) : null;
}

/** Optional authored overrides live outside git; a fresh install uses the bundled original models. */
export async function readPirateAsset(path,directory){
  const local=localPiratePath(path,directory);if(!local)return null;
  try{return await readFile(local);}catch(error){
    if(error.code!=='ENOENT'||directory)throw error;
    return readFile(new URL('../assets/pirates/'+path.split('/').at(-1),import.meta.url));
  }
}
