import {generateBountyMap,terrainBody} from '../src/bounty-map.mjs';
import {advanceTerrain,resolveTerrain,terrainSnapshot,terrainView,terrainColor,stageIcebergImpact,isIceTerrain} from '../src/floating-terrain.mjs';
import {arcadeWeather} from '../src/arcade-rules.mjs';
import {invalidateTerrain} from '../src/terrain-index.mjs';
import {collisionSubsteps} from '../src/ship-collision.mjs';
import {BOUNTY_ACTS} from '../src/bounty-rules.mjs';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {MythicMarineRenderer} from '../src/mythic-renderer.mjs';
import {loadShipModels} from '../src/renderer.mjs';
import {loadHeroAppearances} from '../src/hero-appearance.mjs';
import {floatingIceModels,icePlacement} from '../src/iceberg-models.mjs';

const q=s=>document.querySelector(s);
for(const [i,a]of BOUNTY_ACTS.entries()){const o=document.createElement('option');o.value=i;o.textContent=`${i+1} · ${a.title}`;q('#act').append(o);}
const requested=new URLSearchParams(location.search);
if(requested.has('act')&&BOUNTY_ACTS[Number(requested.get('act'))])q('#act').value=requested.get('act');
else if(requested.get('kind')==='iceberg')q('#act').value='3';
if(['story','standard','nightmare'].includes(requested.get('difficulty')))q('#difficulty').value=requested.get('difficulty');
if(requested.has('seed'))q('#seed').value=requested.get('seed');
const play=document.createElement('a');play.textContent='Play this generated sea →';q('#export').parentElement.after(play);
const [models,outfits]=await Promise.all([loadShipModels(),loadHeroAppearances()]);
const renderer=new MythicMarineRenderer(q('#ocean'),models,{}, {outfitPainter:outfits,zoomLimits:{minimum:.15,maximum:1.7}});
outfits.image({heroId:'corsair'},performance.now());
await renderer.loadEquipment();await renderer.enableCameras(message=>q('#error').textContent=message);
renderer.configurePresentation({cinematic:false,quality:'balanced',adaptive:true});renderer.zoom=.7;
let world,player,map,terrain=[],last=performance.now(),running=requested.get('motion')!=='paused',lastImpact=0,lastDamage=0;
const actions=document.createElement('div');actions.className='row';
const push=document.createElement('button'),pause=document.createElement('button');push.id='push-iceberg';push.textContent='Push iceberg';pause.textContent=running?'Pause motion':'Resume motion';actions.append(push,pause);q('#island').closest('label').after(actions);
const iceControls=document.createElement('section');iceControls.innerHTML='<label>Ice shape<select id="ice-shape"></select></label><label>Longest horizontal size: <output id="ice-size-label"></output><input id="ice-size" type="range" min="1" max="50" step="0.1" value="10"></label>';actions.before(iceControls);
const baseControls=document.createElement('section');baseControls.innerHTML='<label>Rock base width: <span id="foundation-width-label">1.0×</span><input id="foundation-width" type="range" min="0.5" max="3" step="0.1" value="1"></label>';iceControls.after(baseControls);
for(const [id,m]of Object.entries(floatingIceModels)){const option=document.createElement('option');option.value=id;option.textContent=m.options.resultName;q('#ice-shape').append(option);}
const state=()=>({...world.snapshot(),icebergs:terrainSnapshot(terrain)});
function chart(){
  const c=q('#chart').getContext('2d');c.fillStyle=map.sea.palette.base;c.fillRect(0,0,768,192);
  c.strokeStyle='#e9d49755';c.lineWidth=map.routeHalfWidth*2;c.lineJoin='round';c.lineCap='round';c.beginPath();for(const [i,p]of map.sailingRoute.entries())i?c.lineTo(p.x,192-p.y):c.moveTo(p.x,192-p.y);c.stroke();c.lineWidth=1;
  c.strokeStyle='#a8e8c3';c.setLineDash([4,4]);for(const shortcut of map.shortcuts){c.beginPath();c.moveTo(shortcut.from.x,192-shortcut.from.y);c.lineTo(shortcut.to.x,192-shortcut.to.y);c.stroke();}c.setLineDash([]);
  for(const field of map.iceFields){c.strokeStyle='#99dbea66';c.beginPath();c.ellipse(field.x,192-field.y,field.radiusX,field.radiusY,0,0,Math.PI*2);c.stroke();}
  for(const o of terrainView(state())){c.fillStyle=o.id===q('#island').value?'#f4d186':terrainColor(o.kind);c.beginPath();c.arc(o.x,192-o.y,Math.max(3,o.radius),0,Math.PI*2);c.fill();}
}
function inspect(){
  const o=terrain.find(o=>o.id===q('#island').value),ship=world.ships[0];
  const radius=Math.max(...terrain.filter(p=>p.id===o.id||o.clusterId&&p.clusterId===o.clusterId).map(p=>Math.hypot(p.x-o.x,p.y-o.y)+p.radius));
  const side=o.y-radius-9>=10?-1:1;
  Object.assign(ship,{x:o.x,y:o.y+side*(radius+9),heading:0,vx:0,vy:0,turnRate:0,hp:ship.maxHp,phase:'sailing',loss:null,sinking:0});
  if(player.dead)world.respawnActor(player);player.local={x:0,y:0};
  q('#depth').value=o.z;renderer.snapshots.reset();renderer.cameraReady=false;renderer.pan={x:0,y:-side*(radius+9)};
  renderer.zoom=Math.min(.7,22/Math.max(o.sizeM??12,radius*2));
  renderer.camera.zoom=renderer.zoom;
  renderer.cameraController.yaw=side<0?0:Math.PI;renderer.cameraController.pitches.third=.3;renderer.cameraController.distance=Math.min(28,Math.max(12,o.radius*1.5));
  push.disabled=o.fixed;push.textContent=o.kind==='icebank'?'Fixed ice bank':o.fixed?'Fixed reef':'Push iceberg';iceControls.hidden=!isIceTerrain(o.kind);q('#ice-shape').disabled=q('#ice-size').disabled=!isIceTerrain(o.kind);
  baseControls.hidden=isIceTerrain(o.kind);q('#foundation-width').value=o.foundationWidth??1;q('#foundation-width-label').textContent=(o.foundationWidth??1).toFixed(1)+'×';
  if(isIceTerrain(o.kind)){q('#ice-shape').value=o.model;q('#ice-size').value=o.sizeM;q('#ice-size-label').textContent=o.sizeM.toFixed(1)+' m';}
  lastImpact=lastDamage=0;metrics();
  chart();
}
function metrics(){const o=terrain.find(o=>o.id===q('#island').value);q('#metrics').textContent=`${map.sea.name}\n768 × 192 m · ${map.clusters.length} formations · ${map.islands.length}/50 pieces\nCalm → ${map.sea.weatherLabel} · ${map.shortcuts.length} small-ship shortcuts\n${map.islands.filter(o=>o.kind==='rock').length} rocks · ${map.islands.filter(o=>o.kind==='coral').length} corals\n${map.islands.filter(o=>o.kind==='icebank').length} fixed ice pieces · ${terrain.filter(o=>!o.fixed).length} floating ice pieces\n${map.landmarks.map(l=>l.label).join(' · ')}\n${o.model} · ${isIceTerrain(o.kind)?o.sizeM.toFixed(1)+' m across':o.scale.toFixed(1)+'×'} · waterline offset ${o.z.toFixed(1)} m${o.fixed?'':`\nDensity equilibrium: 10% volume exposed\nMass ${o.mass.toFixed(0)} · Drift ${Math.hypot(o.vx,o.vy).toFixed(2)} m/s\nLast impact: ${lastImpact.toFixed(1)} energy / ${lastDamage.toFixed(1)} HP\nShip hull: ${world.ships[0].hp.toFixed(1)} / ${world.ships[0].maxHp} HP`}`;}
function generate(){
  try{map=generateBountyMap({index:Number(q('#act').value),difficulty:q('#difficulty').value,seed:Number(q('#seed').value)});q('#error').textContent='';}
  catch(e){q('#error').textContent=e.message;return;}
  world=new ShipWarsMatch({map,bots:false,oceanEffects:arcadeWeather(0,map.index)});world.creatures=world.marine.creatures=[];terrain=map.islands.map(terrainBody);
  for(const ship of world.ships){ship.throttle=0;for(const sail of ship.sails)sail.deployment=0;}
  world.collisionSubsteps=dt=>collisionSubsteps([...world.ships,...terrain.filter(o=>!o.fixed)],dt);
  world.integrateAdditionalBodies=dt=>advanceTerrain(terrain,dt,map,o=>flows.get(o.id));
  world.resolveShipCollision=()=>resolveTerrain(world.ships,terrain,(ship,island,hit)=>{world.damage(ship,hit.damageA,null,hit.point);if(island.id===q('#island').value){lastImpact+=hit.energyLost;lastDamage+=hit.damageA;}});
  play.href=`/?act=${map.index}&sea=${map.seed}&difficulty=${map.difficulty}`;
  player=world.join('shoal-preview',{team:'azure',heroId:'corsair'});world.ships[1].x=740;world.ships[1].y=96;
  q('#island').replaceChildren();for(const o of map.islands){const option=document.createElement('option');option.value=o.id;option.textContent=`${o.model} · ${Math.round(o.x)} E / ${Math.round(o.y)} N`;q('#island').append(option);}if(requested.get('kind')==='iceberg')q('#island').value=terrain.find(o=>!o.fixed)?.id??q('#island').value;inspect();
}
q('#generate').onclick=generate;q('#act').onchange=generate;q('#difficulty').onchange=generate;q('#island').onchange=inspect;
function resizeIce(){
  const index=terrain.findIndex(o=>o.id===q('#island').value),old=terrain[index];
  const placement={...map.islands.find(p=>p.id===old.id),...icePlacement({...old,model:q('#ice-shape').value,sizeM:Number(q('#ice-size').value)}),kind:old.kind},body=terrainBody(placement);
  body.x=Math.max(body.radius,Math.min(map.width-body.radius,old.x));body.y=Math.max(body.radius,Math.min(map.height-body.radius,old.y));
  terrain[index]=body;invalidateTerrain(terrain);map.islands[map.islands.findIndex(o=>o.id===body.id)]={...placement,x:body.x,y:body.y,radius:body.radius};inspect();
  q('#island').selectedOptions[0].textContent=`${body.model} · ${Math.round(body.x)} E / ${Math.round(body.y)} N`;
}
q('#ice-size').oninput=q('#ice-shape').onchange=resizeIce;
q('#depth').oninput=()=>{const o=terrain.find(o=>o.id===q('#island').value);o.z=Number(q('#depth').value);map.islands.find(p=>p.id===o.id).z=o.z;metrics();renderer.snapshots.reset();};
q('#foundation-width').oninput=()=>{const o=terrain.find(o=>o.id===q('#island').value);o.foundationWidth=Number(q('#foundation-width').value);map.islands.find(p=>p.id===o.id).foundationWidth=o.foundationWidth;q('#foundation-width-label').textContent=o.foundationWidth.toFixed(1)+'×';renderer.snapshots.reset();};
q('#chart').onclick=e=>{const b=e.currentTarget.getBoundingClientRect(),x=(e.clientX-b.left)*768/b.width,y=192-(e.clientY-b.top)*192/b.height;
  q('#island').value=terrainView(state()).reduce((best,o)=>Math.hypot(o.x-x,o.y-y)<Math.hypot(best.x-x,best.y-y)?o:best).id;inspect();};
