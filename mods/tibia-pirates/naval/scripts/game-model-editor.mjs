import {readFile,writeFile,mkdir,rename,open,unlink} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {localPirateDirectory} from '../src/hero-assets.mjs';
import {PIRATE_HEROES as HEROES} from '../src/heroes.mjs';
import {surfaceGLB} from './surface-pirates.mjs';

const ids=HEROES.map(h=>h.id),sha=b=>createHash('sha256').update(b).digest('hex');
const activeDirectory=fileURLToPath(localPirateDirectory);
const bytes=value=>Buffer.from(JSON.stringify(value)+'\n');
async function existing(path){try{return await readFile(path);}catch(e){if(e.code==='ENOENT')return null;throw e;}}

/** Copy only provenance-matched sources; never replace an already editable active model. */
export async function prepareGameModels(source,{directory=activeDirectory}={}){
  const provenance=JSON.parse(await readFile(join(directory,'provenance.json'))),pending=[];
  for(const id of ids){
    const target=join(directory,'models',id+'.json');if(await existing(target))continue;
    const data=await readFile(join(source,id+'.json'));
    if(sha(data)!==provenance.files[id+'-rigged.glb'].sourceModelSha256)throw Error('Source does not match the active game model: '+id);
    pending.push([target,data]);
  }
  await mkdir(join(directory,'models'),{recursive:true});
  for(const [path,data] of pending)await writeFile(path,data,{flag:'wx'});
}

/** All conversion completes before replacement; rollback and content-addressed backups protect the originals. */
export async function saveGameModel(request,{directory=activeDirectory,convert=surfaceGLB}={}){
  if(!ids.includes(request.heroId))throw Error('Unknown game model');
  const lockPath=join(directory,'.model-editor.lock'),lock=await open(lockPath,'wx').catch(e=>{if(e.code==='EEXIST')throw Error('Another model save is running. Try Apply again.');throw e;});
  const replacements=[];
  try{
    const id=request.heroId,sourcePath=join(directory,'models',id+'.json'),runtimePath=join(directory,id+'-rigged.glb'),provenancePath=join(directory,'provenance.json');
    const [source,runtime,provenanceBytes]=await Promise.all([readFile(sourcePath),readFile(runtimePath),readFile(provenancePath)]);
    if(sha(source)!==request.expectedSourceSha256)throw Error('Game model changed; reopen the model before applying.');
    const provenance=JSON.parse(provenanceBytes),record=provenance.files[id+'-rigged.glb'];
    if(sha(runtime)!==record.sha256)throw Error('Game GLB changed; reopen after reconciling its provenance.');
    const motion=await readFile(new URL('../assets/pirates/'+id+'-rigged.glb',import.meta.url));
    const output=convert(request.model,motion),modelBytes=bytes(request.model);
    record.sha256=sha(output.bytes);record.bytes=output.bytes.length;record.sourceModelSha256=sha(modelBytes);Object.assign(record,output.report);
    const backup=join(directory,'backups');await mkdir(backup,{recursive:true});
    const updates=[[sourcePath,modelBytes,source,'json'],[runtimePath,output.bytes,runtime,'glb'],[provenancePath,bytes(provenance),provenanceBytes,'json']];
    for(const [path,data,original,ext] of updates){
      const saved=join(backup,sha(original)+'.'+ext);if(!await existing(saved))await writeFile(saved,original,{flag:'wx'});
      await writeFile(path+'.pending',data);replacements.push({path,original});
    }
    try{
      for(const {path} of replacements)await rename(path+'.pending',path);
      for(const [path,data] of updates)if(!(await readFile(path)).equals(data))throw Error('Saved model verification failed');
    }catch(e){for(const {path,original} of replacements)await writeFile(path,original);throw e;}
    return {state:'saved',sourceSha256:sha(modelBytes),runtimeSha256:sha(output.bytes),message:'Saved to local game. Reload the game to see the new idle pose.'};
  }finally{
    for(const {path} of replacements)await unlink(path+'.pending').catch(e=>{if(e.code!=='ENOENT')throw e;});
    await lock.close();await unlink(lockPath);
  }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const [command,path]=process.argv.slice(2);
  if(command==='prepare'){
    await prepareGameModels(resolve(path));
    console.log('Five active local player models ready.');
  }else if(command==='apply'){
    const resultPath=path+'.result.json';
    try{const result=await saveGameModel(JSON.parse(await readFile(path)),process.argv[4]?{directory:resolve(process.argv[4])}:{});await writeFile(resultPath,bytes(result));}
    catch(e){await writeFile(resultPath,bytes({state:'error',message:e.message}));process.exitCode=1;}
  }else throw Error('Usage: game-model-editor.mjs prepare <source-model-directory> | apply <request.json>');
}
