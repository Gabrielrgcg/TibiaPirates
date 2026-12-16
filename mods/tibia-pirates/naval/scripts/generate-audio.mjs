import {mkdir,writeFile,readFile,unlink,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {CUES,EVENT_CUES,CREATURE_AUDIO,CONTROL_CUES,EFFECT_CUES} from '../src/audio-catalog.mjs';
import {audioAssetFile} from '../src/audio-policy.mjs';

const root=new URL('../assets/audio/',import.meta.url),sampleRate=22050;
function hash(text){let n=2166136261;for(const c of text)n=Math.imul(n^c.charCodeAt(0),16777619);return n>>>0;}
function random(seed){let n=seed;return ()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;};}
function noiseLoop(cue,rand,length,channel){
 const overlap=Math.round(sampleRate*.06),warm=Math.round(sampleRate*.25),samples=new Float64Array(length+overlap);
 const cutoff=cue.highpassHz??(cue.bus==='ambience'?180:120),hp=Math.exp(-2*Math.PI*cutoff/sampleRate);
 const top=cue.id==='ambient.wind'?1800:cue.id==='ambient.rain'?6500:cue.id==='ambient.sail'?4200:3000,lp=1-Math.exp(-2*Math.PI*top/sampleRate);
 let previous=0,high=0,previousHigh=0,high2=0,low=0,low2=0;
 for(let i=-warm;i<samples.length;i++){
  const white=rand()*2-1;high=hp*(high+white-previous);previous=white;
  high2=hp*(high2+high-previousHigh);previousHigh=high;
  low+=lp*(high2-low);low2+=lp*(low-low2);
  if(i<0)continue;
  const u=i/length,swash=.75+.15*Math.sin(2*Math.PI*u+channel)+.1*Math.sin(4*Math.PI*u);
  const action=cue.recipe==='metal'?.35+.65*(.5+.5*Math.cos(2*Math.PI*Math.round(cue.duration*8)*u))**6:1;
  samples[i]=low2*swash*action;
 }
 const result=samples.slice(0,length);
 // Overlap the continuous filtered tail with the head; no oscillator carriers or fade-to-silence gaps.
 for(let i=0;i<overlap;i++){const mix=(1-Math.cos(Math.PI*i/(overlap-1)))/2;result[i]=samples[length+i]*(1-mix)+samples[i]*mix;}
 // Condition the last 1.5 ms to the first sample so quantized wraps cannot click.
 const seam=32,delta=result[0]-result[length-1];
 for(let i=0;i<seam;i++)result[length-seam+i]+=delta*(1-Math.cos(Math.PI*i/(seam-1)))/2;
 return result;
}
export function synthesize(cue,variant=0){
 if(cue.asset)return synthesize(CUES[cue.asset],variant);
 const rand=random(hash(cue.id+':'+variant)),channels=cue.bus==='ambience'&&!cue.radius?2:1,length=Math.floor(cue.duration*sampleRate),data=Array.from({length:channels},()=>new Float32Array(length));
 const tones={'call.humpback':180,'call.sperm':120,'call.blue':65,'call.moby':85,'call.dolphin':1100,'call.orca':520,'call.narwhal':850};
 const fundamental=(tones[cue.id]??(70+hash(cue.id)%450))*(.97+rand()*.06);
 for(let channel=0;channel<channels;channel++){
  let low=0,body=0,phase=0;
  // Preserve the established transient noise-seed offset independently of the loop recipe.
  for(let i=0;i<40;i++)rand();
  if(cue.loop){data[channel].set(noiseLoop(cue,rand,length,channel));continue;}
  for(let i=0;i<length;i++){
   const t=i/sampleRate,u=i/length,noise=rand()*2-1;low+=.065*(noise-low);body+=.018*(noise-body);
   const attack=Math.min(1,t/(cue.recipe==='cannon'?.009:.016)),release=Math.min(1,(cue.duration-t)/.035),env=attack*release;
   let value;
   if(cue.recipe==='ui'||cue.recipe==='stinger'){
    const f=cue.recipe==='ui'?fundamental+500:fundamental;
    value=(Math.sin(2*Math.PI*f*t)*.35+Math.sin(2*Math.PI*f*1.5*t)*.15+low*.3)*Math.exp(-t/(cue.duration*.28))*env;
   }else if(cue.recipe==='call'||cue.recipe==='mythic'){
    const whale=cue.id==='call.sperm',f=fundamental*(1+.18*Math.sin(u*Math.PI*2)+.05*Math.sin(u*19));phase+=2*Math.PI*f/sampleRate;
    const voice=Math.sin(phase)*.5+Math.sin(phase*2)*.2+Math.sin(phase*3)*.08;
    const pulse=whale?Math.exp(-((t*7)%1)*20):.6+.4*Math.sin(Math.PI*u);
    value=(voice*pulse+low*(cue.recipe==='mythic'?.8:.1))*Math.sin(Math.PI*u)**1.2*env;
   }else if(cue.recipe==='cannon'||cue.recipe==='impact'){
    const blast=low*Math.exp(-t*5)*3+noise*Math.exp(-t*40)*.35;
    const bass=Math.sin(2*Math.PI*(48*t+14*(1-Math.exp(-t*8))))*Math.exp(-t*4)*.6;
    const tail=body*Math.exp(-t*1.8)*1.7;
    value=(blast+bass+tail)*env;
   }else if(cue.recipe==='wood'||cue.recipe==='metal'){
    value=(noise*Math.exp(-t*65)*.4+Math.sin(2*Math.PI*fundamental*t)*Math.exp(-t*18)*.3+Math.sin(2*Math.PI*fundamental*2.73*t)*Math.exp(-t*30)*.12)*env;
   }else{
    const foam=(low*2+noise*.12)*Math.exp(-t*5),bubble=Math.sin(2*Math.PI*(260*t+80*t*t))*Math.exp(-t*12)*.1;
    value=(foam+bubble)*env;
   }
   data[channel][i]=i===length-1?0:value;
  }
 }
 let peak=0;for(const channel of data)for(const sample of channel)peak=Math.max(peak,Math.abs(sample));
 // Identical measured peak across variants; runtime cue/bus gains carry the mix design.
 const scale=.45/Math.max(.001,peak);
 const wav=Buffer.alloc(44+length*channels*2);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(channels,22);wav.writeUInt32LE(sampleRate,24);wav.writeUInt32LE(sampleRate*channels*2,28);wav.writeUInt16LE(channels*2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
 for(let i=0;i<length;i++)for(let channel=0;channel<channels;channel++)wav.writeInt16LE(Math.round(data[channel][i]*scale*32767),44+(i*channels+channel)*2);
 return wav;
}
export async function generate({check=false}={}){
 if(!check)await mkdir(root,{recursive:true});
 const assets=[],bank=new Map();let bytes=0;
 for(const cue of Object.values(CUES))for(let variant=0;variant<cue.variants;variant++){
  const file=audioAssetFile(cue,variant),wav=synthesize(cue,variant),sha256=createHash('sha256').update(wav).digest('hex');
  if(bank.has(file)){if(!bank.get(file).equals(wav))throw Error('Shared audio asset recipes disagree: '+file);continue;}bank.set(file,wav);
  bytes+=wav.length;assets.push({file,bytes:wav.length,sha256});
 }
 if(bytes>16*1024*1024)throw Error('Placeholder bank exceeds 16 MiB');
 const manifest={version:6,author:'Tibia Pirates',license:'Original procedural audio. No imported recordings.',sources:{},recipe:'naval/scripts/generate-audio.mjs',sampleRate,format:'PCM16 WAV',bytes,cues:CUES,events:EVENT_CUES,effects:EFFECT_CUES,controls:CONTROL_CUES,creatures:CREATURE_AUDIO,assets};
 if(!check){
  let previous;try{previous=JSON.parse(await readFile(new URL('manifest.json',root),'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
  for(const [file,wav]of bank)await writeFile(new URL(file,root),wav);
  for(const {file}of previous?.assets??[])if(!bank.has(file)&&/^[a-z.-]+-\d+\.wav$/.test(file)){const target=new URL(file,root);if(!target.href.startsWith(root.href))throw Error('Audio cleanup outside bank');await unlink(target);}
 }else{
  for(const [file,wav]of bank)if(!(await readFile(new URL(file,root))).equals(wav))throw Error('Stale audio asset: '+file);
  for(const file of await readdir(root))if(file.endsWith('.wav')&&!bank.has(file))throw Error('Uncatalogued audio asset: '+file);
 }
 const json=JSON.stringify(manifest,null,2)+'\n';
 if(check){if(await readFile(new URL('manifest.json',root),'utf8')!==json)throw Error('Stale audio manifest');}
 else await writeFile(new URL('manifest.json',root),json);
 return {cues:Object.keys(CUES).length,files:assets.length,bytes};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)console.log(await generate({check:process.argv.includes('--check')}));
