import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
import {loadMainland} from '../../naval/mainland.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';
import {mintWorldTicket} from '../../world/tickets.mjs';

if(!process.env.NAVAL_BROWSER){console.log('SKIP: Set NAVAL_BROWSER to an installed Chromium executable.');process.exit(0);}
const output=resolve(process.argv[2]??'build/plant-billboards/native'),pack=resolve(process.argv[3]??'assets/map/mainland'),directory=resolve(output,'saves-'+Date.now());await mkdir(output,{recursive:true});
const sceneryOnly=process.argv.includes('--scenery-only'),app=await createPiratesDev({directory,mainland:loadMainland({enabled:true,directory:pack}),worldAtlasDirectory:pack,worldEnabled:!sceneryOnly}),report={samples:[]};let browser,deadline,progress;
const original=app.server.listeners('request')[0];app.server.removeAllListeners('request');app.server.on('request',(req,res)=>{
 if(req.url!=='/__plant-review')return original(req,res);
 res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end(`<!doctype html><meta charset=utf-8><link rel=icon href=data:,><style>body{margin:0;background:#99a7a0}aside{position:fixed;top:12px;left:16px;font:18px system-ui;color:white;text-shadow:1px 1px black}</style><aside id=label>Native plant comparison</aside><script type=module>
import * as T from '/pirates/modules/naval/vendor/three/three.module.min.js';
import {WorldSceneryView} from '/pirates/modules/fishing/src/world-scenery-view.mjs';
import {bindLandCutaway,LandScene} from '/pirates/modules/naval/src/land-scene.mjs';
import {CameraOcclusion,bindCameraOcclusion} from '/pirates/modules/fishing/src/camera-occlusion.mjs';
const root='/pirates/coastal-native/mainland/',manifest=await(await fetch(root+'manifest.json')).json(),full=await(await fetch(root+manifest.scenery.filename+'?v='+manifest.scenery.revision)).json();
const renderer=new T.WebGLRenderer({antialias:false,preserveDrawingBuffer:true});renderer.setSize(innerWidth,innerHeight);renderer.setPixelRatio(1);document.body.append(renderer.domElement);renderer.setClearColor(0x99a7a0);
const scene=new T.Scene(),camera=new T.PerspectiveCamera(40,innerWidth/innerHeight,.1,80);scene.fog=new T.Fog(0x99a7a0,17.5,30);scene.add(new T.HemisphereLight(0xe5eefc,0x747b85,2));const sun=new T.DirectionalLight(0xffefd7,2.4);sun.position.set(-12,22,8);scene.add(sun);
const ground=new T.Mesh(new T.PlaneGeometry(50,50),new T.MeshLambertMaterial({color:0x5c7550}));ground.rotation.x=-Math.PI/2;ground.position.set(6,1.204,6);scene.add(ground);
const land=new LandScene(scene),occlusion=new CameraOcclusion();occlusion.update(new T.Vector3(),new T.Vector3(),false);let view,fixture,placements;
window.review={renderer,scene,camera,async setup(billboards,batching){
view?.dispose();fixture=structuredClone(full);fixture.origin={x:0,y:0};delete fixture.heights;fixture.models=fixture.models.filter(m=>[2767,2742,2780,2774].includes(m.id));if(fixture.models.length!==4)throw Error('Missing representative plants');if(!billboards)for(const m of fixture.models)delete m.billboard;
placements=new Uint8Array(32);const p=new DataView(placements.buffer);for(let i=0;i<4;i++){p.setUint16(i*8,3+i%2*5,true);p.setUint16(i*8+2,3+Math.floor(i/2)*5,true);p.setUint16(i*8+4,i,true);p.setUint8(i*8+6,7);}fixture.sectors=[[0,0,0,32,4]];
const text=new TextEncoder().encode(JSON.stringify(fixture)),descriptor=structuredClone(manifest.scenery);descriptor.files.find(f=>f.filename==='scenery/index.json').bytes=text.length;descriptor.files.find(f=>f.filename==='scenery/placements.bin').bytes=32;
const fetchImpl=async(url,options)=>url.includes('scenery/index.json')?new Response(text):url.includes('scenery/placements.bin')?new Response(placements,{status:206}):fetch(url,options);
view=new WorldSceneryView(scene,{fetchImpl});view.batching=batching;view.floorVisibility={floor:7,range:[7,7]};view.source(root+'manifest.json',descriptor);await view.loading;this.view=view;this.billboards=billboards;this.batching=batching;
},pose(yaw,pitch){camera.position.set(6+12*Math.sin(yaw)*Math.cos(pitch),1.6+12*Math.sin(pitch),6+12*Math.cos(yaw)*Math.cos(pitch));camera.lookAt(6,1.6,6);camera.updateMatrixWorld();document.querySelector('#label').textContent=(this.billboards?'Upright sprite billboards':'Original 3D models')+' · '+(this.batching?'page batches':'instances')+' · yaw '+Math.round(yaw*180/Math.PI)+'°';},release(){view.dispose();land.dispose();ground.geometry.dispose();ground.material.dispose();renderer.dispose();return view.stats;}};
review.pose(0,.35);await review.setup(true,true);function draw(){requestAnimationFrame(draw);view.update(new T.Vector3(6,2,6));for(const p of view.pages.values())for(const m of [p.material,p.plantMaterial]){bindLandCutaway(m,land.uniform,{clipCeiling:true});bindCameraOcclusion(m,occlusion.uniforms);}renderer.render(scene,camera);}draw();
</script>`);
});
const pause=ms=>new Promise(ok=>setTimeout(ok,ms));
try{
 const {port}=await app.listen(0),base='http://127.0.0.1:'+port;browser=await reviewBrowser(output,{args:['--disable-component-update','--disable-gpu-shader-disk-cache','--disk-cache-size=1048576']});await browser.send('Network.enable');deadline=setTimeout(()=>void browser.close(),8*60000);progress=setInterval(()=>console.log(report.phase??'opening'),15000);
 const wait=async expression=>{for(let i=0;i<300;i++){if(await browser.evaluate(expression))return;await pause(150);}throw Error('Timed out: '+expression);};
 report.phase='actual sprites and GPU batch paths';await browser.navigate(base+'/__plant-review');await wait('window.review?.view?.stats.instances===4&&review.view.pending===0');
 for(const batching of [true,false])for(const billboards of [false,true]){
  await browser.evaluate(`review.setup(${billboards},${batching})`);await wait('review.view.stats.instances===4&&review.view.pending===0');
  const builds=await browser.evaluate('review.view.pageBatches?.builds??0');
  for(const yaw of [0,Math.PI/2,Math.PI,Math.PI*1.5])for(const pitch of [.35,.9]){
   await browser.evaluate(`review.pose(${yaw},${pitch})`);await pause(120);const sample=await browser.evaluate('({stats:review.view.stats,builds:review.view.pageBatches?.builds??0,draws:review.renderer.info.render.calls,triangles:review.renderer.info.render.triangles,error:review.renderer.getContext().getError()})');assert.equal(sample.stats.error,null);assert.equal(sample.error,0);assert.equal(sample.builds,builds);assert(sample.triangles>0);report.samples.push({batching,billboards,yaw,pitch,...sample});
   if(batching)await browser.screenshot((billboards?'after':'before')+'-yaw-'+Math.round(yaw*180/Math.PI)+'-pitch-'+pitch);
  }
 }
 const released=await browser.evaluate('review.release()');assert.equal(released.bytes,0);assert.equal(released.textureBytes,0);assert.equal(released.batchBytes,0);report.released=released;
 if(!sceneryOnly){
 report.phase='World P45 to native 3D and release';const account='plant-review',character=app.world.store.createCharacter(account,{name:'Plant Explorer',sex:'male'}),p={x:219.5,y:364.5,z:1.205};app.world.store.change(account,character.id,d=>{d.position=p;});const secret=await readFile(resolve(directory,'world/local-secret'),'utf8'),ticket=mintWorldTicket({account,scope:'world',characterId:character.id},secret,Math.floor(Date.now()/1000)),entry=await(await fetch(base+'/world/api/enter',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket})})).json();assert(entry.token);
 await browser.navigate(base+'/');await wait("Boolean(document.querySelector('.world-login'))");await browser.evaluate(`localStorage.setItem('pirates.world.camera','p45');window.qaPromise=import('/pirates/modules/world/web/client.mjs').then(m=>m.mountWorld({element:document.body,token:${JSON.stringify(entry.token)},characterId:${JSON.stringify(character.id)},onExit(){},onGames(){}})).then(h=>window.qa=h);true`);await wait('Boolean(window.qa?.renderer.landClient.world)');await pause(1200);
 await browser.evaluate("qa.renderer.setCameraMode('third')");await wait('qa.renderer.cameraFailed||qa.renderer.perspectiveActive&&!qa.renderer.cameraLoading&&!qa.renderer.cameraController.transition');assert.equal(await browser.evaluate('qa.renderer.cameraFailed'),false);
 await wait('qa.renderer.perspective.coast.world.scenery.chunks.some(m=>m.material.userData.plantBillboard)');await pause(500);report.world=await browser.evaluate('({stats:qa.renderer.perspective.coast.world.scenery.stats,draws:qa.renderer.perspective.renderer.info.render.calls})');assert.equal(report.world.stats.error,null);await browser.screenshot('world-plants');
 await browser.evaluate("window.retired=qa.renderer.perspective;qa.renderer.setCameraMode('p45')");await wait('retired.disposed');report.worldReleased=await browser.evaluate('retired.coast.world.scenery.stats');assert.equal(report.worldReleased.bytes,0);assert.equal(report.worldReleased.textureBytes,0);
 }else report.worldSkipped='Scenery-only verification requested.';
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown'||e.method==='Runtime.consoleAPICalled'&&e.params.type==='error').map(e=>e.params);report.failedResources=browser.events.filter(e=>e.method==='Network.responseReceived'&&e.params.response.status>=400).map(e=>e.params.response.url);assert.deepEqual(report.errors,[]);assert.deepEqual(report.failedResources,[]);report.passed=true;console.log('Native plant billboards passed: '+report.samples.length+' poses, both batch paths, release'+(sceneryOnly?'':', World entry')+'.');
}catch(error){report.error=error.stack;process.exitCode=1;console.error(error.stack);await browser?.screenshot('failure').catch(()=>{});}
finally{clearTimeout(deadline);clearInterval(progress);await browser?.close();await app.close();await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));}
