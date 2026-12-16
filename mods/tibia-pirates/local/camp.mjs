import {statSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {relative,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {serveOutfitAsset} from '../naval/src/outfit-assets.mjs';
import {serveHeldAsset} from '../world/held-assets.mjs';
import {worldPortal} from '../world/portal.mjs';

const urlDirectory=dir=>pathToFileURL(dir+sep);

export function requireLibraries(root,groups){
 const problems=[];
 for(const [dir,files] of groups){
  const missing=files.filter(name=>{
   const info=statSync(resolve(dir,name),{throwIfNoEntry:false});
   return !info?.isFile()||!info.size;
  });
  if(missing.length)problems.push(relative(root,dir)+' — '+missing.slice(0,6).join(', ')+(missing.length>6?' and '+(missing.length-6)+' more':''));
 }
 if(problems.length)throw Error('Incomplete TibiaCamp folder. Check these missing or empty files:\n'+problems.map(p=>'  '+p).join('\n')+'\nChoose the parent folder containing both assets and mods, or run npm run setup -- --island.');
}

export function campAssets(root){
 const mainland=resolve(root,'assets/map/mainland'),client=resolve(root,'assets/client/860');
 const world=resolve(root,'mods/tibia-pirates/world'),skin=resolve(world,'.generated/skin');
 const creatures=resolve(world,'web/assets/creatures');
 requireLibraries(root,[
  [mainland,['manifest.json','land-index.json','land-sectors.bin','world-catalogue.json','profile.json','inventory.json']],
  [client,['Tibia.dat','Tibia.spr','outfit-models/128.glb','outfit-models/134.glb','held-items/index.json']],
  [skin,['rounded.otf','monochrome.otf']],[creatures,['Rat-animated.glb']]
 ]);
 const serveSkin=worldPortal(null,skin),outfits=urlDirectory(resolve(client,'outfit-models')),held=urlDirectory(resolve(client,'held-items'));
 return {mainland,client,creatures,skin,async serve(req,res,url){
  if(!['GET','HEAD'].includes(req.method))return false;
  const path=url.pathname;
  if(path.startsWith('/world/ui/skin/'))return serveSkin(req,res,url);
  if(path.startsWith('/world/held-items/'))return serveHeldAsset(req,res,path,held);
  if(await serveOutfitAsset(req,res,path.replace(/^\/pirates\//,'/'),outfits))return true;
  const creature=/^\/pirates\/modules\/world\/web\/assets\/creatures\/([a-zA-Z0-9_-]+\.glb)$/.exec(path);
  if(!creature)return false;
  const data=await readFile(resolve(creatures,creature[1]));
  res.writeHead(200,{'Content-Type':'model/gltf-binary','Cache-Control':'private, no-cache'});
  res.end(req.method==='HEAD'?undefined:data);return true;
 }};
}
