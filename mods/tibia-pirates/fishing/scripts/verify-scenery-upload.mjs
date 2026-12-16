import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';

if(!process.env.NAVAL_BROWSER){console.log('SKIP: Set NAVAL_BROWSER for native scenery upload QA.');process.exit(0);}
const output=resolve(process.argv[2]??'build/camera-switch-review/scenery-upload');await mkdir(output,{recursive:true});
const routes=new Map([['/',{type:'text/html',data:Buffer.from('<!doctype html><title>Scenery buffer upload QA</title><body style="background:#25282d;color:white;font:16px sans-serif">')}]]);
for(const [url,path]of [['/naval/vendor/three/three.module.min.js','../../naval/vendor/three/three.module.min.js'],['/naval/vendor/three/three.core.min.js','../../naval/vendor/three/three.core.min.js'],['/fishing/src/scenery-batches.mjs','../src/scenery-batches.mjs']])routes.set(url,{type:'text/javascript',data:await readFile(new URL(path,import.meta.url))});
const app=createServer((req,res)=>{const file=routes.get(req.url);res.writeHead(file?200:404,{'Content-Type':file?.type??'text/plain'});res.end(file?.data??'Not found');});
let browser,deadline;const report={};
try{
 await new Promise(ok=>app.listen(0,'127.0.0.1',ok));browser=await reviewBrowser(output,{args:['--disable-component-update','--disable-gpu-shader-disk-cache','--disk-cache-size=1048576']});deadline=setTimeout(()=>void browser.close(),90000);await browser.navigate('http://127.0.0.1:'+app.address().port+'/');
 report.stages=await browser.evaluate(`(async()=>{
  const T=await import('/naval/vendor/three/three.module.min.js'),{SceneryBatches}=await import('/fishing/src/scenery-batches.mjs');
  const renderer=new T.WebGLRenderer({antialias:false});renderer.setSize(256,256);const scene=new T.Scene();scene.background=new T.Color('#101010');const camera=new T.PerspectiveCamera(45,1,.1,50);camera.position.set(8,0,8);camera.lookAt(8,0,0);
  const batches=new SceneryBatches(scene),red=new T.BoxGeometry(),green=new T.BoxGeometry(1,2,1),blue=new T.BoxGeometry(),material=new T.MeshBasicMaterial({vertexColors:true}),geometries=[red,green,blue];
  for(const [g,color]of [[red,[1,0,0]],[green,[0,1,0]],[blue,[0,0,1]]]){const data=new Float32Array(g.attributes.position.count*3);for(let i=0;i<data.length;i+=3)data.set(color,i);g.setAttribute('color',new T.BufferAttribute(data,3));}
  const group=(id,g)=>({key:String(id),signature:String(id),model:id,page:0,geometry:g,material,items:[{x:id*4,y:0,z:0}]}),target=new T.WebGLRenderTarget(256,256),stages=[];
  const draw=name=>{renderer.setRenderTarget(target);renderer.render(scene,camera);const pixel=new Uint8Array(4);renderer.readRenderTargetPixels(target,128,128,1,1,pixel);renderer.setRenderTarget(null);renderer.render(scene,camera);const label=document.createElement('figure'),copy=document.createElement('canvas');copy.width=copy.height=256;copy.getContext('2d').drawImage(renderer.domElement,0,0);label.style.display='inline-block';label.append(copy,document.createElement('br'),name);document.body.append(label);const mesh=batches.pages.get(0),id=mesh.userData.models.get(2).id;stages.push({name,pixel:[...pixel],range:mesh.getGeometryRangeAt(id),colorVersion:mesh.geometry.attributes.color.version,indexVersion:mesh.geometry.index.version,model:mesh.getGeometryIdAt(mesh.userData.instances.get('2:8:0:0'))});};
  try{batches.update([group(1,red),group(2,green)]);draw('Initial green model');batches.update([group(2,green)]);draw('After red model retires');batches.update([group(2,green),group(3,blue)]);draw('After another model arrives');return stages;}finally{batches.dispose();for(const g of geometries)g.dispose();material.dispose();target.dispose();renderer.dispose();renderer.forceContextLoss();}
 })()`);
 await browser.screenshot('scenery-upload-stages');report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown'||e.method==='Runtime.consoleAPICalled'&&e.params.type==='error').map(e=>e.params);assert.deepEqual(report.errors,[]);
 for(const stage of report.stages)assert(stage.pixel[1]>240&&stage.pixel[0]<10,'green model changed into another model: '+stage.name+' '+stage.pixel);
 report.passed=true;
}catch(error){report.error=error.stack;process.exitCode=1;console.error(error.stack);}
finally{clearTimeout(deadline);await browser?.close();await new Promise(ok=>app.close(ok));await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));}
