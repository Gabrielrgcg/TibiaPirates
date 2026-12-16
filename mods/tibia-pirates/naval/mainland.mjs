import {landSurfaceItems} from '../local/land-surface-items.mjs';
import {projectPlacements} from '../local/placement-project.mjs';
import {readFileSync,statSync,openSync,readSync,closeSync} from 'node:fs';
import {resolve} from 'node:path';
import {gzipSync} from 'node:zlib';
import {validateCoastalMap} from './src/coastal-map.mjs';
import {mainlandAssets} from './mainland-assets.mjs';
import {LandGeometry,registerLand,LAND_LIMITS} from './src/land-world.mjs';
import {LAND_VERTICAL_LAYOUT} from './src/land-surfaces.mjs';

export const MAINLAND_DIRECTORY=resolve(import.meta.dirname,'../../../assets/map/mainland');
/** Load shared traversal metadata once; visual meshes and textures stay streamed. */
export function loadMainland({enabled=false,directory=MAINLAND_DIRECTORY,publicPrefix='',oceanRise=0,collisionBudget=LAND_LIMITS.cache,placementSource=()=>projectPlacements.state()}={}){
 if(!enabled)return null;
 if(!['','/pirates','/fishing','/lantern'].includes(publicPrefix))throw Error('Unsupported mainland route prefix.');
 try{
  const file=resolve(directory,'profile.json');if(statSync(file).size>96000)throw Error('Profile exceeds its budget.');
  const input=JSON.parse(readFileSync(file));if(input.raster?.url!=='/coastal-native/mainland/manifest.json'||input.raster.stream!==true)throw Error('A streamed mainland export is required.');
  if(!input.land)throw Error('Revisioned land collision is required; rebuild the mainland export.');
  input.name='Rookgaard + Mainland';input.raster.url=publicPrefix+input.raster.url;
  const surfaceItems=landSurfaceItems(directory);input.land.url=publicPrefix+input.land.url;input.land.surfaceModels=1;input.land.surfaceRevision=surfaceItems.revision;
  input.land.oceanDepth=1;
  if(oceanRise)input.land.oceanRise=oceanRise;
  const profile=validateCoastalMap(input);
  const depthBytes=Buffer.from(surfaceItems.depthRuns.buffer),compressedDepth=gzipSync(depthBytes);
  let readSector,index;
  if(profile.land){
   const file=resolve(directory,'land-index.json');if(statSync(file).size>LAND_LIMITS.index)throw Error('Land index exceeds its budget.');
   index=surfaceItems.enrichIndex(JSON.parse(readFileSync(file)));if(JSON.stringify(index.shoreline)!==JSON.stringify(profile.shoreline)&&(index.shoreline?.profile||profile.shoreline?.profile))throw Error('Shoreline profile and collision revision mismatch.');if(index.revision!==profile.land.revision)throw Error('Land collision revision mismatch.');
   if(index.vertical?.version!==LAND_VERTICAL_LAYOUT.version||profile.land.layout!==LAND_VERTICAL_LAYOUT.version)throw Error('Rebuild the matching vertical layout export.');
   const binaryPath=resolve(directory,'land-sectors.bin'),initialStamp=statSync(binaryPath),unchanged=()=>{const now=statSync(binaryPath);return now.size===initialStamp.size&&now.mtimeMs===initialStamp.mtimeMs;};
   readSector=([x,y,start,length],includeItems=true)=>{if(!unchanged())throw Error('Land collision changed.');const fd=openSync(resolve(directory,'land-sectors.bin'),'r');try{const bytes=Buffer.alloc(length);if(readSync(fd,bytes,0,length,start)!==length)throw Error('Incomplete land collision sector.');const key=x+':'+y,data=surfaceItems.withSectorGeometry(key,JSON.parse(bytes));return includeItems?surfaceItems.tag(key,data):data;}finally{closeSync(fd);}};const geometry=new LandGeometry(index,{budget:collisionBudget,depthRuns:surfaceItems.depthRuns,oceanRise,placementSource,surfaceSource:key=>surfaceItems.tiles(key),readChunk:descriptor=>readSector(descriptor,false)});registerLand(profile,geometry);
  }
  const indexBytes=Buffer.from(JSON.stringify(index));
  if(indexBytes.length>LAND_LIMITS.index)throw Error('Surface-aware land index exceeds its budget.');
  const assets=mainlandAssets(directory,{surfaceModels:1,surfaceRevision:surfaceItems.revision,oceanDepth:1});return Object.freeze({profile,async serve(req,res){
   const url=new URL(req.url,'http://localhost');
   if(url.pathname==='/coastal-native/mainland/land-index.json'&&url.searchParams.has('models')){
    if(!['GET','HEAD'].includes(req.method)||url.search!=='?v='+index.revision+'&models='+surfaceItems.revision){res.writeHead(404);res.end();return true;}
    res.writeHead(200,{'Content-Type':'application/json','Content-Length':indexBytes.length,'Cache-Control':'private, max-age=31536000, immutable'});res.end(req.method==='HEAD'?undefined:indexBytes);return true;
   }
   if(url.pathname==='/coastal-native/mainland/ocean-depth.bin'){
    if(!['GET','HEAD'].includes(req.method)||url.search!=='?v='+surfaceItems.revision){res.writeHead(404);res.end();return true;}
    const gzip=/\bgzip\b/.test(req.headers['accept-encoding']??''),body=gzip?compressedDepth:depthBytes;
    res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':body.length,'Cache-Control':'private, max-age=31536000, immutable','Cross-Origin-Resource-Policy':'same-origin','Vary':'Accept-Encoding',...(gzip?{'Content-Encoding':'gzip'}:{})});
    res.end(req.method==='HEAD'?undefined:body);return true;
   }
   if(url.pathname==='/coastal-native/mainland/land-sector.json'){
    const key=url.searchParams.get('key'),descriptor=index.chunks.find(c=>c[0]+':'+c[1]===key);
    let sameOrigin=true;try{sameOrigin=!req.headers.origin||new URL(req.headers.origin).host===req.headers.host;}catch{sameOrigin=false;}
    const fail=status=>{res.writeHead(status,{'Cache-Control':'no-store'});res.end();return true;};
    if(!sameOrigin)return fail(403);if(!['GET','HEAD'].includes(req.method))return fail(405);if(!descriptor||url.searchParams.get('v')!==index.revision||[...url.searchParams.keys()].some(k=>!['key','v','models'].includes(k)))return fail(404);if(url.searchParams.get('models')!==surfaceItems.revision)return fail(409);
    const body=Buffer.from(JSON.stringify({revision:index.revision,surfaceRevision:surfaceItems.revision,key,data:readSector(descriptor)}));if(body.length>LAND_LIMITS.sector)throw Error('Surface-aware collision sector exceeds its budget.');
    res.writeHead(200,{'Content-Type':'application/json','Content-Length':body.length,'Cache-Control':'private, no-cache','X-Content-Type-Options':'nosniff'});res.end(req.method==='HEAD'?undefined:body);return true;
   }
   if(url.pathname!=='/coastal-native/mainland/placement-overrides.json')return assets(req,res);
   if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return true;}
   const state=placementSource(),body=Buffer.from(JSON.stringify(state.document?state:{document:state}));
   if(body.length>65536)throw Error('Placement resource exceeds its budget.');
   const expected=url.searchParams.get('v');if(expected&&expected!==state.revision){res.writeHead(409,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({error:'Placement revision changed. Wait for the next snapshot.'}));return true;}
   res.writeHead(200,{'Content-Type':'application/json','Content-Length':body.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(req.method==='HEAD'?undefined:body);return true;
  }});
 }catch(error){throw Error('Mainland map unavailable. Run npm run fishing:mainland:build before enabling it. '+error.message);}
}
