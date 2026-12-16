import {mkdir} from 'node:fs/promises';
import {reviewBrowser} from './review-browser.mjs';

export function monoWav(pcm){
 const wav=Buffer.alloc(44+pcm.length);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(22050,24);wav.writeUInt32LE(44100,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(pcm.length,40);pcm.copy(wav,44);return wav;
}

// Authoring only: an isolated installed browser decodes locally; gameplay reads the generated WAVs.
export async function decodeMonoRecording(original,folder){
 await mkdir(folder,{recursive:true});const browser=await reviewBrowser(folder);
 try{
  const encoded=JSON.stringify(original.toString('base64'));
  const pcm=Buffer.from(await browser.evaluate(`(async()=>{
   const bytes=Uint8Array.from(atob(${encoded}),c=>c.charCodeAt(0)),context=new OfflineAudioContext(1,1,22050),audio=await context.decodeAudioData(bytes.buffer),pcm=new Int16Array(audio.length);
   for(let i=0;i<audio.length;i++){let sum=0;for(let c=0;c<audio.numberOfChannels;c++)sum+=audio.getChannelData(c)[i];pcm[i]=Math.round(Math.max(-1,Math.min(1,sum/audio.numberOfChannels))*32767);}
   let binary='';const raw=new Uint8Array(pcm.buffer);for(let i=0;i<raw.length;i+=8192)binary+=String.fromCharCode(...raw.subarray(i,i+8192));return btoa(binary);
  })()`),'base64');
  return monoWav(pcm);
 }finally{await browser.close();}
}
