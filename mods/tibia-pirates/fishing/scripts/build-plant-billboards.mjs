import {readFile,writeFile,mkdir,rename,statfs,cp} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {isBillboardPlant,plantBillboardSpec} from '../src/plant-billboards.mjs';
import {validateSceneryIndex,validateSceneryDescriptor,SCENERY_LIMITS} from '../src/world-scenery.mjs';
import {encodePng} from '../../../../tools/otbm-slice/src/png.ts';
import {mainlandDirectory} from './mainland-selection.mjs';

/** Fill only unused atlas space, so installed geometry and unrelated model edits stay intact. */
export function plantAtlasAllocator(pages){
 for(const p of pages){p.used=new Uint8Array(p.width*p.height);for(let i=0;i<p.used.length;i++)p.used[i]=Number(p.lit[i*4+3]!==0||p.glow[i*4+3]!==0);}
 return images=>images.map(image=>{
  const w=image.width+2,h=image.height+2;
  for(const [page,p]of pages.entries()){
   const stride=p.width+1,sum=new Uint32Array(stride*(p.height+1));for(let y=0;y<p.height;y++){let row=0;for(let x=0;x<p.width;x++){row+=p.used[y*p.width+x];sum[(y+1)*stride+x+1]=sum[y*stride+x+1]+row;}}
   for(let y=0;y+h<=p.height;y++)for(let x=0;x+w<=p.width;x++){
    if(sum[(y+h)*stride+x+w]-sum[y*stride+x+w]-sum[(y+h)*stride+x]+sum[y*stride+x])continue;
    for(let dy=0;dy<h;dy++)for(let dx=0;dx<w;dx++){const at=(y+dy)*p.width+x+dx,source=(Math.max(0,Math.min(image.height-1,dy-1))*image.width+Math.max(0,Math.min(image.width-1,dx-1)))*4;p.used[at]=1;for(const channel of ['lit','glow'])p[channel].set(image[channel].subarray(source,source+4),at*4);}
    p.changed=true;return {page,x:x+1,y:y+1,width:image.width,height:image.height};
   }
  }
  throw Error('No unused plant sprite space in the installed atlas; rebuild the full scenery pack.');
 });
}

export async function buildPlantBillboards({directory=resolve('assets/map/mainland'),editorRoot=process.env.MODEL_EDITOR_ROOT}={}){
 directory=mainlandDirectory(directory);if(!editorRoot)throw Error('Pass --editor-root for the read-only PNG decoder.');
 const {decodePNG}=await import(pathToFileURL(resolve(editorRoot,'core/material-atlas.mjs')).href),manifestPath=join(directory,'manifest.json'),before=await readFile(manifestPath),manifest=JSON.parse(before),descriptor=validateSceneryDescriptor(manifest.scenery),index=validateSceneryIndex(JSON.parse(await readFile(join(directory,descriptor.filename))));
 if(index.revision!==descriptor.revision)throw Error('Scenery revision mismatch.');
 const source=JSON.parse(await readFile(join(directory,'scenery-source.json'))),byId=new Map(source.items.map(i=>[i.id,i])),plants=index.models.filter(m=>isBillboardPlant(m.id)&&!m.billboard);
 if(!plants.length)return {unchanged:true,revision:index.revision};
 // Refuse partial reruns rather than overlapping transparent areas of previous sprites.
 if(index.models.some(m=>m.billboard))throw Error('A partial billboard pack requires a full scenery rebuild.');
 const space=await statfs(directory),bytes=descriptor.files.reduce((n,f)=>n+f.bytes,0);if(space.bavail*space.bsize-bytes<3*1024**3)throw Error('Keep the 3GiB disk reserve.');
 const pages=[];for(const p of index.pages){const channels={};for(const channel of ['lit','glow']){const image=decodePNG(await readFile(join(directory,p[channel])));if(image.width!==p.width||image.height!==p.height)throw Error('Scenery atlas dimensions differ.');channels[channel]=image.pixels;}pages.push({width:p.width,height:p.height,...channels});}
 const allocate=plantAtlasAllocator(pages),sourceHashes=new Map(JSON.parse(await readFile(join(directory,'scenery/export-report.json'))).sourceHashes),{sharedLibraryReader}=await import(pathToFileURL(resolve(editorRoot,'core/shared-library.mjs')).href),reader=await sharedLibraryReader({config:resolve(editorRoot,'.local/settings.json'),models:resolve('assets/map/tibia-world/models')});
 for(const m of plants){const item=byId.get(m.id);if(!item)throw Error('Missing source plant '+m.id);const resolved=await reader.read(item);if(resolved.sha256!==sourceHashes.get(m.id))throw Error('Installed plant master changed: '+m.id);m.billboard=plantBillboardSpec({...item,nativeOrigin:resolved.source.nativeOrigin},resolved.model.spriteModel?.anchor??{x:item.image.width/2,y:item.image.height},allocate);}
 await reader.verify();
 validateSceneryIndex(index);
 const stamp=Date.now(),stage=join(directory,'scenery-plants-'+stamp),target=join(directory,'scenery'),backups=join(directory,'backups');await cp(target,stage,{recursive:true,errorOnExist:true,force:false});
 for(const [i,p]of pages.entries())if(p.changed)for(const channel of ['lit','glow'])await writeFile(join(stage,`p${i}-${channel}.png`),encodePng(p.width,p.height,p[channel],{alpha:true,adaptive:true}));
 delete index.revision;const digest=createHash('sha256').update(JSON.stringify(index));for(const f of descriptor.files)if(f.filename!=='scenery/index.json')digest.update(await readFile(join(stage,f.filename.slice('scenery/'.length))));index.revision=digest.digest('hex');validateSceneryIndex(index);
 const indexBytes=Buffer.from(JSON.stringify(index));if(indexBytes.length>SCENERY_LIMITS.index)throw Error('Plant index exceeds its budget.');await writeFile(join(stage,'index.json'),indexBytes);
 const files=[];for(const f of descriptor.files)files.push({...f,bytes:(await readFile(join(stage,f.filename.slice('scenery/'.length)))).length});manifest.scenery=validateSceneryDescriptor({...descriptor,files,revision:index.revision});
 const report={plants:plants.length,revision:index.revision,previousRevision:descriptor.revision,geometryUnchanged:true,textureBytes:pages.reduce((n,p)=>n+p.width*p.height*8,0)},exportReport=JSON.parse(await readFile(join(stage,'export-report.json')));await writeFile(join(stage,'export-report.json'),JSON.stringify({...exportReport,descriptor:manifest.scenery,bytes:files.reduce((n,f)=>n+f.bytes,0),plantBillboards:report},null,2));await writeFile(join(stage,'plant-billboards-report.json'),JSON.stringify(report,null,2));
 if(!(await readFile(manifestPath)).equals(before))throw Error('Mainland manifest changed during export.');await mkdir(backups,{recursive:true});await writeFile(join(backups,'manifest-plants-'+stamp+'.json'),before,{flag:'wx'});
 await rename(target,join(backups,'scenery-plants-'+stamp));try{await rename(stage,target);}catch(error){await rename(join(backups,'scenery-plants-'+stamp),target);throw error;}
 try{await writeFile(manifestPath+'.plants',JSON.stringify(manifest));await rename(manifestPath+'.plants',manifestPath);}catch(error){await rename(target,stage);await rename(join(backups,'scenery-plants-'+stamp),target);throw error;}
 return report;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){const at=process.argv.indexOf('--editor-root');console.log(JSON.stringify(await buildPlantBillboards({editorRoot:at>=0?process.argv[at+1]:undefined})));}
