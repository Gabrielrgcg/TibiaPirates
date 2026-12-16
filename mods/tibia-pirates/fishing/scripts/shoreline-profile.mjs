import {existsSync,readFileSync,statSync} from 'node:fs';
import {resolve} from 'node:path';
import {validateShoreProfile} from '../../naval/src/shore-profile.mjs';

export function readShoreProfile(directory){
 const file=resolve(directory,'shoreline-profile.json');if(!existsSync(file))return undefined;
 if(statSync(file).size>16384)throw Error('Shoreline profile exceeds 16 KiB.');
 return validateShoreProfile(JSON.parse(readFileSync(file,'utf8')));
}
