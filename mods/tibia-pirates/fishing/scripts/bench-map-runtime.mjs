import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {Session} from 'node:inspector';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {FishingExpedition} from '../src/simulation.mjs';
import {NativeCoastView} from '../src/native-coast-view.mjs';
import {prepareSnapshot,SnapshotEncoder} from '../../naval/src/snapshot-codec.mjs';

// Optional pre-change source copies stay in ignored build/, never in the runtime bundle.
const baselineDirectory=process.env.FISHING_MAP_BASELINE,output=resolve(process.argv[2]??'build/coast-performance');
const profile=JSON.parse(readFileSync('assets/map/coasts/thais.json','utf8'));
const manifest=JSON.parse(readFileSync('assets/map/coasts/thais-native/manifest.json','utf8'));
const drawingManifest={...manifest};delete drawingManifest.atlas;
async function baseline(name){
 const source=readFileSync(resolve(baselineDirectory,name+'-before.mjs'),'utf8').replace(/from '([^']+)'/g,(_,specifier)=>`from '${pathToFileURL(resolve('mods/tibia-pirates/fishing/src',specifier)).href}'`);
 return import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
}
const oldView=baselineDirectory?(await baseline('native-coast-view')).NativeCoastView:null;
const oldCoast=baselineDirectory?(await baseline('coastal-map')).FishingCoast:null;
const stats=values=>{const sorted=[...values].sort((a,b)=>a-b);return {p50:sorted[Math.floor(sorted.length*.5)],p95:sorted[Math.floor(sorted.length*.95)],p99:sorted[Math.floor(sorted.length*.99)]};};
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const chunkKeys=new Set(manifest.chunks.map(([x,y])=>x+':'+y));let dense={x:0,y:0,count:0};
for(const [x,y]of manifest.chunks){let count=0;for(let col=0;col<6;col++)for(let row=0;row<4;row++)if(chunkKeys.has(x+col*256+':'+(y+row*256)))count++;if(count>dense.count)dense={x,y,count};}

async function client(View,mode){
 let x=0,draws=0,checksum=0;
 const ctx={save(){},restore(){},fillRect(){},translate(){},scale(){},createPattern(){return {};},drawImage(bitmap,px,py,w,h){draws++;checksum+=px+py+w+h;}};
 const host={ctx,width:1280,height:720,unit:32,camera:{zoom:1},overview:mode==='chart',project:()=>({x:-dense.x-100-x,y:-dense.y-80})};
 const view=new View({fetchImpl:async()=>({ok:true,text:async()=>JSON.stringify(drawingManifest)})}),state={map:{coast:{raster:{url:'/coastal-native/thais/manifest.json'}}}};
 view.draw(host,state);await view.loading;view.load=()=>{};
 // Retain only this viewport and its nearest seam, well within the real image budget.
 const retain=(file,bytes)=>{view.cache.set(file,{bitmap:{close(){}},bytes});view.bytes+=bytes;};
 for(const r of view.index.values())if(r.x>=dense.x&&r.x<=dense.x+5*256&&r.y>=dense.y&&r.y<=dense.y+3*256)retain(r.file,256*256*4);
 if(view.overview)retain(view.overview.file,view.overview.pixelWidth*view.overview.pixelHeight*4);
 if(view.water)retain(view.water.file,view.water.pixelWidth*view.water.pixelHeight*4);
 assert.ok(view.bytes<=view.byteBudget);
 let examined=0;const values=view.index.values.bind(view.index),get=view.index.get.bind(view.index);
 view.index.values=function*(){for(const r of values()){examined++;yield r;}};view.index.get=key=>{examined++;return get(key);};
 const samples=[];
 for(let i=0;i<3600;i++){
  x=mode==='pan'?i%240*.2:0;
  const start=performance.now();view.draw(host,state);const elapsed=performance.now()-start;
  if(i===599){draws=checksum=examined=0;}
  if(i>=600)samples.push(elapsed);
 }
 const result={cpuMs:stats(samples),frames:samples.length,examined,draws,checksum,visibilityPlans:view.stats.plans??null};view.dispose();return result;
}

