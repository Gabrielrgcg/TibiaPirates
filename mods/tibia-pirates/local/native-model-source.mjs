import {readFile,open} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {parseItemsOtb} from '../../../tools/otbm-slice/src/itemsotb.ts';
import {parseItemsXml} from '../../../tools/otbm-slice/src/itemsxml.ts';
import {parseDat,SpriteFile} from '../naval/vendor/tibiaweb/tibia-sprites.mjs';
import {nativeMapCommands,composeNativeChunk} from '../fishing/src/native-map.mjs';

function packedPixels(pixels){const runs=[];for(let i=0;i<pixels.length;i+=4){const color=(pixels[i]|pixels[i+1]<<8|pixels[i+2]<<16|pixels[i+3]<<24)>>>0;if(runs.length&&runs.at(-1)===color)runs[runs.length-2]++;else runs.push(1,color);}return runs;}
const commandsFor=(itemId,clientId,type,sample)=>nativeMapCommands([{...sample,items:[{id:itemId}]}],new Map([[clientId,type]]),new Map([[itemId,clientId]]),sample,{floorScale:0,maxFloor:15});

/** A source-only native canvas: no scale, recolour, camera conversion or game writes. */
export function nativeSpriteSource({itemId,clientId,name,type,sprites,sample={x:0,y:0,z:7}}){
 const commands=commandsFor(itemId,clientId,type,sample);if(!commands.length)throw Error('This item has no native sprite.');
 const x=Math.min(...commands.map(c=>c.x)),y=Math.min(...commands.map(c=>c.y)),width=Math.max(...commands.map(c=>c.x))+32-x,height=Math.max(...commands.map(c=>c.y))+32-y;
 if(width>1024||height>1024)throw Error('Native sprite exceeds the editor canvas budget.');const pixels=composeNativeChunk(commands,sprites,x,y,width,height);if(!pixels.some((v,i)=>i%4===3&&v))throw Error('This item has no visible native sprite.');
 return {id:itemId,clientId,name,image:{width,height,runs:packedPixels(pixels)},referenceSha256:createHash('sha256').update(pixels).digest('hex'),nativeOrigin:{x,y},patterns:[type.patternX,type.patternY,type.patternZ],phases:type.phases??1,frame:0,group:/mountain/i.test(name)?'Cliffs & mountain sections':'World structures'};
}

export async function loadNativeModelSource(itemId,{gameRoot=resolve(import.meta.dirname,'../../..')}={}){
 if(!Number.isInteger(itemId)||itemId<1||itemId>65535)throw Error('Invalid native item ID.');
 const file=name=>resolve(gameRoot,name),mapping=parseItemsOtb(await readFile(file('third_party/tfs/data/items/items.otb'))).items,clientId=mapping.get(itemId)?.clientId,names=parseItemsXml(await readFile(file('third_party/tfs/data/items/items.xml'),'latin1')),dat=await readFile(file('assets/client/860/Tibia.dat')),type=parseDat(dat.buffer.slice(dat.byteOffset,dat.byteOffset+dat.byteLength),{mapAttributes:true}).items.get(clientId);if(!type)throw Error('Native item sprite is unavailable: '+itemId);
 const sample={x:0,y:0,z:7},commands=commandsFor(itemId,clientId,type,sample),handle=await open(file('assets/client/860/Tibia.spr'),'r');
 try{const sprites=await new SpriteFile({range:async(start,end)=>{const buffer=Buffer.alloc(end-start);const {bytesRead}=await handle.read(buffer,0,buffer.length,start);if(bytesRead!==buffer.length)throw Error('Native sprite file is truncated.');return buffer;}}).open();await sprites.load(commands.map(c=>c.sprite));return nativeSpriteSource({itemId,clientId,name:names.get(itemId)?.name??'Item '+itemId,type,sprites,sample});}finally{await handle.close();}
}
