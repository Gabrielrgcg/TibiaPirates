import {readFile,writeFile,access,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {tilesInBoxes} from '../../../../tools/otbm-slice/src/inspect.ts';
import {parseItemsOtb} from '../../../../tools/otbm-slice/src/itemsotb.ts';
import {parseItemsXml} from '../../../../tools/otbm-slice/src/itemsxml.ts';
import {parseDat,SpriteFile} from '../../naval/vendor/tibiaweb/tibia-sprites.mjs';
import {nativeMapCommands,composeNativeChunk} from '../src/native-map.mjs';
import {structureKind} from '../src/coast-world.mjs';
import {mainlandSelection} from './mainland-selection.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
export function decorationRecipe(name){
 for(const [pattern,kind]of [[/fir|pine/,'conifer'],[/tree|palm/,'tree'],[/bush/,'bush'],[/plant|flower|grass/,'plant'],[/rock|boulder/,'rock'],[/barrel/,'barrel'],[/bed/,'bed'],[/table/,'table'],[/chair|stool/,'chair'],[/shelf|bookcase/,'shelf'],[/sign/,'sign'],[/lamp|lantern/,'street-lamp'],[/column|pillar/,'column'],[/ladder/,'ladder'],[/stair/,'stairs'],[/crate|box|chest|cupboard/,'box']])if(pattern.test(name))return kind;
 return 'relief';
}
/** Reuse every existing editable master; create source-derived bases only for newly included IDs. */
export async function mainlandModelSource({directory,editorRoot}){
 const library=resolve('assets/map/tibia-world'),base=JSON.parse(await readFile(join(library,'sprites.json'))),selection=mainlandSelection(directory),{inventory}=selection,source=await readFile('assets/map/master.otbm');if(sha(source)!==inventory.sourceSha256||sha(source)!==base.sourceSha256)throw Error('Map/model source revisions differ.');
 const xml=parseItemsXml(await readFile('third_party/tfs/data/items/items.xml','latin1')),mapping=new Map([...parseItemsOtb(await readFile('third_party/tfs/data/items/items.otb')).items].map(([id,r])=>[id,r.clientId])),dat=await readFile('assets/client/860/Tibia.dat'),types=parseDat(dat.buffer.slice(dat.byteOffset,dat.byteOffset+dat.byteLength),{mapAttributes:true}).items,old=new Map(base.items.map(i=>[i.id,i])),census=new Map(),placements=[];
 for(const t of tilesInBoxes(source,[inventory.sourceBounds])){if(!selection.member(t))continue;let elevation=0;for(const i of t.items){const type=types.get(mapping.get(i.id)),name=xml.get(i.id)?.name??'';if(!type)throw Error('Missing item type '+i.id);
   if(!structureKind({name,flags:type.flags})&&type.sprites.some(Boolean)){let entry=census.get(i.id);if(!entry){entry={id:i.id,name,count:0,floors:Array(16).fill(0),sample:{x:t.x,y:t.y,z:t.z},item:i};census.set(i.id,entry);}entry.count++;entry.floors[t.z]++;placements.push({id:i.id,x:t.x-inventory.sourceBounds.x1+64,y:t.y-inventory.sourceBounds.y1+64,z:t.z,elevation:Math.min(255,elevation)});}elevation+=type.elevation??0;
 }}
 const {createSpriteModel,packPixels}=await import(pathToFileURL(resolve(editorRoot,'core/sprite-model.mjs')).href),sprBytes=await readFile('assets/client/860/Tibia.spr'),spr=await new SpriteFile({range:async(a,b)=>sprBytes.subarray(a,b)}).open(),items=[],created=[];
 await mkdir(join(library,'models'),{recursive:true});
 for(const entry of [...census.values()].sort((a,b)=>a.id-b.id)){
  const prior=old.get(entry.id),type=types.get(mapping.get(entry.id));let item;if(prior)item={...prior,count:entry.count,floors:entry.floors};else{
   const commands=nativeMapCommands([{...entry.sample,items:[entry.item]}],types,mapping,entry.sample,{floorScale:0,maxFloor:15});await spr.load(commands.map(c=>c.sprite));const x=Math.min(...commands.map(c=>c.x)),y=Math.min(...commands.map(c=>c.y)),width=Math.max(...commands.map(c=>c.x))+32-x,height=Math.max(...commands.map(c=>c.y))+32-y,pixels=composeNativeChunk(commands,spr,x,y,width,height);
   if(!pixels.some((v,i)=>i%4===3&&v))throw Error('Empty decoration '+entry.id);
   item={id:entry.id,clientId:mapping.get(entry.id),name:entry.name,count:entry.count,floors:entry.floors,sample:entry.sample,pickupable:Boolean(type.flags&(1<<16)),spriteTiles:type.width*type.height,image:{width,height,runs:packPixels(pixels)},referenceSha256:sha(pixels),nativeOrigin:{x,y},patterns:[type.patternX,type.patternY,type.patternZ],phases:type.phases??1,frame:0};
  }
  const file=join(library,'models','item-'+entry.id+'.model.json');let exists=true;try{await access(file);}catch(error){if(error.code!=='ENOENT')throw error;exists=false;}if(!exists){const model=createSpriteModel({...item,sourceSha256:base.sourceSha256},{kind:decorationRecipe(item.name)});await writeFile(file,JSON.stringify(model),{flag:'wx'});created.push(entry.id);}items.push(item);
 }
 const sourcePath=join(directory,'scenery-source.json'),placementPath=join(directory,'map-placements.json'),manifest=JSON.parse(await readFile(join(directory,'manifest.json')));await writeFile(sourcePath,JSON.stringify({...base,scope:'Rookgaard + mainland, source floors 0–15, selected cave components. Existing masters preserved.',items}));await writeFile(placementPath,JSON.stringify({version:1,sourceSha256:base.sourceSha256,origin:{x:manifest.origin.x-64,y:manifest.origin.y+64},placements}));await writeFile(join(directory,'model-source-report.json'),JSON.stringify({models:items.length,instances:placements.length,created,sourceSha256:base.sourceSha256},null,2));console.log('Indexed '+placements.length+' decorations / '+items.length+' models; '+created.length+' new editable bases.');return {sourcePath,placementPath,library};
}