async function server(legacy,location,{ticks=600,warmup=100}={}){
 const world=new FishingExpedition({seed:860,bots:false,forcePrototype:true,coastalMap:profile});world.audio.epoch='map-benchmark';world.join('captain');world.start();
 if(legacy)world.coast.resolve=oldCoast.prototype.resolve;
 if(location==='open-water')Object.assign(world.ships[0],world.coast.waterPoint({x:80,y:80},36));
 if(!world.sternNets.deploy(world.ships[0]))throw Error('Expected a deployed net in open water at the chosen location.');
 const encoder=new SnapshotEncoder(),tick=[],collision=[];let queries=0,wire=0,packets=0,shoreMs=0;
 const nearby=world.coast.nearby.bind(world.coast),collide=world.coast.resolve.bind(world.coast);
 world.coast.nearby=(...args)=>{queries++;return nearby(...args);};world.coast.resolve=()=>{const start=performance.now();collide();shoreMs+=performance.now()-start;};
 const checkpoints=[];
 for(let i=0;i<ticks+warmup;i++){
  if(i===warmup){queries=shoreMs=0;}
  const beforeShore=shoreMs,start=performance.now();world.step(1/30);
  if(i%2===0){const packet=encoder.encode(prepareSnapshot(world.snapshot({immutableMetadata:true})));if(i>=warmup){wire+=Buffer.byteLength(packet.data);packets++;}}
  if(i>=warmup){tick.push(performance.now()-start);collision.push(shoreMs-beforeShore);}
  if(i%60===0)checkpoints.push(digest(world.snapshot()));
  if(i%20===0)await new Promise(r=>setImmediate(r));
 }
 return {tickMs:stats(tick),collisionMs:stats(collision),shoreQueries:queries,averageWireBytes:wire/packets,rawSnapshotBytes:Buffer.byteLength(JSON.stringify(world.snapshot())),rssMiB:process.memoryUsage().rss/1048576,trajectory:digest(checkpoints),creatures:world.creatures.length,net:world.ships[0].sternNet.phase};
}

async function cpuProfile(){
 const session=new Session();session.connect();
 const post=(method,params={})=>new Promise((ok,fail)=>session.post(method,params,(error,result)=>error?fail(error):ok(result)));
 try{
  await post('Profiler.enable');await post('Profiler.setSamplingInterval',{interval:500});await post('Profiler.start');
  await server(false,'harbor',{ticks:600});
  const {profile:cpu}=await post('Profiler.stop'),total=cpu.nodes.reduce((sum,n)=>sum+(n.hitCount??0),0);
  return cpu.nodes.filter(n=>n.hitCount).sort((a,b)=>b.hitCount-a.hitCount).slice(0,15).map(n=>({name:n.callFrame.functionName||'(anonymous)',file:n.callFrame.url.replace(/^.*TibiaWeb\//,''),samples:n.hitCount,selfPercent:100*n.hitCount/total}));
 }finally{session.disconnect();}
}

const report={node:process.version,chunks:manifest.chunks.length,denseViewport:dense,profileBytes:Buffer.byteLength(JSON.stringify(profile)),client:{},server:{},notes:[
 'Client isolates visibility/request bookkeeping and Canvas command submission using mock decoded bitmaps and a no-op drawing context. Excludes actual drawing, network, PNG decode, GPU and full-scene FPS.',
 'Client: 600 warmup and 3000 measured frames, 1280x720, 1:1 native pixels; pan stays mostly inside the same chunk boundaries. Client timing values are the medians of three rounds.',
 'Server: seed 860, one ship, 13 wildlife, deployed net, 100 warmup and 600 measured ticks at dt=1/30. Real delta encoding at 15 Hz. Timings are medians of three alternating-order rounds. RSS is process-wide and includes earlier fixtures.',
 'CPU profiling is a separate sampling run, excluded from reported timings. All work is local; source-derived images remain in ignored assets/.',
]};
for(const mode of ['stationary','pan','chart']){
 const current=[],before=[];
 for(let round=0;round<3;round++)for(const legacy of oldView?(round%2?[false,true]:[true,false]):[false]){
  (legacy?before:current).push(await client(legacy?oldView:NativeCoastView,mode));
 }
 const summarize=runs=>({...runs[0],cpuMs:Object.fromEntries(['p50','p95','p99'].map(key=>[key,stats(runs.map(r=>r.cpuMs[key])).p50]))});
 report.client[mode]={current:summarize(current),...(oldView?{before:summarize(before)}:{})};
 if(oldView)assert.equal(digest(current.map(r=>[r.draws,r.checksum])),digest(before.map(r=>[r.draws,r.checksum])),'Canvas commands must remain identical');
}
for(const location of ['open-water','harbor']){
 const current=[],before=[];
 for(let round=0;round<3;round++)for(const legacy of oldCoast?(round%2?[false,true]:[true,false]):[false]){
  console.log(`Server ${location}: round ${round+1}, ${legacy?'before':'current'}`);(legacy?before:current).push(await server(legacy,location));
 }
 const summarize=runs=>({...runs[0],tickMs:Object.fromEntries(['p50','p95','p99'].map(key=>[key,stats(runs.map(r=>r.tickMs[key])).p50])),collisionMs:Object.fromEntries(['p50','p95','p99'].map(key=>[key,stats(runs.map(r=>r.collisionMs[key])).p50]))});
 report.server[location]={current:summarize(current),...(oldCoast?{before:summarize(before)}:{})};
 if(oldCoast)assert.deepEqual(current.map(r=>r.trajectory),before.map(r=>r.trajectory),'Periodic real-world snapshots must remain identical');
}
report.cpuProfile=await cpuProfile();mkdirSync(output,{recursive:true});writeFileSync(resolve(output,'map-runtime.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
