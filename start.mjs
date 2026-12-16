import {readFile} from 'node:fs/promises';
import {campAssets} from './mods/tibia-pirates/local/camp.mjs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createPiratesDev} from './mods/tibia-pirates/dev.mjs';
import {loadMainland,MAINLAND_DIRECTORY} from './mods/tibia-pirates/naval/mainland.mjs';

export async function start({directory=resolve(import.meta.dirname,'build/saves'),port=8787,privateWorld=false,campRoot}={}){
 if(!Number.isInteger(port)||port<0||port>65535)throw Error('PIRATES_PORT must be 0–65535.');
 const camp=campRoot?campAssets(campRoot):null;
 const atlasDirectory=camp?.mainland??(privateWorld?MAINLAND_DIRECTORY:undefined);
 const mainland=atlasDirectory?loadMainland({enabled:true,directory:atlasDirectory}):null;
 const app=await createPiratesDev({directory,camp,guestWorld:!camp,worldEnabled:Boolean(camp),lanternEnabled:false,mainland,worldAtlasDirectory:atlasDirectory});
 try{
  const address=await app.listen(port);
  return {app,base:'http://127.0.0.1:'+address.port};
 }catch(error){await app.close();throw error;}
}
export async function launch(){
 let campRoot=process.env.PIRATES_CAMP_ROOT;
 if(!campRoot){
  try{campRoot=JSON.parse(await readFile(new URL('./build/tibiacamp.json',import.meta.url),'utf8')).root;}
  catch(error){if(error.code!=='ENOENT')throw error;}
 }
 if(campRoot)console.log('Loading Rookgaard, the mainland and local model libraries…');
 const options={campRoot,port:Number(process.env.PIRATES_PORT??8787),privateWorld:process.env.PIRATES_PRIVATE_WORLD==='on'};
 const {app,base}=await start(options).catch(error=>{
  if(error.code!=='EADDRINUSE'||process.env.PIRATES_PORT)throw error;
  return start({...options,port:0});
 });
 console.log('\nTibia Pirates is ready. Open '+base+'/\nPress Ctrl+C to save and stop.');
 let stopping=false;
 const stop=async()=>{if(stopping)return;stopping=true;await app.close();};
 for(const signal of ['SIGINT','SIGTERM'])process.on(signal,stop);
 return base;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)await launch();
