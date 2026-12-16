import assert from 'node:assert/strict';
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createFishingServer} from '../server.mjs';
import {FishingExpedition} from '../src/simulation.mjs';
import {speciesById} from '../../naval/src/marine-species.mjs';
import {shipObjects} from '../../naval/src/naval-core.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';
import {OCEAN_EFFECTS} from '../../naval/src/ocean-effects.mjs';

const output=resolve(process.argv[2]??'build/force-prototype-review');await mkdir(output,{recursive:true});
const ropeMotion=process.env.FISHING_ROPE_MOTION==='1';
const app=createFishingServer({development:true,experimentalCameras:true,forcePrototype:true,dataPath:resolve(await mkdtemp(resolve(output,'save-')),'career.sqlite'),expeditionFactory:options=>{
 const w=new FishingExpedition({...options,bots:false,oceanEffects:ropeMotion?{...OCEAN_EFFECTS,vortex:null}:{waves:[],vortex:null}});w.environment.sample=()=>({wind:{x:0,y:0},current:ropeMotion?{x:.4,y:.2}:{x:0,y:0}});return w;
}});
const original=app.server.listeners('request')[0];app.server.removeAllListeners('request');
app.server.on('request',(req,res)=>{
 if(req.url!=='/review'&&req.url!=='/review.mjs')return original(req,res);
 res.setHeader('Content-Type',req.url==='/review'?'text/html':'text/javascript');
 res.end(req.url==='/review'?'<html><meta charset="utf-8"><style>html,body,#game{margin:0;width:100%;height:100%;overflow:hidden}</style><div id="game"></div><script type="module" src="/review.mjs"></script></html>':"import {mountFishing} from '/modules/fishing/src/client.mjs';window.game=await mountFishing({element:document.querySelector('#game')});");
});
let browser;const report={checks:[]};
try{
 const address=await app.listen(0,'127.0.0.1');browser=await reviewBrowser(output,{profileDirectory:process.env.NAVAL_REVIEW_PROFILE});
 const wait=expression=>browser.wait(()=>browser.evaluate(expression));
 const click=async selector=>{await wait(`Boolean(document.querySelector(${JSON.stringify(selector)}))&&!document.querySelector(${JSON.stringify(selector)}).disabled`);await browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);};
 const key=async(key,down=true)=>browser.send('Input.dispatchKeyEvent',{type:down?'keyDown':'keyUp',key,code:'Key'+key.toUpperCase(),windowsVirtualKeyCode:key.toUpperCase().charCodeAt(0)});
 const tap=async k=>{await key(k);await new Promise(r=>setTimeout(r,100));await key(k,false);};
 await browser.navigate(`http://127.0.0.1:${address.port}/review`);await wait("window.game?.state?.phase==='harbor'");
 await click('[data-harbor-content] [data-action=hero]');await click('[data-hero=quartermaster]');await browser.evaluate("document.querySelector('.naval-heroes[open] [data-utility]').value='glasses'");await click('[data-confirm-hero]');await click('[data-action=start]');await wait("game.state.phase==='live'");
 const room=[...app.rooms.values()][0],w=room.match,s=w.ships[0],a=w.crew.find(a=>a.playerId);s.sails.forEach(s=>s.deployment=0);w.krakens.close(w.time);w.leviathans.close(w.creatures);w.creatures=[];
 // Private fixture positions the operator and supplies one exhausted, own-harpooned catch.
 w.releaseActor(a);a.local={...shipObjects(s).find(o=>o.id==='net-port').stand};a.z=shipObjects(s).find(o=>o.id==='net-port').z;app.tick();
 await wait("game.state.crew.find(a=>!a.bot).local.x< -3");await browser.evaluate('game.renderer.canvas.focus()');await tap('e');await wait("game.state.crew.find(a=>!a.bot).stationId==='net-port'");await tap('r');await wait("game.state.ships[0].sternNet.phase==='deployed'");
 const n=s.sternNet,c=w.spawnCreature(speciesById('sea-orca'));Object.assign(c,{x:n.x,y:n.y,z:-1,stamina:0,vx:0,vy:0});w.hookCreature(c,'harpoon-port');await wait("Boolean(game.state.ships[0].sternNet.targetId)");
 assert.equal(await browser.evaluate('game.state.forcePrototype'),true);await browser.screenshot('01-deployed-p45');report.checks.push({utility:a.heroLoadout.itemId,trapped:c.id,net:n.phase});assert.equal(a.heroLoadout.itemId,'glasses');
 if(await browser.evaluate('Boolean(game.renderer.sternNetVisuals)')){
  report.visualStorage=await browser.evaluate('game.renderer.sternNetVisuals.stats');assert.equal(report.visualStorage.nets,1);assert.equal(report.visualStorage.segments,172);
 }
 if(ropeMotion){
  const video=await browser.evaluate(`new Promise((resolve,reject)=>{
   const mime='video/webm;codecs=vp8';if(!globalThis.MediaRecorder?.isTypeSupported(mime)){resolve(null);return;}
   const stream=game.renderer.canvas.captureStream(10),chunks=[],recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:1500000});
   recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};recorder.onerror=e=>{stream.getTracks().forEach(t=>t.stop());reject(Error(e.error?.message??'Recording failed'));};
   recorder.onstop=()=>{stream.getTracks().forEach(t=>t.stop());const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(new Blob(chunks,{type:mime}));};
   recorder.start();setTimeout(()=>recorder.stop(),3000);
  })`);
  if(video){const data=Buffer.from(video.slice(video.indexOf(',')+1),'base64');await writeFile(resolve(output,'net-motion.webm'),data);report.motionVideoBytes=data.length;}
 }
 const rect=await browser.evaluate('(()=>{const r=game.renderer.canvas.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};})()');
 await browser.send('Input.dispatchMouseEvent',{type:'mousePressed',...rect,button:'left',clickCount:1});await wait('game.state.ships[0].sternNet.distance<8');await browser.send('Input.dispatchMouseEvent',{type:'mouseReleased',...rect,button:'left',clickCount:1});
 await tap('c');await wait("game.renderer.cameraPose?.mode==='third'&&game.renderer.cameraPose.opacity===1");await browser.evaluate('game.renderer.cameraController.yaw=-Math.PI/2;game.renderer.cameraController.pitches.third=.25;game.renderer.cameraController.distance=12');await new Promise(r=>setTimeout(r,700));await browser.screenshot('02-deployed-third-person');
 await browser.evaluate(`(async()=>{const THREE=await import('/modules/naval/vendor/three/three.module.min.js');const r=game.renderer,n=game.state.ships[0].sternNet,p={x:n.x-17*Math.cos(n.heading+.3),y:n.y-17*Math.sin(n.heading+.3),z:-5},target={x:n.x,y:n.y,z:-6},matrix=new THREE.Matrix4();matrix.lookAt(new THREE.Vector3(p.x,p.z,-p.y),new THREE.Vector3(target.x,target.z,-target.y),new THREE.Vector3(0,1,0));r.cinematicView={position:p,target,rotation:new THREE.Quaternion().setFromRotationMatrix(matrix),opacity:1};const view=r.perspective,draw=view.cables.bind(view);view.cables=frame=>{draw(frame);if(r.cinematicView&&view.netRopeMesh){view.netRopeMesh.buffer.opacity.fill(1,0,view.netRopeMesh.buffer.count*4);view.netRopeMesh.geometry.attributes.opacity.needsUpdate=true;}};view.water.visible=false;})()`);await new Promise(r=>setTimeout(r,500));await browser.screenshot('02b-underwater-inspection');await browser.evaluate('game.renderer.cinematicView=null;game.renderer.perspective.water.visible=true');
 await tap('c');await wait("game.renderer.cameraPose?.mode==='p45'&&game.renderer.cameraPose.opacity===0");
 await browser.send('Input.dispatchMouseEvent',{type:'mousePressed',...rect,button:'left',clickCount:1});await wait("game.state.creatures.some(c=>c.state==='secured')");await browser.send('Input.dispatchMouseEvent',{type:'mouseReleased',...rect,button:'left',clickCount:1});
 assert.equal(w.cables.filter(t=>t.tow).length,2);assert.equal(n.targetId,null);await browser.screenshot('03-landed-and-reusable');report.checks.push({landed:c.state,attachments:w.cables.length,net:n.phase,haulSeconds:w.time});
 await tap('x');await wait("game.state.ships[0].sternNet.phase==='broken'");await key('r');await wait("game.state.ships[0].sternNet.phase==='stowed'");await key('r',false);assert.equal(c.state,'secured');await browser.screenshot('04-recovered-empty-net');
 s.extraction.left=true;s.extraction.ready=2;const home=s.extraction;Object.assign(home,{x:s.x,y:s.y});s.vx=s.vy=0;await browser.evaluate("game.transport.command('dock',{})");app.tick();await wait("game.state.phase==='finished'&&Boolean(game.state.result?.personal)");const receipt=await browser.evaluate('game.state.result.personal');assert.equal(receipt.chests.length,1);assert.ok(receipt.coins>0);await browser.screenshot('05-results');report.checks.push({recovered:true,receipt});
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);assert.deepEqual(report.errors,[]);
 console.log(JSON.stringify(report,null,2));
}catch(error){report.failure=error.stack;if(browser){report.ui=await browser.evaluate('document.body.textContent.slice(-1800)').catch(()=>null);report.state=await browser.evaluate('window.game&&({phase:game.state.phase,net:game.state.ships[0].sternNet,actor:game.state.crew.find(a=>!a.bot)})').catch(()=>null);await browser.screenshot('failure').catch(()=>{});}throw error;}
finally{await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));await browser?.close();await app.close();}
