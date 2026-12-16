import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {icebergShapes} from '../src/iceberg-shapes.mjs';
import {ICE_BUOYANCY} from '../src/ice-buoyancy.mjs';
import {sampleIceVolume} from './ice-volume.mjs';

const output=new URL('../assets/icebergs/buoyancy.json',import.meta.url),models={};
for(const [id,shape]of Object.entries(icebergShapes)){
  const measurement=sampleIceVolume(shape,{submergedFraction:ICE_BUOYANCY.iceDensity/ICE_BUOYANCY.waterDensity});
  models[id]={...measurement,waterlineZ:Number(measurement.waterlineZ.toFixed(6))};
  console.log(`${id}: ${(measurement.aboveFraction*100).toFixed(2)}% exposed, ${measurement.volumeM3.toFixed(3)} m3`);
}
const sourceSha256=createHash('sha256').update(JSON.stringify(icebergShapes)).digest('hex');
const bytes=JSON.stringify({version:1,density:ICE_BUOYANCY,resolution:64,sourceSha256,models},null,2)+'\n';
if(process.argv.includes('--check')){if(await readFile(output,'utf8')!==bytes)throw Error('Ice buoyancy metadata is stale. Run calibrate-ice.mjs.');}
else{await mkdir(new URL('../assets/icebergs/',import.meta.url),{recursive:true});await writeFile(output,bytes);}
