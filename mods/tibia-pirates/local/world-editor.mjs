import {recordPlacementKind,recordPlacementCategory,modelPlacementCategory} from '../fishing/src/world-placements.mjs';
import {indexedFixtures,fixtureModels,checkModelLightFloor} from '../world/web/lighting.mjs';
import {readFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {parseItemsXml} from '../../../tools/otbm-slice/src/itemsxml.ts';
import {decodeSceneryPlacements} from '../fishing/src/world-scenery.mjs';
import {projectPlacements} from './placement-project.mjs';
import {openLocalModelEditor} from './model-editor-link.mjs';

const reject=(message,status=400)=>Object.assign(Error(message),{status});
const reply=(res,data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
export async function editorCatalogue(directory){
 directory=resolve(directory);const read=async name=>{const file=resolve(directory,name);if(!file.startsWith(directory+sep))throw Error('Invalid native asset path.');return readFile(file);};
 const manifest=JSON.parse(await read('manifest.json')),names=parseItemsXml(await readFile(resolve(import.meta.dirname,'../../../third_party/tfs/data/items/items.xml'),'latin1')),models=new Map();
 const include=(kind,id,category)=>{const name=names.get(id)?.name??'Model '+id;if(kind==='scenery'&&/ladder|rope spot|lever|switch|trapdoor|\bhole\b|stairs?/i.test(name))return;const key=kind+':'+id;if(!models.has(key))models.set(key,{key,id,kind,modelEditorAvailable:true,category:modelPlacementCategory(kind,name,category??kind),name:category?category+' · '+name:name,count:0});models.get(key).count++;};
 for(const region of manifest.worldRegions){const world=JSON.parse(await read(region.filename));for(const c of world.chunks)for(const r of c.records)if(recordPlacementKind(r))include(recordPlacementKind(r),r[5],recordPlacementKind(r)==='tile'?recordPlacementCategory(r):undefined);}
 const scenery=JSON.parse(await read('scenery/index.json')),bytes=await read('scenery/placements.bin');
 for(const sector of scenery.sectors)for(const p of decodeSceneryPlacements(bytes.subarray(sector[2],sector[2]+sector[3]),scenery.models.length)){const model=scenery.models[p.model];if(model.placementKind!=='tile')include('scenery',model.id);}
 const sceneryModels=new Map(scenery.models.map(m=>[m.id,m]));for(const m of models.values())if(m.kind==='scenery'){const source=sceneryModels.get(m.id);m.billboardAvailable=Boolean(source?.sprite||source?.billboard);m.flatAvailable=m.billboardAvailable;m.defaultRenderMode=source?.billboard?'billboard':'model';m.modelEditorAvailable=true;}
 return [...models.values()].sort((a,b)=>a.kind.localeCompare(b.kind)||a.id-b.id);
}
export function createWorldEditor({directory,project=projectPlacements,enabled=false,catalogueLoader=()=>editorCatalogue(directory),openModel=openLocalModelEditor}={}){
 if(!enabled)return null;const capability=randomBytes(32).toString('hex'),rates=new Map();let catalogue,fixtures,fixtureKeys,lightModels;
 const getFixtures=()=>fixtures??=(directory?readFile(resolve(directory,'world-catalogue.json'),'utf8').then(text=>JSON.parse(text).fixedLights??[]).catch(error=>{if(error.code==='ENOENT')return [];throw error;}):Promise.resolve([])).catch(error=>{fixtures=null;throw error;});
 const getCatalogue=()=>catalogue??=catalogueLoader().catch(error=>{catalogue=null;throw error;});
 const authorized=req=>{const value=req.headers['x-world-editor'];return typeof value==='string'&&value.length===capability.length&&timingSafeEqual(Buffer.from(value),Buffer.from(capability));};
 return async(req,res,url)=>{
  if(url.pathname!=='/world-editor'&&!url.pathname.startsWith('/local/world-editor/'))return false;
  try{
   if(!['127.0.0.1','localhost','[::1]'].includes(new URL('http://'+req.headers.host).hostname)||!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress))throw reject('Local editor requires loopback access.',403);
   if(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host||req.headers['sec-fetch-site']==='cross-site')throw reject('Same-origin editor access required.',403);
   if(url.pathname==='/local/world-editor/status'&&req.method==='GET'){reply(res,{enabled:true});return true;}
   if(url.pathname==='/world-editor'&&req.method==='GET'){
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer'});res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pirates · God editor</title><link rel="icon" href="data:,"><body><script type="module">import {mountWorldEditor} from '/pirates/modules/fishing/src/world-editor.mjs';mountWorldEditor({capability:${JSON.stringify(capability)}}).catch(e=>{document.body.textContent=e.message});</script></body></html>`);return true;
   }
   if(!authorized(req))throw reject('Open the local editor again.',403);
   if(url.pathname==='/local/world-editor/state'&&req.method==='GET'){reply(res,{...project.state(true),models:await getCatalogue(),fixtures:await getFixtures(),map:'/coastal-native/mainland/manifest.json'});return true;}
   if(!['/local/world-editor/save','/local/world-editor/open-model'].includes(url.pathname)||req.method!=='POST')throw reject('Not found.',404);
   if(!req.headers.origin||new URL(req.headers.origin).host!==req.headers.host)throw reject('Same-origin editor access required.',403);
   const now=Date.now(),peer=req.socket.remoteAddress,rate=rates.get(peer)??{at:now,count:0};if(now-rate.at>1000){rate.at=now;rate.count=0;}rates.set(peer,rate);if(++rate.count>15)throw reject('Too many editor saves.',429);
   let text='',size=0;for await(const chunk of req){size+=chunk.length;if(size>2048)throw reject('Editor command is too large.',413);text+=chunk;}
   const data=JSON.parse(text),models=await getCatalogue(),model=models.find(m=>m.key===data?.key);
   if(url.pathname==='/local/world-editor/open-model'){if(!model||!['wall','tile','scenery'].includes(model.kind)||Object.keys(data).some(k=>k!=='key'))throw reject('Select an exported world model.');reply(res,await openModel(data.key,{count:model.count}));return true;}
   if((data.renderMode==='billboard'&&!model?.billboardAvailable)||(data.renderMode==='flat'&&!model?.flatAvailable))throw reject('Rebuild the source sprite pack before selecting a sprite representation.');
   const keys=new Set(models.map(m=>m.key));
   if(typeof data.key==='string'&&data.key.startsWith('light:model:')){
    lightModels??=fixtureModels(await getFixtures());
    const model=lightModels.get(data.key);
    if(model){if(data.light)checkModelLightFloor(model,data.light.floor);keys.add(data.key);}
   }
   if(typeof data.key==='string'&&data.key.startsWith('light:fixed:')){
    fixtureKeys??=new Set(Array.from(indexedFixtures(await getFixtures()),([key])=>key));
    if(fixtureKeys.has(data.key))keys.add(data.key);
   }
   const result=await project.save(data,keys);reply(res,result);return true;
  }catch(error){reply(res,{error:error.message},error.status??400);return true;}
 };
}