for(const button of document.querySelectorAll('[data-camera]'))button.onclick=()=>renderer.setCameraMode(button.dataset.camera);
push.onclick=()=>{
  const ice=terrain.find(o=>o.id===q('#island').value);inspect();const ship=world.ships[0];
  // Start the isolated workshop impact at contact, so nearby isles cannot
  // intercept an approach. Recoil still comes entirely from the real solver.
  const hit=stageIcebergImpact(ship,ice);lastImpact=hit?.energyLost??0;lastDamage=hit?.damageA??0;
  if(hit)world.damage(ship,hit.damageA,null,hit.point);metrics();
  running=true;pause.textContent='Pause motion';
};
pause.onclick=()=>{running=!running;pause.textContent=running?'Pause motion':'Resume motion';};
q('#export').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(map,null,2)+'\n'],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download=map.id+'-'+map.difficulty+'-'+map.seed+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
let flows=new Map(),metricsAt=0;generate();
function frame(now){const dt=Math.min(.05,(now-last)/1000);last=now;if(running){world.time+=dt;world.environment.advance(dt);flows=new Map(terrain.filter(o=>!o.fixed).map(o=>[o.id,world.environment.sample(o).current]));world.integrateFleet(dt,new Map());}if(now-metricsAt>200){metrics();chart();metricsAt=now;}renderer.update(state(),player.id,now);renderer.frame(now,dt);requestAnimationFrame(frame);}
requestAnimationFrame(frame);addEventListener('pagehide',()=>renderer.dispose(),{once:true});
