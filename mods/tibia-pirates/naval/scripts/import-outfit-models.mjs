import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {OUTFIT_MODELS,colorRegion} from '../src/outfit-catalog.mjs';
import {localOutfitDirectory} from '../src/outfit-assets.mjs';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
async function existing(path){try{return await readFile(path);}catch(error){if(error.code==='ENOENT')return null;throw error;}}
export async function importOutfitModels(templates,{directory=fileURLToPath(localOutfitDirectory)}={}){
 const pending=[],records=[];
 // Validate the complete source set before creating or replacing any active asset.
 for(const outfit of Object.values(OUTFIT_MODELS)){
  const source=await readFile(join(templates,outfit.template)),doc=JSON.parse(source),model=doc.model,scene=model?.scene;
  if(doc.format!=='model-editor'||doc.version!==1||!scene?.rig?.nodes?.length||!Array.isArray(scene.parts)||scene.parts.length>1024||model.wardrobe?.outfitId!==outfit.family+'-'+outfit.sex)throw Error('Invalid outfit template: '+outfit.template);
  if(scene.textures?.length||scene.parts.some(p=>p.surfacePaint||p.importMaterial||p.material||p.texturePlacements||p.loft||p.vertexEdits))throw Error('Template requires unsupported painted/edited materials: '+outfit.template);
  const ids=new Set(scene.parts.map(p=>p.id)),bound=new Set(scene.rig.nodes.flatMap(n=>n.parts??[]));
  if(scene.parts.some(p=>!bound.has(p.id)||!['Mesh','Cube','Sphere','Cylinder'].includes(p.kind)))throw Error('Template has unbound or unsupported parts: '+outfit.template);
  for(const g of Object.values(model.wardrobe.addons??{}))if([...g.parts,...g.replaces].some(id=>!ids.has(id)))throw Error('Addon references missing geometry: '+outfit.template);
  const sourceSha256=sha(source),regions=Object.fromEntries(scene.parts.map(p=>[p.id,colorRegion(p)])),bytes=Buffer.from(JSON.stringify({model,regions,clips:doc.clips,sourceSha256})+'\n'),file=outfit.looktype+'.json';
  records.push({...outfit,file,sourceSha256,sha256:sha(bytes),bytes:bytes.length,parts:scene.parts.length,bones:scene.rig.nodes.length,addons:Object.keys(model.wardrobe.addons??{})});pending.push({file,bytes});
 }
 await mkdir(directory,{recursive:true});
 for(const {file,bytes} of pending){const path=join(directory,file),old=await existing(path);if(old?.equals(bytes))continue;
  if(old){await mkdir(join(directory,'backups'),{recursive:true});const backup=join(directory,'backups',sha(old)+'.json');if(!await existing(backup))await writeFile(backup,old,{flag:'wx'});}
  await writeFile(path+'.pending',bytes,{flag:'wx'});await rename(path+'.pending',path);if(!(await readFile(path)).equals(bytes))throw Error('Outfit save verification failed: '+file);
 }
 const report={version:1,source:'User-authored ModelEditor Templates; no client sprite data',outfits:records};
 await writeFile(join(directory,'provenance.json'),JSON.stringify(report,null,2)+'\n');return report;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const templates=process.argv[2];if(!templates)throw Error('Usage: node import-outfit-models.mjs <ModelEditor templates directory>');
 const report=await importOutfitModels(resolve(templates));console.log('Imported '+report.outfits.length+' outfit models; '+report.outfits.reduce((n,o)=>n+o.bytes,0)+' bytes. Template masters unchanged.');
}
