import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createShipWarsServer} from '../server.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const output=resolve(process.argv[2]??'build/test-results/naval-outline');await mkdir(output,{recursive:true});
const app=createShipWarsServer(),browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})}),errors=[];
try{
 const address=await app.listen(0),page=await browser.newPage({viewport:{width:900,height:380}});
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.route('**/__outline',route=>route.fulfill({contentType:'text/html',body:'<style>body{background:#102b34;color:white;font:14px system-ui;display:flex;gap:16px}canvas{display:block}</style>'}));
 await page.goto(`http://127.0.0.1:${address.port}/__outline`);
 const {evidence,nativeWater}=await page.evaluate(async()=>{
  const THREE=await import('/vendor/three/three.module.min.js'),{PixelOutline}=await import('/fishing/src/pixel-outline.mjs');
  const results=[];
  for(const distance of [10,45,80]){
   const panel=document.createElement('section');panel.innerHTML=`<p>${distance} m · waterline at centre</p>`;document.body.append(panel);
   const renderer=new THREE.WebGLRenderer({antialias:false,preserveDrawingBuffer:true});renderer.setSize(256,256);panel.append(renderer.domElement);
   const uniforms={uSeaTime:{value:0},uWaveCount:{value:0},uWaves:{value:Array.from({length:6},()=>new THREE.Vector4())},uVortex:{value:new THREE.Vector4()},uVortexDepth:{value:0}};
   const outline=new PixelOutline(renderer,uniforms),scene=new THREE.Scene();scene.background=new THREE.Color('#4896ad');
   const camera=new THREE.PerspectiveCamera(20,1,.025,250);camera.position.z=distance;camera.lookAt(0,0,0);camera.updateMatrixWorld();
   const geometry=new THREE.BoxGeometry(2,2,2),material=new THREE.MeshBasicMaterial({color:'#f3af68'}),mesh=new THREE.InstancedMesh(geometry,material,1);mesh.setMatrixAt(0,new THREE.Matrix4());scene.add(mesh);
   const batches=new Map([['Cube',{mesh,capacity:1,owners:[{type:'terrain'}]}]]);
   const read=()=>{const pixels=new Uint8Array(256*256*4);renderer.readRenderTargetPixels(outline.mask,0,0,256,256,pixels);return pixels;};
   outline.render(scene,camera,batches);let pixels=read(),above=0,below=0,count=0;
   for(let y=0;y<256;y++)for(let x=0;x<256;x++){const i=(y*256+x)*4;if(pixels[i]>.5){count++;if(y>=128)above=Math.max(above,pixels[i+1]);else below=Math.max(below,pixels[i+1]);}}
   if(!count)throw Error('Fixture did not cover any pixels');
   const sample=(p,x,y)=>p[(y*256+x)*4+1];
   let waves=false,vortex=false;
   if(distance===10){
    uniforms.uWaveCount.value=1;uniforms.uWaves.value[0].set(.5,.05,0,1);uniforms.uSeaTime.value=-Math.PI/(2*.05);
    outline.render(scene,camera,batches);pixels=read();waves=sample(pixels,128,132)===0;
    uniforms.uWaveCount.value=0;uniforms.uVortex.value.set(0,0,5,1);uniforms.uVortexDepth.value=1;
    outline.render(scene,camera,batches);pixels=read();vortex=sample(pixels,128,120)>0;
    uniforms.uVortexDepth.value=0;outline.render(scene,camera,batches);
   }
   results.push({distance,above,below,count,waves,vortex});
   const preview=document.createElement('img');preview.src=renderer.domElement.toDataURL('image/png');panel.replaceChild(preview,renderer.domElement);
   // Freeze the review image before releasing the GPU context.
   outline.dispose();geometry.dispose();material.dispose();renderer.dispose();renderer.forceContextLoss();
  }
  const {WaterBodyRenderer}=await import('/src/water-body-renderer.mjs'),{navalOutlineRaster}=await import('/src/naval-outline.mjs');
  const water=new WaterBodyRenderer(),pixels=new Uint8ClampedArray(5*5*4),depths=new Float32Array(25).fill(1);
  for(let y=1;y<4;y++)for(let x=1;x<4;x++)pixels.set([160,80,40,255],(y*5+x)*4);
  const compiled={camera:{du:[1,0,0],dv:[0,1,0],w:[0,0,1]},model:{options:{x:0,y:0,scale:1}}};
  const raster=navalOutlineRaster({pixels,depths,width:5,height:5},compiled);
  water.capture('frame',{...raster,key:'frame',slots:['rock']});
  const nativeWater=[];
  for(const [z,outlineFade,layer]of [[-2,1,0],[2,1,1],[2,0,1]]){
   const body={id:'rock',z,outlineFade,x:0,y:0,scale:1,worldScale:1,opacity:1,plane:{height:0,dx:0,dy:0}};
   water.prepare([body],null,nativeWater.length,new Set(['rock']));
   if(!water.stats().gpu)throw Error('Native water GPU compositor failed to initialize');
   const tile=water.tiles.get('rock:'+layer),gl=water.gpu.gl,read=new Uint8Array(tile.width*tile.height*4);
   gl.readPixels(tile.x,water.gpu.canvas.height-tile.y-tile.height,tile.width,tile.height,gl.RGBA,gl.UNSIGNED_BYTE,read);
   nativeWater.push({z,outlineFade,contourAlpha:read[3],bodyAlpha:read[(2*tile.width+2)*4+3]});
  }
  water.dispose();return {evidence:results,nativeWater};
 });
 assert.equal(evidence[0].above,255);assert.equal(evidence[0].below,0);
 assert.ok(evidence[1].above>90&&evidence[1].above<170);assert.equal(evidence[1].below,0);
 assert.equal(evidence[2].above,0);assert.equal(evidence[2].below,0);
 assert.equal(evidence[0].waves,true);assert.equal(evidence[0].vortex,true);
 assert.equal(nativeWater[0].contourAlpha,0);assert.ok(nativeWater[0].bodyAlpha>0);
 assert.equal(nativeWater[1].contourAlpha,255);assert.equal(nativeWater[2].contourAlpha,0);assert.equal(nativeWater[2].bodyAlpha,255);
 await page.screenshot({path:resolve(output,'outline-distance-water.jpg'),type:'jpeg',quality:90});assert.deepEqual(errors,[]);
 await writeFile(resolve(output,'report.json'),JSON.stringify({evidence,nativeWater,errors},null,2));console.log(JSON.stringify({evidence,nativeWater,errors,output}));
}finally{await browser.close();await app.close();}
