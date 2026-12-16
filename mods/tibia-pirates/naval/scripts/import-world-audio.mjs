import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import {decodeMonoRecording} from './recorded-audio.mjs';
import {FIELD_RECORDINGS} from '../src/audio-recordings.mjs';

const folder=process.argv[2];if(!folder)throw Error('Usage: NAVAL_BROWSER=/path/to/chromium node scripts/import-world-audio.mjs /path/to/soundeff');
const requested=new Set(process.argv.slice(3));for(const id of requested)if(!FIELD_RECORDINGS[id])throw Error('Unknown recording: '+id);
const root=new URL('../audio-sources/',import.meta.url);await mkdir(root,{recursive:true});
for(const [id,spec]of Object.entries(FIELD_RECORDINGS)){
 if(requested.size&&!requested.has(id))continue;
 const original=await readFile(join(folder,spec.file)),wav=await decodeMonoRecording(original,resolve('build/pirates-field-audio')),sha=data=>createHash('sha256').update(data).digest('hex');
 const provenance={source:spec.file,providedBy:'user',license:'User-supplied recording; no independent redistribution license asserted',sourceSha256:sha(original),pcmSha256:sha(wav),conversion:'Web Audio decode at 22050 Hz; arithmetic channel average; clamped PCM16 mono',...spec,rates:spec.loop?[1,1,1]:[1,.985,1.015],fadeIn:.005,fadeOut:.08,peak:.45};
 delete provenance.file;
 for(const profile of [provenance,...Object.values(provenance.profiles??{})])for(const start of profile.segments)if(start+profile.duration>(wav.length-44)/44100)throw Error('Recording crop exceeds source: '+id);
 await writeFile(new URL(id+'.wav',root),wav);await writeFile(new URL(id+'.json',root),JSON.stringify(provenance,null,2)+'\n');console.log({id,seconds:(wav.length-44)/44100,bytes:wav.length});
}
