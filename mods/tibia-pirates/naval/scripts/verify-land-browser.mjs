import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createMainlandPreview} from '../../fishing/scripts/preview-mainland.mjs';
import {reviewBrowser} from './review-browser.mjs';
import {surfaceHeight} from '../src/land-world.mjs';

const output=resolve(process.argv[2]??'build/land-review');await mkdir(output,{recursive:true});
const app=createMainlandPreview(),report={cities:[]};let browser,deadline;
function candidates(world,view,radius=12){
 return world.land.geometry.query(view.x-radius,view.y-radius,view.x+radius,view.y+radius).surfaces.map(s=>{
  const x=Math.max(s.r[0]+.45,Math.min(view.x,s.r[0]+s.r[2]-.45)),y=Math.max(s.r[1]+.45,Math.min(view.y,s.r[1]+s.r[3]-.45));return {x,y,z:surfaceHeight(s.r,x,y),id:s.id,floor:s.r[9]};
 }).filter(p=>world.land.clearance(p)).sort((a,b)=>(a.floor===7?0:1)-(b.floor===7?0:1)||Math.hypot(a.x-view.x,a.y-view.y)-Math.hypot(b.x-view.x,b.y-view.y));
}
try{
 const address=await app.listen(0,'127.0.0.1');browser=await reviewBrowser(output,{profileDirectory:resolve(output,'browser'),args:['--disable-component-update','--disable-gpu-shader-disk-cache','--disk-cache-size=1048576','--disable-features=OptimizationHints,OptimizationGuideModelDownloading']});deadline=setTimeout(()=>void browser.close(),8*60000);
 const wait=expression=>browser.wait(()=>browser.evaluate(expression)),click=selector=>browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
 await browser.navigate(`http://127.0.0.1:${address.port}/`);await wait('window.game?.state?.phase==="harbor"');
 await click('[data-harbor-content] [data-action=hero]');await wait('!!document.querySelector("[data-hero=quartermaster]")');await click('[data-hero=quartermaster]');await click('[data-confirm-hero]');await click('[data-action=start]');await wait('game.state.phase==="live"');
 const world=[...app.rooms.values()][0].match,actor=world.crew.find(a=>!a.bot),cities=JSON.parse(await readFile('assets/map/mainland/waypoints.json'));
 for(const city of cities.filter(c=>process.argv.length<4||process.argv.slice(3).includes(c.id))){
  const point=candidates(world,city.view)[0];assert.ok(point,'walkable floor in '+city.name);
  world.releaseActor(actor);actor.flight=actor.water=null;actor.terrainSupport=point.id;actor.groundSurface={id:point.id,floor:point.floor};world.heroRuntime.sync(actor,point);
  await wait(`game.state.crew.find(a=>a.id===${JSON.stringify(actor.id)})?.terrainSupport===${JSON.stringify(point.id)}`);
  await browser.evaluate("game.renderer.followPlayer();game.renderer.setCameraMode('third')");
  await wait('game.renderer.cameraFailed||game.renderer.perspective?.coast.world.stats.chunks>2');
  assert.equal(await browser.evaluate('Boolean(game.renderer.cameraFailed)'),false);
  await wait('game.renderer.landClient.stats.ready&&game.renderer.landClient.stats.pending===0');
  await browser.evaluate('game.renderer.frameSamples=[]');await wait('game.renderer.frameSamples.length>=60');
  const state=await browser.evaluate('({land:game.renderer.landClient.stats,render:game.renderer.perspective.stats(),point:game.renderer.predictedPlayer?.worldPosition})');assert.equal(state.land.error,null);assert.ok(state.land.bytes<=4*1048576);
  await browser.screenshot(city.id+'-3d');report.cities.push({city:city.name,point,...state});console.log('Land browser: '+city.name+' ready.');
 }
 const door='door:211:316:7',point={x:211.5,y:315.65,z:1.205},support=world.land.support(point);assert.ok(support&&world.land.clearance(point));
 world.releaseActor(actor);actor.flight=actor.water=null;actor.terrainSupport=support.id;actor.groundSurface={id:support.id,floor:7};world.heroRuntime.sync(actor,point);
 await wait('Math.abs(game.state.crew.find(a=>a.id===game.renderer.selected).worldPosition?.x-211.5)<.05');
 await wait('game.renderer.landClient.stats.pending===0');
 await browser.screenshot('door-closed-3d');
 await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key:'e',code:'KeyE',windowsVirtualKeyCode:69});await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key:'e',code:'KeyE',windowsVirtualKeyCode:69});
 await browser.wait(()=>world.land.doors.get(door)===true);await wait(`game.state.landDoors.values.some(([id,open])=>id===${JSON.stringify(door)}&&open)`);
 await browser.screenshot('door-open-3d');report.door={id:door,opened:true,revision:world.land.doorRevision};
 await browser.evaluate("window.landVideoParts=[];window.landVideo=new MediaRecorder(game.renderer.perspective.canvas.captureStream(12),{mimeType:'video/webm;codecs=vp8'});landVideo.ondataavailable=e=>{if(e.data.size)landVideoParts.push(e.data);};landVideo.start(200)");
 const movementStart=world.heroRuntime.point(actor);
 await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key:'w',code:'KeyW',windowsVirtualKeyCode:87});await new Promise(r=>setTimeout(r,1600));await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key:'w',code:'KeyW',windowsVirtualKeyCode:87});
 const movementEnd=world.heroRuntime.point(actor);assert.ok(Math.hypot(movementEnd.x-movementStart.x,movementEnd.y-movementStart.y)>.2);report.movement={start:movementStart,end:movementEnd};
 const video=await browser.evaluate("new Promise(resolve=>{landVideo.onstop=()=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.readAsDataURL(new Blob(landVideoParts,{type:'video/webm'}));};landVideo.stop();})");await writeFile(resolve(output,'land-movement.webm'),Buffer.from(video.split(',')[1],'base64'));
 await browser.evaluate("game.renderer.setCameraMode('p45')");await wait('!game.renderer.perspective');await wait('game.renderer.nativeCoastView.doorRevision===game.state.landDoors.revision');await browser.screenshot('land-p45');
 report.p45=await browser.evaluate('({native:game.renderer.nativeCoastView.stats,land:game.renderer.landClient.stats,doorRevision:game.renderer.nativeCoastView.doorRevision})');assert.equal(report.p45.native.error,null);assert.equal(report.p45.doorRevision,world.land.doorRevision);
 const clickGoal=await browser.evaluate(`(()=>{const r=game.renderer,a=game.state.crew.find(a=>a.id===r.selected),p=a.worldPosition,rect=r.canvas.getBoundingClientRect();for(const [dx,dy]of [[0,-1.5],[1.5,0],[-1.5,0],[0,1.5]]){const q=r.project(p.x+dx,p.y+dy,p.z),hit=r.pickLand(q.x,q.y);if(hit&&Math.hypot(hit.x-p.x,hit.y-p.y)>.6&&Math.hypot(hit.x-p.x-dx,hit.y-p.y-dy)<.15)return {goal:hit,x:rect.left+q.x,y:rect.top+q.y};}return null;})()`);assert.ok(clickGoal,'Visible P45 land destination');
 await browser.send('Input.dispatchMouseEvent',{type:'mousePressed',x:clickGoal.x,y:clickGoal.y,button:'left',clickCount:1,modifiers:8});await browser.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:clickGoal.x,y:clickGoal.y,button:'left',clickCount:1,modifiers:8});
 await browser.wait(()=>{const p=world.heroRuntime.point(actor);return Math.hypot(p.x-clickGoal.goal.x,p.y-clickGoal.goal.y)<.25;});report.route={goal:clickGoal.goal,end:world.heroRuntime.point(actor)};await browser.screenshot('land-p45-route');
 await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key:' ',code:'Space',windowsVirtualKeyCode:32});await browser.wait(()=>Boolean(actor.flight));
 await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key:'m',code:'KeyM',windowsVirtualKeyCode:77});await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key:'m',code:'KeyM',windowsVirtualKeyCode:77});await wait('game.renderer.overview');await browser.wait(()=>!actor.input.jump&&!actor.landDestination);await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key:' ',code:'Space',windowsVirtualKeyCode:32});await browser.wait(()=>!actor.flight);report.chartReleasedJump=true;
 report.resources=await browser.evaluate('({perspectiveReleased:!game.renderer.perspective,stairCutsReleased:!game.renderer.landClient.geometry._stairCuts})');assert.equal(report.resources.perspectiveReleased,true);assert.equal(report.resources.stairCutsReleased,true);
 report.shaderErrors=browser.events.filter(e=>e.method==='Runtime.consoleAPICalled'&&e.params.type==='error').flatMap(e=>e.params.args.map(a=>a.value??a.description??'')).filter(s=>/shader|GL_INVALID|WebGLProgram/i.test(s));assert.deepEqual(report.shaderErrors,[]);
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);assert.deepEqual(report.errors,[]);report.passed=true;
}catch(error){report.failure=error.stack;report.body=await browser?.evaluate('document.body.innerText').catch(()=>null);report.events=browser?.events.filter(e=>e.method==='Runtime.exceptionThrown'||e.method==='Runtime.consoleAPICalled'&&e.params.type==='error');await browser?.screenshot('failure').catch(()=>{});throw error;}
finally{clearTimeout(deadline);await browser?.close();await app.close();await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));}
