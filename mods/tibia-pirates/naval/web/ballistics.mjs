import {ShipWarsMatch,objectById} from '../src/simulation.mjs';
import {ShipWarsRenderer,loadShipModels} from '../src/renderer.mjs';
import {loadHeroAppearances} from '../src/hero-appearance.mjs';
import {aimWeapon} from '../src/weapon-ballistics.mjs';
import {emitWaterSplash} from '../src/water-splash.mjs';
const q=s=>document.querySelector(s),renderer=new ShipWarsRenderer(q('#ocean'),await loadShipModels(),{outfitPainter:await loadHeroAppearances(),zoomLimits:{minimum:.3,maximum:1.5},cameraDeckOffset:0});
await renderer.enableCameras(message=>q('#status').textContent=message);
let match,actor,paused=false,last=performance.now(),drawn=0,pointer,drag=null;
function reset(){
 match=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}});
 for(const [i,s]of match.ships.entries()){Object.assign(s,{x:130,y:i?70:100,heading:0,throttle:0,vx:0,vy:0});s.sails.forEach(s=>s.deployment=0);}
 match.environment.sample=()=>({wind:{x:0,y:0},current:{x:0,y:0}});actor=match.join('ballistics-review',{team:'azure'});match.crew=[actor];pointer={x:130,y:78,z:0};
 renderer.snapshots.reset();renderer.cameraReady=false;renderer.zoom=.65;renderer.pan={x:0,y:0};selectWeapon();
}
function selectWeapon(){const s=match.ships[0],w=q('#weapon').value==='harpoon'?s.harpoons[0]:s.cannons[0];match.releaseActor(actor);actor.local={...objectById(w.id,s).stand};match.interact(actor.id,w.id);return w;}
const weapon=()=>[...match.ships[0].cannons,...match.ships[0].harpoons].find(w=>w.id===actor.stationId);
function aim(){renderer.localAim=pointer;const input={aimX:pointer.x,aimY:pointer.y,aimZ:pointer.z};actor.input={...actor.input,...input};return aimWeapon(match,match.ships[0],weapon(),q('#weapon').value,input);}
function fire(){aim();const w=weapon();w.loaded=true;if(q('#weapon').value==='harpoon')match.fireHarpoon(match.ships[0],w,actor);else match.fireCannon(match.ships[0],w,actor);}
q('#fire').onclick=fire;q('#weapon').onchange=selectWeapon;q('#reset').onclick=reset;
q('#splash').onclick=()=>emitWaterSplash(match,{x:124,y:90,z:0},{vx:12,vy:4,vz:-12},'azure',Number(q('#scale').value));
q('#pause').onclick=()=>{paused=!paused;q('#pause').textContent=paused?'Resume':'Pause';};
for(const button of document.querySelectorAll('[data-camera]'))button.onclick=()=>{renderer.cameraController.yaw=Math.PI;renderer.cameraController.pitches.first=.2;renderer.cameraController.pitches.third=.65;renderer.setCameraMode(button.dataset.camera);};
q('#ocean').onpointermove=e=>{const rect=q('#ocean').getBoundingClientRect();if(drag){renderer.cameraLook(e.clientX-drag.x,e.clientY-drag.y);drag={x:e.clientX,y:e.clientY};}else pointer=renderer.aimAt(e.clientX-rect.left,e.clientY-rect.top)??pointer;};
q('#ocean').onpointerdown=e=>{if(e.button===2){drag={x:e.clientX,y:e.clientY};q('#ocean').setPointerCapture(e.pointerId);}else fire();};q('#ocean').onpointerup=()=>drag=null;q('#ocean').oncontextmenu=e=>e.preventDefault();
function frame(now){if(paused&&now-drawn<80){requestAnimationFrame(frame);return;}drawn=now;const dt=Math.min(.05,(now-last)/1000);last=now;if(!paused)match.step(dt);const a=aim();renderer.update(match.snapshot(),actor.id,now);renderer.frame(now,dt);q('#status').textContent=`${q('#weapon').value} · elevation ${(weapon().pitch*180/Math.PI).toFixed(1)}° · ${weapon().launchSpeed.toFixed(1)} m/s · flight ${a.flightTime.toFixed(2)} s${a.clamped?' · aim clamped':''}`;requestAnimationFrame(frame);}
reset();requestAnimationFrame(frame);
export const getReview=()=>({match,actor,renderer,aim:aim(),paused});
addEventListener('pagehide',()=>renderer.dispose(),{once:true});
