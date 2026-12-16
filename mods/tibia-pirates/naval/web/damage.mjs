import {repairSites} from '../src/repair-targets.mjs';
import {ShipWarsMatch,localToWorld,createCaravelBlueprint} from '../src/simulation.mjs';
import {ShipWarsRenderer,loadShipModels} from '../src/renderer.mjs';
import {defaultLayout} from '../src/ship-classes.mjs';
import {loadHeroAppearances} from '../src/hero-appearance.mjs';
import {fractureRecipes,componentPose} from '../src/component-damage.mjs';
import {damageVariant} from '../src/damage-visuals.mjs';
import {compileSurfaceModel,renderSurfaceModel} from '../src/surface-compat.mjs';
import {solveBallistic} from '../src/ballistics.mjs';
const q=s=>document.querySelector(s),models=await loadShipModels(),outfits=await loadHeroAppearances();
const renderer=new ShipWarsRenderer(q('#ocean'),models,{outfitPainter:outfits,zoomLimits:{minimum:.35,maximum:1.5},cameraDeckOffset:0});
let match,player,paused=false,last=performance.now(),drag=null,serial=0,lastRevision=-1;
function reset(){
  const cls=q('#ship').value,layout=defaultLayout(cls==='custom'?'caravel':cls);
  layout.fittings.find(f=>f.id==='port-0').model='cannon-piercing';
  if(cls==='galleon')layout.fittings.push({id:'lookout',model:'lookout-mast',x:0,y:0,rotation:0});
  if(cls==='custom'){layout.version=2;layout.classId='custom';layout.structures=createCaravelBlueprint({classId:'caravel'}).filter(p=>p.kind==='deck'||/^(caravel)-/.test(p.kind));}
  match=new ShipWarsMatch({bots:false,teams:['azure','coral','fleet-3'],oceanEffects:{waves:[],vortex:null},shipLoadouts:{azure:layout,'fleet-3':defaultLayout('wooden-boat')}});
  for(const[team,y]of [['azure',100],['coral',62],['fleet-3',q('#second').checked?116:400]]){const ship=match.ships.find(s=>s.team===team);Object.assign(ship,{x:130,y,heading:0,throttle:0});ship.sails.forEach(s=>s.deployment=0);}
  player=match.join('damage-preview',{team:'azure'});player.local={x:0,y:0};
  q('#component').replaceChildren(...match.ships[0].components.map(c=>new Option(`${c.objectId} · ${c.role}`,c.id)));
  renderer.snapshots.reset();renderer.damageEffects.reset();renderer.cameraReady=false;renderer.pan={x:0,y:q('#second').checked?7:0};renderer.zoom=q('#second').checked?.55:.9;lastRevision=-1;updateHealth();
}
function updateHealth(){const ship=match.ships[0];if(lastRevision===ship.damageRevision)return;lastRevision=ship.damageRevision;
  q('#health').textContent=`Hull ${ship.hp.toFixed(0)}/${ship.maxHp} · Supplies ${ship.supplies.toFixed(0)}`;
  q('#damage-list').replaceChildren(...ship.components.filter(c=>c.hp<c.maxHp).map(c=>{const span=document.createElement('span');span.className='damage-chip'+(c.destroyed?' broken':'');span.textContent=`${c.objectId} / ${c.role}: ${c.destroyed?'BROKEN':Math.ceil(c.hp)+' HP'}`;return span;}));
}
q('#fire').onclick=()=>{const ship=match.ships[0],heading=ship.heading+Math.PI/2,direction={x:Math.cos(heading),y:Math.sin(heading)},start={x:ship.x-direction.x*10,y:ship.y-direction.y*10};
  start.z=1.1;const target={...localToWorld(ship,{x:0,y:-3}),z:1},launch=solveBallistic(start,target,'cannon');
  match.projectiles.push({id:`workshop-${++serial}`,kind:'cannon',shotType:q('#weapon').value,team:'coral',...start,...launch.velocity,originX:start.x,originY:start.y,age:0,ttl:8,damage:90});
  if(paused){match.step(.1);renderer.snapshots.reset();}
};
q('#break').onclick=()=>{match.damageComponent(match.ships[0],q('#component').value,1000,'coral');renderer.snapshots.reset();updateHealth();};
q('#repair').onclick=()=>{const ship=match.ships[0],target=repairSites(ship).find(t=>t.componentId===q('#component').value);match.repairShip(ship,3,player,target);renderer.snapshots.reset();updateHealth();};
q('#pause').onclick=()=>{paused=!paused;q('#pause').textContent=paused?'RESUME':'PAUSE';};
q('#reset').onclick=reset;q('#ship').onchange=reset;q('#second').onchange=reset;
q('#ocean').onpointerdown=e=>{drag=e.clientX;q('#ocean').setPointerCapture(e.pointerId);};
q('#ocean').onpointermove=e=>{if(drag!==null){match.ships[0].heading-=(e.clientX-drag)*.008;drag=e.clientX;renderer.snapshots.reset();}};
q('#ocean').onpointerup=q('#ocean').onpointercancel=()=>drag=null;
q('#ocean').addEventListener('wheel',e=>{e.preventDefault();renderer.zoom=Math.max(.35,Math.min(1.5,renderer.zoom*Math.exp(-e.deltaY*.001)));},{passive:false});
q('#model').replaceChildren(...Object.keys(fractureRecipes).sort().map(key=>new Option(key,key)));q('#model').value='cannon-piercing';
function preview(){const kind=q('#model').value,entry=fractureRecipes[kind],roles=Array.from(q('#regions').querySelectorAll('input:checked')).map(i=>i.value),model=damageVariant(kind,roles)??entry.model,ctx=q('#model-preview').getContext('2d');
  ctx.clearRect(0,0,256,256);if(model.scene.parts.length){const raster=renderSurfaceModel(compileSurfaceModel(model),Number(q('#angle').value)),buffer=document.createElement('canvas');buffer.width=model.width;buffer.height=model.height;buffer.getContext('2d').putImageData(new ImageData(raster.pixels,model.width,model.height),0,0);ctx.imageSmoothingEnabled=false;ctx.drawImage(buffer,0,0,256,256);}
  q('#model-info').textContent=`${entry.model.scene.parts.length} closed solids · ${entry.fragments.length} prepared fragments. Check a region to inspect its broken state.`;
}
function selectModel(){const kind=q('#model').value;q('#regions').replaceChildren(...fractureRecipes[kind].regions.map(r=>{const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.value=r.role;input.onchange=preview;label.append(input,document.createTextNode(r.role));return label;}));q('#recipe').href=`../assets/damage/sources/${kind}-model.json`;q('#aseprite').href=`../assets/damage/sources/${kind}.aseprite`;preview();}
q('#model').onchange=selectModel;q('#angle').oninput=preview;selectModel();reset();
function frame(now){const dt=Math.min(.05,(now-last)/1000);last=now;if(!paused)match.step(dt);renderer.update(match.snapshot(),player.id,now);renderer.frame(now,dt);
  if(q('#footprints').checked){const ctx=renderer.ctx;ctx.save();ctx.lineWidth=1;for(const c of match.ships[0].components){if(c.destroyed)continue;const pose=componentPose(match.ships[0],c),co=Math.cos(pose.yaw),si=Math.sin(pose.yaw),box=c.box;ctx.strokeStyle=c.role==='hull'?'#efc17788':'#a6eddf99';ctx.beginPath();for(const[i,[x,y]]of [[box.left,box.bottom],[box.right,box.bottom],[box.right,box.top],[box.left,box.top]].entries()){const w=localToWorld(match.ships[0],{x:pose.x+x*co-y*si,y:pose.y+x*si+y*co}),p=renderer.project(w.x,w.y,.9);if(i)ctx.lineTo(p.x,p.y);else ctx.moveTo(p.x,p.y);}ctx.closePath();ctx.stroke();}ctx.restore();}
  updateHealth();q('#metrics').textContent=`${renderer.frameMs.toFixed(1)} ms render · ${renderer.damageEffects.fragments.length}/16 fragments · ${renderer.damageEffects.particles.length}/128 particles`;requestAnimationFrame(frame);
}
requestAnimationFrame(frame);addEventListener('pagehide',()=>renderer.dispose(),{once:true});
export {renderer};
export const getWorkshop=()=>({match,player});
