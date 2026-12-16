import {mkdir,readFile,rename,unlink,writeFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {dirname,resolve} from 'node:path';
import {createInterface} from 'node:readline/promises';
import {pathToFileURL} from 'node:url';

const settings=resolve(import.meta.dirname,'../build/tibiacamp.json');

export async function configuredRoot(file=settings,env=process.env){
 if(env.PIRATES_CAMP_ROOT)return resolve(env.PIRATES_CAMP_ROOT);
 let text;
 try{text=await readFile(file,'utf8');}
 catch(error){if(error.code==='ENOENT')return undefined;throw error;}
 let config;
 try{config=JSON.parse(text.replace(/^\uFEFF/,''));}
 catch(error){throw Error('Invalid local settings. Run npm run setup to choose a world again.',{cause:error});}
 if(config?.root===null)return undefined;
 if(typeof config?.root!=='string'||!config.root.trim())throw Error('Missing folder setting. Run npm run setup to choose a world.');
 return resolve(config.root);
}

async function checkMainland(root){
 const {campAssets,requireLibraries}=await import('../mods/tibia-pirates/local/camp.mjs');
 const {mainland,client,creatures,skin}=campAssets(root);
 const {OUTFIT_MODELS,RIGGED_OUTFITS}=await import('../mods/tibia-pirates/naval/src/outfit-catalog.mjs');
 const {creatureModelFiles}=await import('../mods/tibia-pirates/world/web/creature-models.mjs');
 const outfits=[...Object.keys(OUTFIT_MODELS).map(id=>id+'.json'),...Object.values(RIGGED_OUTFITS).map(o=>o.file)];
 const held=resolve(client,'held-items');
 const items=Object.values(JSON.parse(await readFile(resolve(held,'index.json'),'utf8')));
 if(!items.length||items.some(file=>typeof file!=='string'||!/^\d+-[a-f0-9]{16}\.json\.gz$/.test(file)))throw Error('Check the private held-items/index.json export.');
 const hashes=JSON.parse(await readFile(new URL('../mods/tibia-pirates/world/scripts/classic-skin-files.json',import.meta.url),'utf8'));
 requireLibraries(root,[[resolve(client,'outfit-models'),outfits],[creatures,creatureModelFiles],[held,items],[skin,Object.keys(hashes)]]);
 for(const [name,expected] of Object.entries(hashes)){
  const bytes=await readFile(resolve(skin,name));
  if(createHash('sha256').update(bytes).digest('hex')!==expected)throw Error('The local classic skin has a different revision. Check '+name+'.');
 }
 console.log('Checking the full map, collision data and world catalogue. This can take a minute…');
 const {loadWorldAtlas}=await import('../mods/tibia-pirates/world/atlas.mjs');
 const atlas=loadWorldAtlas(mainland);
 console.log('Verified '+atlas.cities.length+' towns, '+outfits.length+' outfit files, '+creatureModelFiles.length+' creature models and '+items.length+' held-item models.');
}

async function ask(){
 const prompt=createInterface({input:process.stdin,output:process.stdout});
 try{
  console.log('\nTibia Pirates · Local world setup\n');
  console.log('Full world — paste the local TibiaCamp folder containing assets and mods.');
  console.log('Starter island — type island. No private files are required.');
  return await prompt.question('\nFolder or island (Enter cancels): ');
 }finally{prompt.close();}
}

export async function configure(args,{file=settings,env=process.env}={}){
 if(args.length>1)throw Error('Quote the folder path if it contains spaces.');
 const choice=(args[0]??await ask()).trim().replace(/^(["'])(.*)\1$/,'$2');
 if(!choice)throw Error('Setup cancelled. Your saved selection is unchanged.');
 const check=choice==='--check';
 if(!check&&(env.PIRATES_CAMP_ROOT||env.PIRATES_PRIVATE_WORLD==='on'))throw Error('Clear the PIRATES_CAMP_ROOT and PIRATES_PRIVATE_WORLD overrides before changing the saved selection.');
 const root=check?await configuredRoot(file,env):/^(--)?island$/i.test(choice)?undefined:resolve(choice);
 if(root)await checkMainland(root);
 if(!check){
  await mkdir(dirname(file),{recursive:true});
  const tmp=file+'.'+randomUUID()+'.tmp';
  try{
   await writeFile(tmp,JSON.stringify({root:root??null})+'\n',{mode:0o600,flag:'wx'});
   await rename(tmp,file);
  }finally{await unlink(tmp).catch(error=>{if(error.code!=='ENOENT')throw error;});}
 }
 console.log((check?'Ready to play — ':'Selected — ')+(root?'Rookgaard and mainland':'Saltwind Cay'));
 if(!check&&env.PIRATES_SETUP!=='1')console.log('Start with npm start or Pirates-Start.bat.');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{await configure(process.argv.slice(2));}
 catch(error){console.error(error.message);process.exitCode=1;}
}
