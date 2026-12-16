import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
import {loadMainland} from '../../naval/mainland.mjs';
import {mintWorldTicket} from '../tickets.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';

const output=resolve(process.env.ALIGNED_CAMERA_REVIEW_DIR??'build/aligned-camera-review');await mkdir(output,{recursive:true});
const directory=resolve(output,'saves-'+Date.now()),app=await createPiratesDev({directory,mainland:loadMainland({enabled:true}),worldEnabled:true}),report={};let browser;
const pause=ms=>new Promise(ok=>setTimeout(ok,ms)),progress=setInterval(()=>console.log('Aligned camera: '+report.phase),15000);
const deadline=setTimeout(()=>{report.timeout=true;void browser?.close();},480000);
try{
 report.phase='entry';const {port}=await app.listen(0),base='http://127.0.0.1:'+port,c=app.world.store.createCharacter('aligned-review',{name:'Camera Mariner',sex:'male'}),secret=await readFile(resolve(directory,'world/local-secret'),'utf8');
 const ticket=mintWorldTicket({account:'aligned-review',scope:'world',characterId:c.id},secret,Math.floor(Date.now()/1000)),entry=await(await fetch(base+'/world/api/enter',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket})})).json();assert(entry.token);
 browser=await reviewBrowser(output,{args:['--disable-component-update','--disk-cache-size=1048576','--disable-gpu-shader-disk-cache']});await browser.navigate(base+'/');
 const wait=expression=>browser.wait(()=>browser.evaluate(expression));
 await wait("Boolean(document.querySelector('.world-login'))");await browser.evaluate(`import('/pirates/modules/world/web/client.mjs').then(m=>m.mountWorld({element:document.body,token:${JSON.stringify(entry.token)},characterId:${JSON.stringify(c.id)},onExit(){},onGames(){}})).then(h=>window.qa=h);true`);
 await wait('Boolean(window.qa&&!qa.renderer.entryLoading&&qa.input.active)');
 const key=async(code,key,held=0)=>{await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key,code,windowsVirtualKeyCode:key===' '?32:key.toUpperCase().charCodeAt(0)});if(held)await pause(held);await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode:key===' '?32:key.toUpperCase().charCodeAt(0)});};
 const mode=async value=>{await wait(`qa.renderer.cameraController.mode===${JSON.stringify(value)}&&!qa.renderer.cameraController.transition&&!qa.renderer.cameraLoading&&qa.input.active`);};
 const held=async name=>{
  await mode('aligned');await pause(1500);
  const result=await browser.evaluate(`(()=>{const r=qa.renderer,v=r.perspective,p=qa.state.self.position,u=r.unit*r.camera.zoom;return {mode:r.cameraController.mode,opacity:r.cameraPose.opacity,mix:r.cameraPose.p45Mix,controls:qa.controls.mode,locked:r.cameraInputLocked,active:r.perspectiveActive,creations:r.perspectiveLifecycle.creations,destination:r.cameraController.nextMode(),projectionError:Math.max(...[{...p},{x:p.x+1,y:p.y-1,z:p.z+2}].map(q=>{const a=v.project(q);return Math.hypot(a.x-(r.width/2+(q.x-r.camera.x-q.z/2)*u),a.y-(r.height*.53+r.camera.offsetY-(q.y-r.camera.y+q.z/2)*u));}))};})()`);
  assert.equal(result.mode,'aligned');assert.equal(result.opacity,1);assert.equal(result.mix,1);assert.equal(result.controls,'p45');assert.equal(result.locked,false);assert(result.active);assert(result.projectionError<1e-5);
  result.actorPixels=await browser.evaluate(`new Promise(ok=>{const r=qa.renderer,v=r.perspective,render=v.render,crew=v.crew;let shown;v.crew=function(...args){crew.apply(this,args);if(shown)for(const m of this.crews.values())m.visible=false;};v.render=function(...args){render.apply(this,args);const gl=this.renderer.getContext(),p=this.project({...qa.state.self.position,z:qa.state.self.position.z+.8}),ratio=this.renderer.getPixelRatio(),size=Math.round(150*ratio),x=Math.max(0,Math.min(gl.drawingBufferWidth-size,Math.round(p.x*ratio-size/2))),y=Math.max(0,Math.min(gl.drawingBufferHeight-size,Math.round((r.height-p.y)*ratio-size/2))),pixels=new Uint8Array(size*size*4);gl.readPixels(x,y,size,size,gl.RGBA,gl.UNSIGNED_BYTE,pixels);if(!shown){shown=pixels;return;}this.render=render;this.crew=crew;let changed=0;for(let i=0;i<pixels.length;i+=4)if(Math.abs(pixels[i]-shown[i])+Math.abs(pixels[i+1]-shown[i+1])+Math.abs(pixels[i+2]-shown[i+2])>20)changed++;ok(changed);};})`);
  assert(result.actorPixels>80,'the held camera must actually draw the player above the floor');await pause(120);await browser.screenshot(name);return result;
 };
 await browser.evaluate('document.activeElement?.blur();qa.renderer.canvas.focus();true');report.phase='initial P45 3D';report.initial=await held('01-initial-p45-3d');
 const world=app.world.world,actor=world.active(c.id),before={...world.point(actor)};await key('KeyD','d',180);await pause(300);report.walkDistance=Math.hypot(world.point(actor).x-before.x,world.point(actor).y-before.y);assert(report.walkDistance>.05,'held view must allow real keyboard walking');assert.equal(await browser.evaluate('qa.renderer.cameraController.mode'),'aligned');
 report.phase='held mouse picking';const click=await browser.evaluate(`(()=>{const r=qa.renderer,p=qa.state.self.position,target={x:p.x+.7,y:p.y,z:p.z},pixel=r.perspective.project(target),hit=qa.controls.picker.surfaceAt(pixel.x,pixel.y),rect=r.canvas.getBoundingClientRect();return {target,hit,x:pixel.x+rect.left,y:pixel.y+rect.top};})()`);assert(click.hit);assert(Math.hypot(click.hit.x-click.target.x,click.hit.y-click.target.y)<.05);report.mouseRay=click;
 const clickBefore={...world.point(actor)};await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:click.x,y:click.y});await browser.send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,clickCount:1,x:click.x,y:click.y});await browser.send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,clickCount:1,x:click.x,y:click.y});await pause(750);report.clickWalkDistance=Math.hypot(world.point(actor).x-clickBefore.x,world.point(actor).y-clickBefore.y);assert(report.clickWalkDistance>.1,'held view must allow click walking');
 await key('KeyC','c');await mode('third');report.phase='held from 3D';await browser.evaluate('qa.renderer.cameraLook(100,35);true');await pause(300);await key('KeyC','c');report.fromThird=await held('02-held-from-third');assert.equal(report.fromThird.destination,'third');
 await key('KeyM','m');await wait('qa.renderer.overview');await key('KeyM','m');await mode('aligned');await key('KeyC','c');await mode('third');await browser.screenshot('03-free-3d');
 report.phase='rapid double C';await key('KeyC','c');await key('KeyC','c');await mode('third');report.finalCreations=await browser.evaluate('qa.renderer.perspectiveLifecycle.creations');assert.equal(report.finalCreations,1);
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);assert.deepEqual(report.errors,[]);report.passed=true;report.phase='complete';
}catch(error){report.error=error.stack;process.exitCode=1;console.error(error.stack);report.client=await browser?.evaluate('window.qa?({mode:qa.renderer.cameraController.mode,pose:qa.renderer.cameraPose,requested:qa.renderer.cameraRequested,failed:qa.renderer.cameraFailed,loading:qa.renderer.cameraLoading,controls:qa.controls.mode,input:qa.input.active,point:qa.state.self.position}):null').catch(()=>null);await browser?.screenshot('failure').catch(()=>{});}
finally{clearTimeout(deadline);clearInterval(progress);await browser?.close();await app.close();await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));}
console.log(JSON.stringify(report));
