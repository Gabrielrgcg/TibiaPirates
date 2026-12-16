import {validateFidelityExtras,appendFidelityExtras} from './native-fidelity-extra.mjs';
import {validateAtlasCommands} from './native-atlas.mjs';
import {validateNativeDoorCommands} from './native-stream.mjs';
import {NATIVE_ORDER_BYTES,validateNativeOrder} from '../../naval/src/native-draw-order.mjs';
import {validateFidelityRows} from './native-fidelity.mjs';

/** Two metadata reads per sector share the existing two-sector credit; a failure drains active work. */
export async function cofetchNativeParts(jobs){
 const result=Array(jobs.length);let next=0,failure;
 await Promise.all(Array.from({length:Math.min(2,jobs.length)},async()=>{while(!failure&&next<jobs.length){const i=next++;try{result[i]=await jobs[i]();}catch(error){failure??=error;}}}));
 if(failure)throw failure;return result;
}
export async function readNativeSector(m,id,read,urlFor,signal){
 const [start,length]=m.sectors[id],count=length/6;
 const range=(file,from,size,total)=>read(urlFor(file),{credentials:'same-origin',signal,headers:{Range:`bytes=${from}-${from+size-1}`}},async response=>{if(response.status!==206||total!==undefined&&response.headers.get('content-range')!==`bytes ${from}-${from+size-1}/${total}`)throw Error('Invalid native sector range.');const bytes=new Uint8Array(await response.arrayBuffer());if(bytes.length!==size)throw Error('Invalid native sector byte length.');return bytes;});
 const values=await cofetchNativeParts([
  async()=>{const bytes=await range('sectors.bin',start,length,m.commandBytes);validateAtlasCommands(bytes,{...m.atlas,commandBytes:length});return bytes;},
  async()=>{if(!m.floorCommands)return;const floors=await range('floors.bin',start/6,count);if(floors.some(f=>f>m.floors[1]))throw Error('Invalid floor commands.');return floors;},
  async()=>{if(!m.doorSectors)return {rows:[],cost:0};const [from,size]=m.doorSectors[id],bytes=await range('door-sectors.bin',from,size);return {rows:validateNativeDoorCommands(JSON.parse(new TextDecoder().decode(bytes)),count,m.atlas.sprites),cost:size*2};},
  async()=>{if(!m.drawOrder)return;const bytes=await range('draw-order.bin',start/6*NATIVE_ORDER_BYTES,count*NATIVE_ORDER_BYTES,m.drawOrder.bytes);validateNativeOrder(bytes,count);return bytes;},
  async()=>{if(!m.fidelity)return {rows:[],cost:0};const [from,size]=m.fidelity.sectors[id],bytes=await range(m.fidelity.filename,from,size,m.fidelity.bytes),payload=JSON.parse(new TextDecoder().decode(bytes)),validPayload=m.fidelity.codec!==2||payload&&typeof payload==='object'&&!Array.isArray(payload)&&Array.isArray(payload.rows)&&Array.isArray(payload.extras);if(!validPayload)throw Error('Invalid native fidelity payload.');const rows=validateFidelityRows(m.fidelity.codec===2?payload.rows:payload,count,m.fidelity.sprites),extras=m.fidelity.codec===2?validateFidelityExtras(payload.extras,m):[];return {rows,extras,cost:size*2+rows.reduce((n,r)=>n+64+r[2].length*8,0)};}
 ]);
 const [bytes,floors,doors,orders,fidelity]=values;const packet={bytes,floors,doors:doors.rows,orders,fidelity:fidelity.rows,cost:length+(floors?.byteLength??0)+doors.cost+(orders?.byteLength??0)+fidelity.cost};return fidelity.extras?.length?appendFidelityExtras(packet,fidelity.extras):packet;
}
