import {FishingExpedition} from '/modules/fishing/src/simulation.mjs';
import {FishingRenderer} from '/modules/fishing/src/renderer.mjs';
import {SPECIES,speciesById} from '/modules/fishing/src/catalog.mjs';
import {stepVertical,depthProfile} from '/modules/fishing/src/creature-depth.mjs';
import {SEA_STATES} from '/modules/naval/src/ocean-effects.mjs';
import {WaterBodyRenderer} from '/modules/naval/src/water-body-renderer.mjs';
const q=s=>document.querySelector(s),canvas=q('#stage');
const load=async url=>{const r=await fetch(url);if(!r.ok)throw Error('Could not load '+url);return r.json();};
export let renderer,world,actor,selected;
let time=0,paused=false,last=performance.now(),animation,templates,frames=0,displays=0,loop=true;
const waves=enabled=>({waves:enabled?SEA_STATES.wavy.waves:[],vortex:null});
function choose(id){
  selected=structuredClone(templates.find(c=>c.speciesId===id));selected.id='depth-selected';selected.z=depthProfile(speciesById(id)).surface;
  q('#depth').value=selected.z;q('#name').textContent=selected.name;q('#species').value=id;
}
function instances(){
  const ship=world.ships[0];Object.assign(selected,{x:ship.x+11,y:ship.y+6,heading:.2,swimPhase:0});
  const others=q('#crowd').checked?templates.filter(c=>c.speciesId!==selected.speciesId):templates.filter(c=>['sea-bluefin-tuna','sea-bottlenose-dolphin'].includes(c.speciesId)&&c.speciesId!==selected.speciesId);
  return [selected,...others.map((c,i)=>({...c,id:'depth-other:'+i,x:ship.x+Math.cos(i*2.399)*19+8,y:ship.y+Math.sin(i*2.399)*14,heading:i*.4,swimPhase:0,z:depthProfile(speciesById(c.speciesId)).surface-.5}))];
}
function armEncounter(){
  const ship=world.ships[0];return {id:'depth-arms',creatureId:'review-arms',phase:'tentacles',phaseAt:0,x:ship.x+18,y:ship.y+18,z:-8,heading:0,length:25,waterStrength:0,anchor:{x:ship.x,y:ship.y},arms:['spiral','serpent','hook'].map((variant,i)=>({id:'review-arm:'+i,variant,hp:15,maxHp:15,x:ship.x+Math.cos(i*2.09)*14,y:ship.y+Math.sin(i*2.09)*14,heading:i*2.09,bornAt:-10,retractedAt:null,attack:null}))};
}
export function renderOnce(now=performance.now(),dt=1/60,sceneTime=time){
  world.time=sceneTime;world.creatures=instances();
  const state=world.snapshot();state.oceanEffects=waves(q('#waves').checked);state.encounters=q('#arms').checked?[armEncounter()]:[];
  if(q('#sinking').checked){state.ships[0].phase='sinking';state.ships[0].sinking=3.4;state.ships[0].loss={impact:{x:3,y:-1},seabed:-6};}
  renderer.zoom=Number(q('#zoom').value);renderer.waterBodies.bypass=!q('#material').checked;
  renderer.update(state,actor.id,now-150);renderer.frame(now,dt);frames++;
  if(q('#inspect').checked){const p=renderer.project(selected.x,selected.y,selected.z),water=renderer.project(selected.x,selected.y,renderer.seaLevelAt(selected)),ctx=renderer.ctx;ctx.save();ctx.strokeStyle='#efd39b';ctx.lineWidth=1;ctx.setLineDash([4,4]);ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(water.x,water.y);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle='#efd39b';ctx.font='12px sans-serif';ctx.fillText(`Z ${selected.z.toFixed(2)} m`,p.x+9,p.y);ctx.restore();}
}
function draw(now){
  const dt=Math.min(.05,(now-last)/1000);last=now;if(!paused){time+=dt;if(q('#automatic').checked){stepVertical(selected,speciesById(selected.speciesId),time,dt);q('#depth').value=selected.z;}}
  renderOnce(now,dt);
  if(now-displays>250){displays=now;const s=renderer.waterBodies.stats();q('#z-value').textContent=selected.z.toFixed(2);q('#frame-ms').textContent=renderer.frameMs.toFixed(2);q('#water-ms').textContent=s.prepareMs.toFixed(2);q('#texture-mib').textContent=(s.textureBytes/2**20).toFixed(1);q('#raster-count').textContent=renderer.painter.renders;q('#status').textContent=`${s.gpu?'Shared GPU atlas':'Canvas fallback'} · ${s.active} visible bodies`;}if(loop)animation=requestAnimationFrame(draw);
}
export function setReviewLoop(enabled){loop=enabled;cancelAnimationFrame(animation);if(enabled){last=performance.now();animation=requestAnimationFrame(draw);}}
export async function benchmarkDepth(){
  setReviewLoop(false);
  const summary=values=>{const a=[...values].sort((a,b)=>a-b);return Object.fromEntries([['p50',.5],['p95',.95],['p99',.99]].map(([key,p])=>[key,a[Math.floor(a.length*p)]]));},cases=[];
  for(const stress of [false,true]){
    for(const id of ['crowd','arms','sinking','waves'])q('#'+id).checked=stress;
    q('#zoom').value=stress?.35:.7;const active=[],baseline=[],paired=[],prepare=[];
    for(let i=0;i<180;i++){
      selected.z=-1.1+Math.sin(i*.03)*.7;const measured={};
      for(const material of i%2?[false,true]:[true,false]){
        q('#material').checked=material;const start=performance.now();renderOnce(start,1/120,20+i/60);measured[material]=performance.now()-start;
        if(material&&i>=60)prepare.push(renderer.waterBodies.preparedMs);
      }
      if(i>=60){active.push(measured.true);baseline.push(measured.false);paired.push(measured.true-measured.false);}await new Promise(requestAnimationFrame);
    }
    const a=summary(active),b=summary(baseline);
    cases.push({name:stress?'20 species, 3 tentacles, sinking ship and waves':'3 creatures',samples:active.length,activeMs:a,baselineMs:b,incrementalP95:a.p95-b.p95,pairedDeltaMs:summary(paired),prepareMs:summary(prepare),stats:renderer.waterBodies.stats()});
  }
  q('#material').checked=true;setReviewLoop(true);return cases;
}
export function inspect(){return {ready:Boolean(renderer),frames,selected:selected?.speciesId,z:selected?.z,rasters:renderer?.painter.renders,stats:renderer?.waterBodies.stats(),visible:renderer?.viewCreatures?.filter(c=>c.waterVisible).length,selectedScreen:selected&&renderer?.project(selected.x,selected.y,selected.z),waterScreen:selected&&renderer?.project(selected.x,selected.y,renderer.seaLevelAt(selected)),above:renderer?.waterBodies.tiles.has('creature:depth-selected:1'),under:renderer?.waterBodies.tiles.has('creature:depth-selected:0'),paused};}
q('#species').addEventListener('change',e=>choose(e.target.value));q('#depth').addEventListener('input',e=>{q('#automatic').checked=false;selected.z=Number(e.target.value);selected.vz=0;});
q('#surface').addEventListener('click',()=>{q('#automatic').checked=false;selected.z=depthProfile(speciesById(selected.speciesId)).surface;q('#depth').value=selected.z;});
q('#dive').addEventListener('click',()=>{q('#automatic').checked=false;selected.z=-16;q('#depth').value=-16;});
q('#pause').addEventListener('click',()=>{paused=!paused;q('#pause').textContent=paused?'Resume':'Pause';});
q('#reset').addEventListener('click',()=>{time=0;paused=false;q('#pause').textContent='Pause';q('#automatic').checked=true;choose('sea-great-white-shark');});
q('#fallback').addEventListener('change',()=>{renderer.waterBodies.dispose();renderer.waterBodies=new WaterBodyRenderer({useGPU:!q('#fallback').checked});renderer.painter.onSurface=(key,r)=>renderer.waterBodies.capture(key,r);});
window.addEventListener('pagehide',()=>{cancelAnimationFrame(animation);renderer?.dispose();});
try{
  const [ships,creatures]=await Promise.all([load('/modules/naval/assets/models.json'),load('/modules/fishing/assets/creatures.json')]);
  world=new FishingExpedition({seed:42,bots:false,oceanEffects:waves(false)});actor=world.join('depth-review');world.start();
  templates=SPECIES.map(s=>{const c=world.creatures.find(c=>c.speciesId===s.id)??world.spawnCreature(s);return {...c,krakenRevealed:true,encounterPhase:'revealed'};});
  for(const s of SPECIES){const o=document.createElement('option');o.value=s.id;o.textContent=s.name;q('#species').append(o);}
  renderer=new FishingRenderer(canvas,ships,creatures,{outfitPainter:{draw(ctx,a,x,y){ctx.fillStyle='#9fd7c7';ctx.fillRect(x-3,y-10,6,10);}}});
  choose('sea-great-white-shark');last=performance.now();animation=requestAnimationFrame(draw);
}catch(error){q('#error-message').hidden=false;q('#error-message').textContent=error.message;}
