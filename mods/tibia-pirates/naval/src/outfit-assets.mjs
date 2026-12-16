import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
import {OUTFIT_MODELS,RIGGED_OUTFITS} from './outfit-catalog.mjs';
export const localOutfitDirectory=new URL('../../../../assets/client/860/outfit-models/',import.meta.url);
export function localOutfitPath(path,directory=localOutfitDirectory){
 if(/^(?:\/modules\/naval|\/naval)?\/assets\/player\/adventurer-rigged\.glb$/.test(path))return fileURLToPath(new URL(RIGGED_OUTFITS[134].file,directory));
 const m=/^(?:\/modules\/naval|\/naval)?\/assets\/outfits\/([1-9]\d*)\.(json|glb)$/.exec(path);
 return m&&(m[2]==='glb'?RIGGED_OUTFITS[m[1]]:OUTFIT_MODELS[m[1]])?fileURLToPath(new URL(m[1]+'.'+m[2],directory)):null;
}
export async function serveOutfitAsset(req,res,path,directory){
 const file=localOutfitPath(path,directory);if(!file||!['GET','HEAD'].includes(req.method))return false;
 try{const data=await readFile(file);res.writeHead(200,{'Content-Type':file.endsWith('.glb')?'model/gltf-binary':'application/json','Cache-Control':'private, no-cache'});res.end(req.method==='HEAD'?undefined:data);}
 catch(error){if(error.code!=='ENOENT')throw error;res.writeHead(404,{'Content-Type':'application/json'});res.end(req.method==='HEAD'?undefined:JSON.stringify({error:'Install the local outfit models before using this appearance.'}));}
 return true;
}
