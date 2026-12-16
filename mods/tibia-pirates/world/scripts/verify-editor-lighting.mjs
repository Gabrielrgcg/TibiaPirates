import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
import {PlacementProject} from '../../local/placement-project.mjs';
import {loadMainland} from '../../naval/mainland.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';
import {mintWorldTicket} from '../tickets.mjs';
import {fixtureHeight} from '../web/lighting.mjs';

if(!process.env.NAVAL_BROWSER){console.log('SKIP: set NAVAL_BROWSER for the local GPU review.');process.exit(0);}
const output=resolve(process.argv[2]??'build/editor-lighting-review'),directory=join(output,'session-'+Date.now());
await mkdir(directory,{recursive:true});
const project=new PlacementProject({file:join(directory,'placements.json'),backupDirectory:join(directory,'backups')});
const app=await createPiratesDev({directory,mainland:loadMainland({enabled:true,placementSource:()=>project.state()}),editorProject:project,worldEnabled:true});
let browser;
try{
 const {port}=await app.listen(0),base='http://127.0.0.1:'+port;
 app.world.world.land.geometry.placementSource=()=>project.state();
 browser=await reviewBrowser(output,{args:['--disk-cache-size=1048576','--disable-gpu-shader-disk-cache']});
 const js=expression=>browser.evaluate(expression),until=expression=>browser.wait(async()=>{
  try{return await js(expression);}catch(error){if(/context.*destroyed|target navigated|context.*not found/i.test(error.message))return false;throw error;}
 });
 await browser.send('Page.addScriptToEvaluateOnNewDocument',{source:"addEventListener('pirates:world-editor-ready',e=>window.editor=e.detail)"});
 console.log('Opening God editor');
 await browser.navigate(base+'/world-editor#x=219.5&y=364.5&z=1.205');await until('Boolean(window.editor?.world.stats.chunks)');
 const lights=()=>js("document.querySelector('[data-edit-lights]').click();true");
 await lights();
 await until("Boolean(document.querySelector('[data-lights] option[value^=\"light:fixed:\"]'))");
 await js("document.querySelector('[data-find-light]').click();true");
 const fixture=await js("document.querySelector('[data-lights]').value");
 assert.match(fixture,/^light:fixed:/);
 await until("editor.gizmo.visible");
 const point=await js(`(async()=>{
  const {Vector3}=await import('/pirates/modules/naval/vendor/three/three.module.min.js');
  const p=new Vector3().copy(editor.gizmo.position).project(editor.camera),canvas=editor.renderer.domElement,r=canvas.getBoundingClientRect();
  canvas.focus();dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));
  return {x:r.left+(p.x+1)*r.width/2+8,y:r.top+(1-p.y)*r.height/2};
 })()`);
 await browser.send('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});
 await browser.send('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',clickCount:1});
 assert.equal(await js("document.querySelector('[data-lights]').value"),fixture);
 const type=fixture.split(':')[5],model='light:model:'+type;
 const other=await js("Array.from(document.querySelector('[data-lights]').options,o=>o.value).find(k=>k!=="+JSON.stringify(fixture)+"&&k.split(':')[5]==="+JSON.stringify(type)+")");
 assert.ok(other,'Expected a second nearby instance of the same model.');
 const selectLight=key=>js("const menu=document.querySelector('[data-lights]');menu.value="+JSON.stringify(key)+";menu.dispatchEvent(new Event('change'));true");
 const changeField=(name,value)=>js("(()=>{const field=document.querySelector('[data-light="+name+"]');field.value="+Number(value)+";field.dispatchEvent(new Event('change'));return true;})()");
 await changeField('x',Number(fixture.split(':')[2])+.5);
 await changeField('strength',65);
 await js('editor.save().then(()=>true)');
 assert.deepEqual(project.state(true).document.lights[model],{x:.5,y:0,floor:0,height:fixtureHeight(Number(type)),strength:.65});
 await selectLight(other);
 assert.equal(await js("Number(document.querySelector('[data-light=x]').value)"),Number(other.split(':')[2])+.5);
 assert.equal(await js("document.querySelector('[data-light=strength]').value"),'65');
 await js("document.querySelector('[data-undo]').click();true");
 await until("document.querySelector('[data-light=strength]').value==='100'");
 await js("document.querySelector('[data-redo]').click();true");
 await until("document.querySelector('[data-light=strength]').value==='65'");
 await browser.screenshot('god-editor-select-light');
 await js("document.querySelector('[data-reset-light]').click();editor.save().then(()=>true)");assert.equal(project.state(true).document.lights,undefined);
 await js("document.querySelector('[data-add-light]').click();true");
 const id=await js('Object.keys(editor.document.lights)[0]');assert(id);
 await js(`for(const [field,value] of [['x',220],['y',364.5],['height',1.25],['strength',175]]){const i=document.querySelector('[data-light="'+field+'"]');i.value=value;i.dispatchEvent(new Event('change'));}true`);
 await js('editor.save().then(()=>true)');
 const value={x:220,y:364.5,floor:7,height:1.25,strength:1.75};
 assert.deepEqual(project.state(true).document.lights[id],value);
 await js("document.querySelector('[data-undo]').click();true");assert.equal(await js('Object.values(editor.document.lights)[0].strength'),1);
 await js("document.querySelector('[data-redo]').click();editor.save().then(()=>true)");
 console.log('Reopening saved project');await js('editor.dispose();delete window.editor;true');
 await browser.send('Page.reload',{ignoreCache:true});await until('Boolean(window.editor?.world.stats.chunks)');
 await lights();await until("document.querySelector('[data-lights]').options.length>1");
 await js("const l=document.querySelector('[data-lights]');l.value="+JSON.stringify(id)+";l.dispatchEvent(new Event('change'));true");
 assert.equal(await js("document.querySelector('[data-light=strength]').value"),'175');
 await browser.screenshot('god-editor-light');
 console.log('Opening world and entering aligned P45 3D');
 await js('editor.dispose();true');await browser.navigate(base+'/');
 const account='light-review',c=app.world.store.createCharacter(account,{name:'Light Explorer',sex:'male'});
 app.world.store.change(account,c.id,d=>{d.position={x:219.5,y:364.5,z:1.205};});
 const secret=await readFile(join(directory,'world/local-secret'),'utf8'),ticket=mintWorldTicket({account,scope:'world',characterId:c.id},secret,Math.floor(Date.now()/1000));
 const entry=await(await fetch(base+'/world/api/enter',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket})})).json();assert(entry.token);
 await js("window.mount=import('/pirates/modules/world/web/client.mjs').then(m=>m.mountWorld({element:document.body,token:"+JSON.stringify(entry.token)+",characterId:"+JSON.stringify(c.id)+",onExit(){},onGames(){}})).then(h=>window.game=h);true");
 await until('Boolean(window.game?.renderer.landClient.world)');
 console.log('Checking live fixture delivery');
 const row=await js("game.state.fixedLights.find(r=>r[6]==="+JSON.stringify(id)+")");assert.deepEqual(row,[220,364.5,7,1480,1.25,1.75,id]);
 const modelValue={x:.5,y:0,floor:0,height:fixtureHeight(Number(type)),strength:.65};
 await project.save({key:model,light:modelValue,revision:project.state().revision},new Set([model]));
 await until("game.state.fixedLights.filter(r=>r[3]==="+Number(type)+"&&r[6]?.startsWith('light:fixed:')&&r[5]===.65&&r[0]===Number(r[6].split(':')[2])+.5).length>=2");
 assert.deepEqual(await js("game.state.fixedLights.find(r=>r[6]==="+JSON.stringify(id)+")"),row);
 await project.save({key:id,light:{...value,strength:0},revision:project.state().revision},new Set());
 await until("!game.state.fixedLights.some(r=>r[6]==="+JSON.stringify(id)+")");
 await project.save({key:id,light:value,revision:project.state().revision},new Set());
 await until("game.state.fixedLights.some(r=>r[6]==="+JSON.stringify(id)+")");
 await js("document.querySelector('[data-view]').click();true");
 await until("game.renderer.cameraController.mode==='aligned'&&game.renderer.perspective?.camera.userData.p45Mix===1");
 await browser.screenshot('world-aligned');
 // Render a displaced, asymmetric source against a native reference. Moving the 3D eye
 // while holding the native projection exposes any residual camera-facing rotation.
 const probe=await js(`(async()=>{
  const base='/pirates/modules/',T=await import(base+'naval/vendor/three/three.module.min.js');
  const {bindPlantBillboard,plantBillboardGeometry}=await import(base+'fishing/src/plant-billboards.mjs');
  const {p45WorldClip}=await import(base+'fishing/src/camera-projection.mjs');
  const r=game.renderer.perspective.renderer,target=new T.WebGLRenderTarget(128,128),previous=r.getRenderTarget(),scene=new T.Scene();
  const tex=new T.DataTexture(new Uint8Array([255,0,0,255,0,255,0,255,0,0,255,255,255,255,0,255]),2,2);tex.needsUpdate=true;
  const spec={rect:[0,0,2,2],anchor:[.5,0,1],pivot:[2,2],rotation:Math.PI/4,nativeOrigin:[-8,-4]};
  const g=plantBillboardGeometry(spec,{width:2,height:2}),material=bindPlantBillboard(new T.MeshLambertMaterial({map:tex,side:T.DoubleSide}));
  scene.add(new T.AmbientLight(0xffffff,Math.PI));const mesh=new T.InstancedMesh(g,material,1);mesh.setMatrixAt(0,new T.Matrix4().makeTranslation(.25,0,.125));scene.add(mesh);
  const camera=new T.PerspectiveCamera(),clip=p45WorldClip(128,128,512,{x:0,y:0,offsetY:-3.84});
  const pixels=()=>{r.render(scene,camera);const out=new Uint8Array(128*128*4);r.readRenderTargetPixels(target,0,0,128,128,out);return out;};
  const poses=[];r.setRenderTarget(target);camera.userData.p45Mix=1;
  try{for(const x of [-4,4]){camera.position.set(x,3,5);camera.lookAt(0,0,0);camera.updateMatrixWorld();camera.projectionMatrix.multiplyMatrices(clip,camera.matrixWorld);camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();poses.push(pixels());}
   const visible=[...poses[0]].filter((v,i)=>i%4!==3&&v>0).length;
   // Native top left is (64,64) and the 2x2 source covers 32x32 screen pixels.
   const reference=new T.MeshBasicMaterial({map:tex,side:T.DoubleSide}),quad=new T.PlaneGeometry(32/64,32/64),plane=new T.Mesh(quad,reference);
   const ref=new T.Scene();plane.position.set(.25,-.25,0);ref.add(plane);r.render(ref,new T.Camera());
   const native=new Uint8Array(128*128*4);r.readRenderTargetPixels(target,0,0,128,128,native);
   const result={visible,eyeDifferences:poses[0].reduce((n,v,i)=>n+(v!==poses[1][i]),0),nativeDifferences:poses[0].reduce((n,v,i)=>n+(v!==native[i]),0)};
   quad.dispose();reference.dispose();return result;
  }finally{r.setRenderTarget(previous);mesh.dispose();g.dispose();material.dispose();tex.dispose();target.dispose();}
 })()`);
 assert(probe.visible>1024);assert.equal(probe.eyeDifferences,0);assert.equal(probe.nativeDifferences,0);
 await js('game.dispose();true');
 console.log(JSON.stringify({value,probe}));await writeFile(join(output,'lighting-report.json'),JSON.stringify({value,probe},null,2));
}finally{await browser?.close();await app.close();}
