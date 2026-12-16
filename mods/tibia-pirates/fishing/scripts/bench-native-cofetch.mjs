import {cofetchNativeParts} from '../src/native-sector-read.mjs';
const latency=Number(process.argv[2]??20);if(!Number.isFinite(latency)||latency<0||latency>100)throw Error('Choose a fixture latency from 0 to 100 ms.');
const samples={serial:[],cofetch:[]};let active=0,peak=0;
for(const mode of Object.keys(samples))for(let run=0;run<5;run++){
 const jobs=Array.from({length:5},()=>async()=>{active++;peak=Math.max(peak,active);await new Promise(ok=>setTimeout(ok,latency));active--;return new Uint8Array(16384);});const at=performance.now();
 if(mode==='serial')for(const job of jobs)await job();else await cofetchNativeParts(jobs);samples[mode].push(performance.now()-at);
}
console.log(JSON.stringify({fixture:'Controlled equal-latency metadata reads; not a player-network benchmark.',latencyMs:latency,requests:5,bytes:81920,peakConcurrent:peak,samples},null,2));
