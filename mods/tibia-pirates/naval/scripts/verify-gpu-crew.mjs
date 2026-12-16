import http from 'node:http';
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {reviewBrowser} from './review-browser.mjs';

const folder=resolve(process.argv[2]??'build/gpu-crew/pixels'),root=resolve('mods/tibia-pirates');await mkdir(folder,{recursive:true});
const server=http.createServer(async(req,res)=>{try{
 const path=new URL(req.url,'http://localhost').pathname;
 if(path==='/previous-heroes.mjs'){res.setHeader('Content-Type','text/javascript');return res.end((await readFile(resolve(process.env.BOSS_REFERENCE??'build/gpu-crew/reference','fishing/src/perspective-heroes.mjs'),'utf8')).replaceAll('../../naval/','/naval/'));}
 if(path==='/'){res.setHeader('Content-Type','text/html');return res.end(`<!doctype html><script type="module">
 import * as T from '/naval/vendor/three/three.module.min.js';import {GpuCrewAtlas} from '/naval/src/gpu-crew-atlas.mjs';import {nativeOuterOutline} from '/naval/src/native-outline.mjs';
 const {createHeroSurface,disposeHeroSurface}=await import('/fishing/src/perspective-heroes.mjs'),{createHeroSurface:createPreviousSurface,disposeHeroSurface:disposePreviousSurface}=await import('/previous-heroes.mjs');
 const renderer=new T.WebGLRenderer({antialias:false});renderer.setSize(64,64);document.body.append(renderer.domElement);let seed=860;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};const rows=[];
 try{for(const size of [8,16,32,128,192]){
  const atlas=new GpuCrewAtlas(renderer,size);atlas.begin(['a','b','c','d']);const regions=['a','b','c','d'].map(id=>atlas.region(id));
  const width=atlas.target.width,raw=new Uint8Array(width*width*4),expected=new Uint8Array(raw.length);
  for(let trial=0;trial<8;trial++){
   for(let n=0;n<regions.length;n++){const r=regions[n],tile=new Uint8ClampedArray(size*size*4);
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){const i=(y*size+x)*4;tile.set([Math.floor(random()*256),31+x%100,53+y%100,0],i);
     const solid=trial<2?((x===2||x===size-3||y===2||y===size-3)&&x>=2&&x<size-2&&y>=2&&y<size-2)||(x===size/2&&y===size/2):trial===2?(x+y)%2===0:trial===3?x===0||y===0||x===size-1||y===size-1:random()<.4;
     if(solid)tile[i+3]=trial===7?64:255;
    }
    const outlined=nativeOuterOutline(tile,size,size);for(let y=0;y<size;y++){raw.set(tile.subarray(y*size*4,(y+1)*size*4),((r.y+y)*width+r.x)*4);expected.set(outlined.subarray(y*size*4,(y+1)*size*4),((r.y+y)*width+r.x)*4);}atlas.changed(r);
   }
   const source=new T.DataTexture(raw,width,width,T.RGBAFormat);source.colorSpace=T.SRGBColorSpace;source.needsUpdate=true;renderer.initRenderTarget(atlas.target);renderer.copyTextureToTexture(source,atlas.target.texture);source.dispose();
   const at=performance.now();atlas.flush();const actual=new Uint8Array(raw.length);renderer.readRenderTargetPixels(atlas.outlined,0,0,width,width,actual);
   let differences=0;for(let i=0;i<actual.length;i++)if(actual[i]!==expected[i])differences++;rows.push({size,trial,differences,completionMs:performance.now()-at});if(differences)throw Error(JSON.stringify(rows.at(-1)));
   // An update to another actor cannot erase an unchanged tile's exterior outline.
   atlas.changed(regions[1]);atlas.flush();const next=new Uint8Array(raw.length);renderer.readRenderTargetPixels(atlas.outlined,0,0,width,width,next);for(let i=0;i<next.length;i++)if(next[i]!==actual[i])throw Error('Unchanged atlas tile was modified');
  }
  atlas.dispose();
 }
 const {loadHeroAppearances}=await import('/naval/src/hero-appearance.mjs'),{HEROES}=await import('/naval/src/heroes.mjs'),{enemyById}=await import('/naval/src/ghost-crew.mjs');
 const painter=await loadHeroAppearances({enemies:true}),atlas=new GpuCrewAtlas(renderer,192),actors=HEROES.map(h=>({id:h.id,heroId:h.id,bot:Boolean(enemyById(h.id)),enemyType:enemyById(h.id)?.id,facing:0,itemSlot:1}));atlas.begin(actors.map(a=>a.id));
 const camera=new T.PerspectiveCamera(70,1,.025,250);await painter.warmupPrograms(renderer,camera,atlas.target);await atlas.warmup();
 for(let pose=0;pose<6;pose++){
  painter.beginFrame(actors,pose*200,'test');atlas.begin(actors.map(a=>a.id));const width=atlas.target.width;
  for(const [n,actor]of actors.entries()){
   actor.facing=pose*Math.PI/4;actor.moving=pose>0;actor.running=pose===3;actor.itemSlot=pose%3+1;
   const foot={x:0,y:0,z:n%2?4:.85};camera.position.set(2,foot.z+2,5);camera.lookAt(0,foot.z+1,0);camera.updateMatrixWorld();
   painter.perspectiveTile(actor,pose*200,camera,foot,1024,1024,()=>({renderer,target:atlas.target,region:atlas.region(actor.id),changed:r=>atlas.changed(r)}));
  }
  const at=performance.now();atlas.flush();const raw=new Uint8Array(width*width*4),actual=new Uint8Array(raw.length);renderer.readRenderTargetPixels(atlas.target,0,0,width,width,raw);renderer.readRenderTargetPixels(atlas.outlined,0,0,width,width,actual);let differences=0;
  for(const actor of actors){const r=atlas.region(actor.id),tile=new Uint8ClampedArray(192*192*4);for(let y=0;y<192;y++)tile.set(raw.subarray(((r.y+y)*width+r.x)*4,((r.y+y)*width+r.x+192)*4),y*192*4);const expected=nativeOuterOutline(tile,192,192);for(let y=0;y<192;y++)for(let x=0;x<192*4;x++)if(expected[y*192*4+x]!==actual[((r.y+y)*width+r.x)*4+x])differences++;}
  const viewTarget=new T.WebGLRenderTarget(256,256),viewScene=new T.Scene(),viewCamera=new T.PerspectiveCamera(70,1,.025,250);viewCamera.position.z=5;viewCamera.updateMatrixWorld();
  const blocker=new T.Mesh(new T.BoxGeometry(.4,1,1),new T.MeshBasicMaterial({color:0x246899}));blocker.position.set(.1,-.1,.15);viewScene.add(blocker);let surfaceDifferences=0;
  for(const actor of actors){const region=atlas.region(actor.id),tile=new Uint8ClampedArray(192*192*4);for(let y=0;y<192;y++)tile.set(raw.subarray(((region.y+y)*width+region.x)*4,((region.y+y)*width+region.x+192)*4),y*192*4);
   const texture=new T.DataTexture(nativeOuterOutline(tile,192,192),192,192,T.RGBAFormat);texture.colorSpace=T.SRGBColorSpace;texture.needsUpdate=true;
   const previous=createPreviousSurface(undefined,{target:atlas.target,region}),next=createHeroSurface(undefined,{target:atlas.target,region,colorTexture:atlas.colorTexture});previous.material.uniforms.colorMap.value=texture;
   const images=[];for(const mesh of [previous,next]){mesh.scale.set(3,3,1);viewScene.add(mesh);renderer.setRenderTarget(viewTarget);renderer.setClearColor(0x172531,1);renderer.clear();renderer.render(viewScene,viewCamera);const pixels=new Uint8Array(256*256*4);renderer.readRenderTargetPixels(viewTarget,0,0,256,256,pixels);images.push(pixels);mesh.removeFromParent();}
   for(let i=0;i<images[0].length;i++)if(images[0][i]!==images[1][i])surfaceDifferences++;disposePreviousSurface(previous);disposeHeroSurface(next);texture.dispose();
  }
  renderer.setRenderTarget(null);blocker.geometry.dispose();blocker.material.dispose();viewTarget.dispose();if(surfaceDifferences)throw Error('Perspective surface RGBA differences: '+surfaceDifferences);
  rows.push({rigs:actors.length,pose,differences,surfaceDifferences,completionAndValidationMs:performance.now()-at,cpuImages:[...painter.entries.values()].filter(e=>e.image).length,pixelUploadBytes:painter.pixelUploadBytes??0});if(differences)throw Error(JSON.stringify(rows.at(-1)));
 }
 atlas.dispose();painter.dispose();
 const {RigidEquipment}=await import('/naval/src/rigid-equipment.mjs'),equipment=new RigidEquipment(renderer),reference=new RigidEquipment(renderer);let syncReads=0,asyncReads=0;
 for(const model of [equipment,reference])await Promise.all(['pirate-heavy-mortar','pirate-mortar-cannonball'].map(name=>model.prepare(name)));
 const sync=renderer.readRenderTargetPixels.bind(renderer),async=renderer.readRenderTargetPixelsAsync.bind(renderer);renderer.readRenderTargetPixels=(...args)=>{syncReads++;return sync(...args);};renderer.readRenderTargetPixelsAsync=(...args)=>{asyncReads++;return async(...args);};
 for(let pose=0;pose<6;pose++){const requests=['pirate-heavy-mortar','pirate-mortar-cannonball'].map((name,i)=>({id:name,name,heading:pose*.31+i,pitch:pose*.12}));equipment.prepareP45(requests);if(equipment.readback.pendingRead)await equipment.readback.pendingRead;equipment.prepareP45(requests);const actualSync=syncReads,actualAsync=asyncReads;let differences=0;
  for(const r of requests){const actual=equipment.frameImages.get(equipment.frameKey(r.id,equipment.imageKey(r.name,r.heading,r.pitch))).getContext('2d').getImageData(0,0,128,128).data,expected=reference.raster(r.name,r.heading,r.pitch).getContext('2d').getImageData(0,0,128,128).data;for(let i=0;i<actual.length;i++)if(actual[i]!==expected[i])differences++;}
  syncReads=actualSync;rows.push({equipmentPose:pose,differences,syncReads:actualSync,asyncReads:actualAsync});if(differences||syncReads!==1||asyncReads!==pose)throw Error(JSON.stringify(rows.at(-1)));
 }
 equipment.dispose();reference.dispose();window.result={passed:true,rows};}catch(error){window.result={passed:false,message:error.stack,rows};}finally{renderer.dispose();renderer.forceContextLoss();}
 </script>`);}
 const file=resolve(root,decodeURIComponent(path).slice(1));if(!file.startsWith(root+sep)){res.writeHead(403);return res.end();}res.setHeader('Content-Type',{'.mjs':'text/javascript','.js':'text/javascript','.json':'application/json'}[extname(file)]??'application/octet-stream');res.end(await readFile(file));
}catch(error){res.writeHead(500);res.end(error.stack);}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await reviewBrowser(folder,{profileDirectory:process.env.BOSS_PROFILE,args:['--disk-cache-size=1048576','--disable-gpu-shader-disk-cache']});
try{await browser.navigate('http://127.0.0.1:'+server.address().port);await browser.wait(()=>browser.evaluate('Boolean(window.result)'));const result=await browser.evaluate('result');await writeFile(resolve(folder,'pixels.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));assert.equal(result.passed,true,result.message);}finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
