import {cosmeticCatalog} from '../src/cosmetics.mjs';
import {readFile,writeFile,copyFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
export function withPiercingCannon(catalog){
  if(!catalog.items.some(i=>i.id==='cannon-piercing')){
    const base=catalog.items.find(i=>i.id==='cannon-small');
    catalog.items.push({...base,id:'cannon-piercing',name:'Piercing Ball Cannon',model:'cannon-piercing',preview:'damage/cannon-piercing.png',shotType:'piercing',price:2500,included:false});
  }
  for(const id of ['cannon-small','cannon-piercing'])Object.assign(catalog.items.find(i=>i.id===id),{price:2500,included:false});
  return withMortar(catalog);
}
export function withMortar(catalog){
  if(!catalog.items.some(i=>i.id==='pirate-heavy-mortar'))catalog.items.push({id:'pirate-heavy-mortar',name:'Heavy Mortar',category:'Weapons',model:'pirate-heavy-mortar',preview:'mortar/preview.png',kind:'mortar',mount:'deck',footprint:[.6,.6],limit:1,price:0,included:true});
  for(const id of ['caravel','galleon']){const layout=catalog.defaults[id];if(!layout.fittings.some(f=>f.model==='pirate-heavy-mortar'))layout.fittings.push({id:'mortar',model:'pirate-heavy-mortar',x:-1,y:-.9,rotation:0});}
  return catalog;
}
async function register(){
  const url=new URL('../assets/catalog.json',import.meta.url),catalog=withPiercingCannon(JSON.parse(await readFile(url,'utf8')));
  const content=JSON.stringify(catalog,null,2)+'\n';await writeFile(url,content);await writeFile(new URL('../../../../server/data-overlay/pirates/cosmetics.json',import.meta.url),JSON.stringify(cosmeticCatalog(catalog),null,2)+'\n');
  const root=new URL('../assets/damage/',import.meta.url),assets={};
  for(const directory of ['', 'sources/'])for(const name of await readdir(new URL(directory,root))){
    if(name==='sources'||name==='provenance.json'||name==='README.md')continue;
    const path=directory+name,buffer=await readFile(new URL(path,root));assets[path]={bytes:buffer.length,sha256:createHash('sha256').update(buffer).digest('hex')};
  }
  const surface=process.argv.find(a=>a.startsWith('--surface='))?.slice(10);
  const sourceModuleSha256=surface?createHash('sha256').update(await readFile(surface)).digest('hex'):null;
  await writeFile(new URL('provenance.json',root),JSON.stringify({version:1,author:'Original project-authored cannon; derived cuts of MIT nautical recipes',tool:'Aseprite 1.3.6 / installed LigAse Surface Creator',generator:['scripts/build-fractures.mjs','scripts/export-damage.lua'],sourceModuleSha256,assets},null,2)+'\n');
  await copyFile(new URL('cannon-piercing.png',root),new URL('../assets/catalog/cannon-piercing.png',import.meta.url));
  console.log('Registered purchasable cannons without changing existing catalog indices; hashed '+Object.keys(assets).length+' authoring artifacts.');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await register();
