import {existsSync,readFileSync,statSync} from 'node:fs';
import {open,readFile,stat} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {readModelEdits,serveModelEdit} from './model-edit-assets.mjs';
import {validateStreamManifest,NATIVE_STREAM_LIMITS} from '../fishing/src/native-stream.mjs';
import {SCENERY_LIMITS,sceneryFileLimit} from '../fishing/src/world-scenery.mjs';
import {PIXEL_MAP_LIMITS} from './src/pixel-map.mjs';
import {LAND_LIMITS} from './src/land-world.mjs';
import {NATIVE_ORDER_BYTES} from './src/native-draw-order.mjs';

// Older scenery indexes contain the authored upright pivot but omit the original tile offset.
const originCache=new Map();
function legacySpriteOrigins(directory){
 const path=resolve(directory,'scenery-source.json');
 if(!existsSync(path))return;
 const stat=statSync(path),stamp=stat.mtimeMs+':'+stat.size;
 if(originCache.get(path)?.stamp===stamp)return originCache.get(path).origins;
 if(stat.size>64*1048576)throw Error('Scenery source exceeds its budget.');
 const origins={};
 for(const {id,image,nativeOrigin} of JSON.parse(readFileSync(path,'utf8')).items){
  if(nativeOrigin&&(nativeOrigin.x!==32-image.width||nativeOrigin.y!==32-image.height))origins[id]=[nativeOrigin.x,nativeOrigin.y];
 }
 if(originCache.size>=2)originCache.clear();
 originCache.set(path,{stamp,origins});return origins;
}
/** Only manifest-declared files are reachable; map commands require bounded HTTP ranges. */
export function mainlandAssets(directory,landSupplement=null){
 const stamp=s=>`${s.size}:${s.mtimeNs}:${s.ctimeNs}`,manifestPath=resolve(directory,'manifest.json');
 if(statSync(manifestPath).size>2*1048576)throw Error('Mainland manifest exceeds its budget.');
 let bytes=readFileSync(manifestPath);
 const manifest=validateStreamManifest(JSON.parse(bytes)),files=new Map();
 if(landSupplement&&manifest.land){Object.assign(manifest.land,landSupplement);bytes=Buffer.from(JSON.stringify(manifest));}
 if(manifest.scenery&&!manifest.scenery.nativeSpriteOrigins){
  const origins=legacySpriteOrigins(directory);
  if(origins&&Object.keys(origins).length){manifest.scenery.nativeSpriteOrigins=origins;validateStreamManifest(manifest);bytes=Buffer.from(JSON.stringify(manifest));}
 }
 for(const name of ['atlas.png','water.png','overview.png','sectors.bin'])files.set(name,{revision:manifest.atlas.revision,limit:name==='atlas.png'?16*1048576:name==='sectors.bin'?NATIVE_STREAM_LIMITS.commands:4*1048576});
 for(const region of manifest.worldRegions??[])for(const name of [region.filename,region.atlas])files.set(name,{revision:region.revision,limit:8*1048576});
 if(manifest.doorSectors)files.set('door-sectors.bin',{revision:manifest.atlas.revision,limit:8*1048576,expected:manifest.doorBytes,range:NATIVE_STREAM_LIMITS.sector});
 if(manifest.floorCommands)files.set('floors.bin',{revision:manifest.atlas.revision,limit:Math.floor(NATIVE_STREAM_LIMITS.commands/6),expected:manifest.commandBytes/6,range:NATIVE_STREAM_LIMITS.sector/6});
 if(manifest.fidelity){const d=manifest.fidelity;files.set(d.filename,{revision:d.revision,limit:32*1048576,expected:d.bytes,range:1048576});files.set(d.atlas,{revision:d.revision,limit:16*1048576});}
 if(manifest.drawOrder)files.set('draw-order.bin',{revision:manifest.drawOrder.revision,limit:Math.floor(NATIVE_STREAM_LIMITS.commands/6)*NATIVE_ORDER_BYTES,expected:manifest.drawOrder.bytes,range:Math.ceil(NATIVE_STREAM_LIMITS.sector/6)*NATIVE_ORDER_BYTES});
 if(manifest.land){files.set('land-index.json',{revision:manifest.land.revision,limit:LAND_LIMITS.index});files.set('land-sectors.bin',{revision:manifest.land.revision,limit:LAND_LIMITS.total,expected:manifest.land.bytes,range:LAND_LIMITS.sector});}
 for(const f of manifest.pixelMap?.files??[])files.set(f.filename,{revision:manifest.pixelMap.revision,limit:PIXEL_MAP_LIMITS.file,expected:f.bytes});
 for(const f of manifest.scenery?.files??[])files.set(f.filename,{revision:manifest.scenery.revision,limit:sceneryFileLimit(f.filename),expected:f.bytes,range:f.filename.endsWith('.bin')?(f.filename.endsWith('placements.bin')?SCENERY_LIMITS.sector:SCENERY_LIMITS.range):null});
 for(const [name,file]of files){const info=statSync(resolve(directory,name),{bigint:true});if(info.size>BigInt(file.limit)||name==='sectors.bin'&&info.size!==BigInt(manifest.commandBytes)||file.expected!==undefined&&info.size!==BigInt(file.expected))throw Error('Invalid mainland asset size.');file.stamp=stamp(info);}
 const indexTag='"'+createHash('sha256').update(bytes).digest('hex')+'"';
 return async(req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1'),prefix='/coastal-native/mainland/';if(!url.pathname.startsWith('/coastal-native/'))return false;
  const fail=(status,message)=>{res.writeHead(status,{'Content-Type':'text/plain; charset=utf-8'});res.end(message);return true;};
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  if(!['GET','HEAD'].includes(req.method))return fail(405,'Read-only mainland scenery.');
  if(req.headers.origin){try{if(new URL(req.headers.origin).host!==req.headers.host)return fail(403,'Same-origin access required.');}catch{return fail(403,'Same-origin access required.');}}
  if(!url.pathname.startsWith(prefix))return fail(404,'Unknown mainland asset.');const name=url.pathname.slice(prefix.length);
  if(name.startsWith('model-edits/') && await serveModelEdit(directory,name,req,res))return true;
  if(name==='manifest.json'&&!url.search&&manifest.scenery){
   const edits=await readModelEdits(directory);
   if(edits && edits.base===manifest.scenery.revision){
    const data=Buffer.from(JSON.stringify({...manifest,scenery:{...manifest.scenery,editorModels:edits.models,editorRevision:edits.revision}}));
    const tag='"'+createHash('sha256').update(data).digest('hex')+'"';
    res.setHeader('ETag',tag);if(req.headers['if-none-match']===tag){res.writeHead(304);res.end();return true;}
    res.writeHead(200,{'Content-Type':'application/json','Content-Length':data.length});res.end(req.method==='HEAD'?undefined:data);return true;
   }
  }
  if(name==='manifest.json'&&!url.search){res.setHeader('ETag',indexTag);res.setHeader('Cache-Control','private, max-age=0, must-revalidate');if(req.headers['if-none-match']===indexTag){res.writeHead(304);res.end();return true;}res.writeHead(200,{'Content-Type':'application/json','Content-Length':bytes.length});res.end(req.method==='HEAD'?undefined:bytes);return true;}
  const file=files.get(name);if(!file)return fail(404,'Unknown mainland asset revision.');
  const version='?v='+file.revision,packed=name==='scenery/geometry.bin'&&url.search.startsWith(version+'&spans=');
  if(!packed&&url.search!==version)return fail(404,'Unknown mainland asset revision.');
  let spans=[],packedBytes=0;
  if(packed){
   const spec=url.search.slice((version+'&spans=').length),parts=spec.split(',');let previous=-1;
   if(parts.length<2||parts.length>32||spec.length>640||req.headers.range)return fail(416,'Invalid model spans.');
   for(const part of parts){
    const pair=/^(\d{1,8})-(\d{1,8})$/.exec(part);if(!pair)return fail(416,'Invalid model spans.');
    const start=Number(pair[1]),end=Number(pair[2]),length=end-start+1;
    if(start<=previous||length<=0||end>=file.expected||packedBytes+length>SCENERY_LIMITS.range)return fail(416,'Invalid model spans.');
    spans.push([start,length]);packedBytes+=length;previous=end;
   }
  }
  let handle;try{
   const path=resolve(directory,name),info=await stat(path,{bigint:true});if(stamp(info)!==file.stamp)return fail(503,'Restart the mainland test after rebuilding scenery.');
   const etag='"'+file.revision+'-'+name+(packed?'-'+url.search.slice((version+'&spans=').length):'')+'"';res.setHeader('ETag',etag);res.setHeader('Cache-Control','private, max-age=31536000, immutable');
   if(name==='scenery/index.json')res.setHeader('X-Scenery-Spans','1');
   if(req.headers['if-none-match']===etag){res.writeHead(304);res.end();return true;}
   if(packed){
    const headers={'Content-Type':'application/octet-stream','Content-Length':packedBytes};
    if(req.method==='HEAD'){res.writeHead(200,headers);res.end();return true;}
    handle=await open(path,'r');const data=Buffer.alloc(packedBytes);let offset=0;
    for(const [start,length]of spans){
     const {bytesRead}=await handle.read(data,offset,length,start);
     if(bytesRead!==length)return fail(503,'Mainland geometry changed.');
     offset+=length;
    }
    if(stamp(await handle.stat({bigint:true}))!==file.stamp)return fail(503,'Mainland geometry changed.');
    res.writeHead(200,headers);res.end(data);return true;
   }
   if(name==='sectors.bin'||file.range){
    const size=Number(info.size);res.setHeader('Accept-Ranges','bytes');
    if(req.method==='HEAD'){res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':size});res.end();return true;}
    const range=/^bytes=(\d+)-(\d+)$/.exec(req.headers.range??''),start=Number(range?.[1]),end=Number(range?.[2]);
    if(!range||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||end>=size||end-start+1>(file.range??NATIVE_STREAM_LIMITS.sector)){res.setHeader('Content-Range',`bytes */${size}`);return fail(416,'Choose one bounded mainland sector range.');}
    handle=await open(path,'r');const data=Buffer.alloc(end-start+1),result=await handle.read(data,0,data.length,start);if(result.bytesRead!==data.length||stamp(await handle.stat({bigint:true}))!==file.stamp)return fail(503,'Mainland commands changed.');res.writeHead(206,{'Content-Type':'application/octet-stream','Content-Length':data.length,'Content-Range':`bytes ${start}-${end}/${size}`});res.end(data);return true;
   }
   const data=await readFile(path);if(data.length>file.limit||stamp(await stat(path,{bigint:true}))!==file.stamp)return fail(503,'Mainland asset changed.');res.writeHead(200,{'Content-Type':name.endsWith('.json')?'application/json':'image/png','Content-Length':data.length});res.end(req.method==='HEAD'?undefined:data);return true;
  }catch{return fail(404,'Mainland asset unavailable.');}finally{await handle?.close();}
 };
}
