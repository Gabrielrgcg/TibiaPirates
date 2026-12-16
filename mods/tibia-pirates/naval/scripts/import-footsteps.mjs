import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {basename,resolve} from 'node:path';
import {decodeMonoRecording} from './recorded-audio.mjs';

// Authoring only: decode the user-supplied recording with an installed browser, never a paid service.
const input=process.argv[2];if(!input)throw Error('Usage: NAVAL_BROWSER=/path/to/chromium node scripts/import-footsteps.mjs /path/to/recording.mp3');
const original=await readFile(input),folder=resolve('build/pirates-footsteps'),root=new URL('../audio-sources/',import.meta.url);
await mkdir(root,{recursive:true});
const wav=await decodeMonoRecording(original,folder);
const sha=data=>createHash('sha256').update(data).digest('hex');
const provenance={source:basename(input),providedBy:'user',license:'User-supplied recording; no independent redistribution license asserted',sourceSha256:sha(original),pcmSha256:sha(wav),conversion:'Web Audio decode at 22050 Hz; arithmetic channel average; clamped PCM16 mono',segments:[.175,1.15,3.065],duration:.32,walkSpeed:1,runSpeed:1.25,fadeIn:.003,fadeOut:.025,peak:.45};
await writeFile(new URL('wood-footsteps.wav',root),wav);await writeFile(new URL('wood-footsteps.json',root),JSON.stringify(provenance,null,2)+'\n');
console.log({source:provenance.source,seconds:(wav.length-44)/44100,bytes:wav.length});
