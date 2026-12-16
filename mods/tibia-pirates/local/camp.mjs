import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {serveOutfitAsset} from '../naval/src/outfit-assets.mjs';
import {serveHeldAsset} from '../world/held-assets.mjs';
import {worldPortal} from '../world/portal.mjs';

const urlDirectory=dir=>pathToFileURL(dir+sep);
export function campAssets(root){
 const mainland=resolve(root,'assets/map/mainland'),client=resolve(root,'assets/client/860');
 const world=resolve(root,'mods/tibia-pirates/world'),skin=resolve(world,'.generated/skin');
 const creatures=resolve(world,'web/assets/creatures');
 for(const [dir,names] of [
  [mainland,['manifest.json','land-index.json','land-sectors.bin','world-catalogue.json']],
  [client,['Tibia.dat','Tibia.spr','outfit-models/128.glb','outfit-models/134.glb','held-items/index.json']],
  [skin,['rounded.otf','monochrome.otf']],[creatures,['rat-animated.glb']]
 ])for(const name of names)if(!existsSync(resolve(dir,name)))throw Error('Missing private TibiaCamp file: '+resolve(dir,name)+'. Check your local game folder.');
 const serveSkin=worldPortal(null,skin),outfits=urlDirectory(resolve(client,'outfit-models')),held=urlDirectory(resolve(client,'held-items'));
 return {mainland,client,async serve(req,res,url){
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
