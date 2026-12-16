import {createHash} from 'node:crypto';
import {readFileSync,statSync} from 'node:fs';
import {readFile,stat} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createForcePreview} from './preview-force-prototype.mjs';
import {FishingExpedition} from '../src/simulation.mjs';
import {validateCoastalMap} from '../src/coastal-map.mjs';
import {validateNativeManifest} from '../src/native-coast-view.mjs';

export function createCoastPreview({profile=JSON.parse(readFileSync('assets/map/coasts/thais.json','utf8')),dataPath=':memory:',nativeDirectory=resolve('assets/map/coasts/thais-native'),expeditionFactory, ...options}={}){
 const coastalMap=validateCoastalMap(profile);
 const app=createForcePreview({...options,dataPath,cookieName:'deepwater_coast_preview',expeditionFactory:expeditionFactory??(options=>new FishingExpedition({...options,seed:860,coastalMap}))});
 if(coastalMap.raster){
  const path=resolve(nativeDirectory,'manifest.json');if(statSync(path).size>262144)throw Error('Native coast manifest exceeds its budget.');
  const manifestBytes=readFileSync(path),manifest=validateNativeManifest(JSON.parse(manifestBytes)),prefix=coastalMap.raster.url.slice(0,coastalMap.raster.url.lastIndexOf('/')+1),names=new Set(manifest.chunks.map(c=>c[2]));if(manifest.overview)names.add(manifest.overview.filename);if(manifest.water)names.add(manifest.water.filename);if(manifest.atlas){names.add(manifest.atlas.filename);names.add(manifest.atlas.commands);}if(manifest.world){names.add(manifest.world.filename);names.add(manifest.world.atlas);}
  const assetVersions=new Map();if(manifest.atlas)for(const name of [manifest.atlas.filename,manifest.atlas.commands,manifest.water?.filename,manifest.overview?.filename].filter(Boolean))assetVersions.set(name,manifest.atlas.revision);if(manifest.world)for(const name of [manifest.world.filename,manifest.world.atlas])assetVersions.set(name,manifest.world.revision);
  const stamp=s=>s.size+':'+s.mtimeNs+':'+s.ctimeNs,revisions=new Map([...assetVersions.keys()].map(name=>[name,stamp(statSync(resolve(nativeDirectory,name),{bigint:true}))]));
  const original=app.server.listeners('request')[0];app.server.removeAllListeners('request');
  app.server.on('request',async(req,res)=>{
   const url=new URL(req.url,'http://127.0.0.1');if(!url.pathname.startsWith('/coastal-native/'))return original(req,res);
   const text=(status,message)=>{res.writeHead(status,{'Content-Type':'text/plain; charset=utf-8'});res.end(message);};
   res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cross-Origin-Resource-Policy','same-origin');res.setHeader('Cache-Control','no-store');
   if(req.method!=='GET'&&req.method!=='HEAD')return text(405,'Read-only coast scenery.');
   if(req.headers.origin){try{if(new URL(req.headers.origin).host!==req.headers.host)return text(403,'Same-origin access required.');}catch{return text(403,'Same-origin access required.');}}
   const assetName=url.pathname.slice(prefix.length),revision=assetVersions.get(assetName),versioned=revision&&url.search==='?v='+revision;if(url.search&&!versioned)return text(404,'Unknown coast image.');
   let data,type;
   if(url.pathname===coastalMap.raster.url){if(url.search)return text(404,'Unknown coast image.');data=manifestBytes;type='application/json';}
   else{
    const name=url.pathname.slice(prefix.length);if(!url.pathname.startsWith(prefix)||!names.has(name))return text(404,'Unknown coast image.');
    if(versioned){const etag='"'+revision+'-'+name+'"';res.setHeader('ETag',etag);res.setHeader('Cache-Control','private, max-age=31536000, immutable');if(req.headers['if-none-match']===etag){res.writeHead(304);res.end();return;}}
    try{const file=resolve(nativeDirectory,name),limit=['atlas.png','world-atlas.png','world.json'].includes(name)?8*1048576:name==='commands.bin'?2*1048576:name==='overview.png'?4*1048576:524288,info=await stat(file,{bigint:true});if(info.size>BigInt(limit))return text(500,'Coast image exceeds its budget.');if(versioned&&revisions.has(name)&&stamp(info)!==revisions.get(name))return text(503,'Restart the coast preview after exporting new scenery.');data=await readFile(file);if(data.length>limit)return text(500,'Coast image exceeds its budget.');if(versioned&&revisions.has(name)&&stamp(await stat(file,{bigint:true}))!==revisions.get(name))return text(503,'Restart the coast preview after exporting new scenery.');type=name==='commands.bin'?'application/octet-stream':name==='world.json'?'application/json':'image/png';}catch{return text(404,'Unknown coast image.');}
   }
   const etag=versioned?res.getHeader('ETag'):'"'+createHash('sha256').update(data).digest('hex')+'"';res.setHeader('ETag',etag);if(!versioned)res.setHeader('Cache-Control','private, max-age=0, must-revalidate');
   if(req.headers['if-none-match']===etag){res.writeHead(304);res.end();return;}
   res.writeHead(200,{'Content-Type':type,'Content-Length':data.length});res.end(req.method==='HEAD'?undefined:data);
  });
 }
 return app;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const app=createCoastPreview({dataPath:process.env.FISHING_COAST_SAVE??resolve('build/coastal-preview/career.sqlite')});
 await app.listen(Number(process.env.FISHING_COAST_PORT??8805),'127.0.0.1');console.log('Thais coastal fishing: http://127.0.0.1:'+app.server.address().port+'/');
 for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>void app.close().then(()=>process.exit()));
}
