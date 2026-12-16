import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {OUTFIT_MODELS} from '../src/outfit-catalog.mjs';
import {localOutfitDirectory} from '../src/outfit-assets.mjs';
import {HeroModelLibrary} from '../src/hero-models.mjs';
import {buildOutfitAsset} from '../src/outfit-models.mjs';

const library=new HeroModelLibrary({fetchImpl:async url=>{const b=await readFile(url);return {ok:true,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.length)};}}),outfits=[];
try{
 const motion=await library.prepare('corsair');
 for(const o of Object.values(OUTFIT_MODELS)){
  const bytes=await readFile(new URL(o.looktype+'.json',localOutfitDirectory)),start=performance.now(),asset=buildOutfitAsset(JSON.parse(bytes),motion),g=asset.mesh.geometry;
  outfits.push({looktype:o.looktype,sourceBytes:bytes.length,vertices:g.attributes.position.count,geometryBytes:Object.values(g.attributes).reduce((n,a)=>n+a.array.byteLength,0)+(g.index?.array.byteLength??0),buildMs:performance.now()-start});
  library.release(asset);
 }
}finally{library.dispose();}
const report={outfits,totalGeometryBytes:outfits.reduce((n,o)=>n+o.geometryBytes,0),maximumGeometryBytes:Math.max(...outfits.map(o=>o.geometryBytes)),sourceBytes:outfits.reduce((n,o)=>n+o.sourceBytes,0),loading:'On demand; geometry shared per looktype; wardrobe previews disposed on close',nativeSpriteCacheFrames:128};
const output=resolve(process.argv[2]??'build/outfit-models-review/memory.json');await mkdir(dirname(output),{recursive:true});await writeFile(output,JSON.stringify(report,null,2));console.log(JSON.stringify({...report,outfits:outfits.length}));
