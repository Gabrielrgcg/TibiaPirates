import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
import {loadMainland} from '../../naval/mainland.mjs';
import {mintWorldTicket} from '../tickets.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';

const output=resolve(process.env.ACTOR_POSITION_REVIEW_DIR??'build/actor-position-review');await mkdir(output,{recursive:true});
const directory=resolve(output,'saves-'+Date.now()),app=await createPiratesDev({directory,mainland:loadMainland({enabled:true}),worldEnabled:true}),report={};let browser;
const pause=ms=>new Promise(ok=>setTimeout(ok,ms)),progress=setInterval(()=>console.log('Actor position: '+report.phase),15000),deadline=setTimeout(()=>void browser?.close(),480000);
try{
 report.phase='Warrior entry';const {port}=await app.listen(0),base='http://127.0.0.1:'+port,c=app.world.store.createCharacter('actor-position',{name:'Warrior Review',sex:'male'});app.world.store.appearance('actor-position',c.id,{...c.outfit,looktype:134});
 const secret=await readFile(resolve(directory,'world/local-secret'),'utf8'),ticket=mintWorldTicket({account:'actor-position',scope:'world',characterId:c.id},secret,Math.floor(Date.now()/1000)),entry=await(await fetch(base+'/world/api/enter',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket})})).json();assert(entry.token);
 browser=await reviewBrowser(output,{args:['--disable-component-update','--disk-cache-size=1048576','--disable-gpu-shader-disk-cache']});await browser.navigate(base+'/');const wait=expression=>browser.wait(()=>browser.evaluate(expression));await wait("Boolean(document.querySelector('.world-login'))");
 await browser.evaluate(`import('/pirates/modules/world/web/client.mjs').then(m=>m.mountWorld({element:document.body,token:${JSON.stringify(entry.token)},characterId:${JSON.stringify(c.id)},onExit(){},onGames(){}})).then(h=>window.qa=h);true`);await wait('Boolean(window.qa&&!qa.renderer.entryLoading&&qa.input.active)');
 await browser.evaluate(`(()=>{const p=qa.renderer.outfitPainter,render=p.renderSprite;p.renderSprite=function(a,now,v){if(a.id!==qa.renderer.selected)return render.call(this,a,now,v);const clock=this.clock;this.clock=1000;try{const e=render.call(this,{...a,facing:0,moving:false,running:false},1000,v);if(e&&v?.gpuOnly&&window.actorCaptureKey!==e.key){window.actorCaptureKey=e.key;window.actorCapture=v.camera.clone();}return e;}finally{this.clock=clock;}};qa.renderer.setCameraMode('third');return true;})()`);
 await wait("qa.renderer.cameraController.mode==='third'&&qa.renderer.perspectiveActive&&!qa.renderer.cameraLoading&&!qa.renderer.cameraController.transition");await browser.evaluate('const c=qa.renderer.cameraController;c.yaw=1.1;c.pitches.third=.55;c.distance=6;true');await pause(1800);
 const capture=async(name)=>{
  await pause(1000);const result=await browser.evaluate(`(async()=>{
   const T=await import('/pirates/modules/naval/vendor/three/three.module.min.js'),r=qa.renderer,v=r.perspective,e=r.outfitPainter.entries.get(r.selected),rig=e.instance,body=rig.mesh,mesh=v.crews.get(r.selected),foot=qa.state.self.position,origin=new T.Vector3(foot.x,foot.z,-foot.y),points=[];rig.root.updateMatrixWorld(true);body.skeleton.update();mesh.updateMatrixWorld(true);
   const pixel=p=>({x:(p.x+1)*r.width/2,y:(1-p.y)*r.height/2}),count=body.geometry.attributes.position.count,screen=mesh.material.uniforms.screenBillboard?.value>0;
   for(let i=0;i<count;i+=Math.max(1,Math.floor(count/256))){const local=body.getVertexPosition(i,new T.Vector3()).applyMatrix4(body.matrixWorld),uv=local.clone().project(actorCapture);if(Math.abs(uv.x)>.97||Math.abs(uv.y)>.97)continue;const expected=pixel(local.clone().add(origin).project(v.camera));let actual;
    if(screen){const anchor=mesh.material.uniforms.screenFoot.value,extent=mesh.material.uniforms.screenExtent.value,pivot=mesh.material.uniforms.screenPivot.value;actual=pixel(new T.Vector3(anchor.x/anchor.w+((uv.x+1)/2-pivot.x)*extent.x,anchor.y/anchor.w+((uv.y+1)/2-pivot.y)*extent.y,0));}
    else actual=pixel(new T.Vector3(uv.x/2,uv.y/2,0).applyMatrix4(mesh.matrixWorld).project(v.camera));points.push({localY:local.y,expected,actual,error:Math.hypot(expected.x-actual.x,expected.y-actual.y)});
   }
   const head=points.reduce((a,b)=>a.localY>b.localY?a:b),feet=pixel(origin.clone().project(v.camera)),maxError=Math.max(...points.map(p=>p.error)),meanError=points.reduce((n,p)=>n+p.error,0)/points.length;
   window.actorProbe={mode:r.cameraController.mode,looktype:qa.state.self.outfit.looktype,vertices:points.length,maxError,meanError,head,feet,position:foot,screen};return actorProbe;
  })()`);assert.equal(result.looktype,134);assert(result.vertices>100);
  await browser.evaluate(`(()=>{document.querySelector('.actor-position-proof')?.remove();const p=actorProbe,n=document.createElement('div');n.className='actor-position-proof';Object.assign(n.style,{position:'absolute',inset:'0',pointerEvents:'none'});n.innerHTML='<svg width="100%" height="100%" xmlns="http://www.w3.org/2000/svg"><g stroke="#00ffff" fill="none" stroke-width="2"><path d="M'+(p.feet.x-9)+','+p.feet.y+'h18 M'+p.feet.x+','+(p.feet.y-9)+'v18"/><circle cx="'+p.head.expected.x+'" cy="'+p.head.expected.y+'" r="5"/></g><g stroke="#ff694a" fill="none" stroke-width="2"><circle cx="'+p.head.actual.x+'" cy="'+p.head.actual.y+'" r="4"/><path d="M'+p.head.expected.x+','+p.head.expected.y+'L'+p.head.actual.x+','+p.head.actual.y+'"/></g><text x="18" y="32" fill="#ffffff" font-size="17" font-family="sans-serif" stroke="#111" stroke-width=".5">Warrior · '+p.mode+' · maximum model drift '+p.maxError.toFixed(2)+' px</text><text x="18" y="56" fill="#00ffff" font-size="13" font-family="sans-serif">Cyan: true feet/head position · red: displayed head</text></svg>';document.querySelector('.world-viewport').append(n);return true;})()`);await browser.screenshot(name);return result;
 };
 report.third=await capture('01-warrior-3d');report.phase='3D to P45 3D';await browser.evaluate('document.activeElement?.blur();qa.renderer.canvas.focus();true');for(const type of ['keyDown','keyUp'])await browser.send('Input.dispatchKeyEvent',{type,key:'c',code:'KeyC',windowsVirtualKeyCode:67});await wait("qa.renderer.cameraController.mode==='aligned'&&!qa.renderer.cameraController.transition&&qa.input.active");report.aligned=await capture('02-warrior-p45-3d');
 report.positionUnchanged=JSON.stringify(report.third.position)===JSON.stringify(report.aligned.position);assert(report.positionUnchanged);report.misalignmentDetected=report.aligned.maxError>2;
 if(process.env.ACTOR_POSITION_ALLOW_DRIFT!=='1')assert(report.aligned.maxError<.1,'Warrior GPU tile placement must match actual model projection');
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);assert.deepEqual(report.errors,[]);report.passed=true;report.phase='complete';
}catch(error){report.error=error.stack;process.exitCode=1;console.error(error.stack);await browser?.screenshot('failure').catch(()=>{});}
finally{clearInterval(progress);clearTimeout(deadline);await browser?.close();await app.close();await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));}console.log(JSON.stringify(report));
