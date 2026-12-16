import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {basename,resolve} from 'node:path';
import {decodeMonoRecording} from './recorded-audio.mjs';

const [cannon,mortar]=process.argv.slice(2);
if(!cannon||!mortar)throw Error('Usage: NAVAL_BROWSER=/path/to/chromium node scripts/import-artillery.mjs /path/to/cannon.mp3 /path/to/mortar-cut-0.6s.wav');
const root=new URL('../audio-sources/',import.meta.url);await mkdir(root,{recursive:true});
for(const [id,input]of [['cannon',cannon],['mortar',mortar]]){
 const original=await readFile(input),wav=await decodeMonoRecording(original,resolve('build/pirates-artillery')),sha=data=>createHash('sha256').update(data).digest('hex');
 const provenance={source:basename(input),providedBy:'user',license:'User-supplied recording; no independent redistribution license asserted',sourceSha256:sha(original),pcmSha256:sha(wav),conversion:'Web Audio decode at 22050 Hz; arithmetic channel average; clamped PCM16 mono',segments:[0,0,0],rates:[1,.985,1.015],duration:(wav.length-44)/44100,fadeIn:.003,fadeOut:.03,peak:.45,
  ...(id==='mortar'?{origin:{title:'Mortar cannon blast',creator:'Epic Stock Media',page:'https://uppbeat.io/search/sfx/mortar',method:'PC output loopback capture; outer silence trimmed'},edits:{cutStartSeconds:.6}}:{})};
 await writeFile(new URL(id+'.wav',root),wav);await writeFile(new URL(id+'.json',root),JSON.stringify(provenance,null,2)+'\n');console.log({id,duration:provenance.duration,bytes:wav.length});
}
