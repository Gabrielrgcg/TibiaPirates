import {compileSurfaceModel,renderSurfaceModel} from '/modules/naval/src/surface-compat.mjs';
import {poseTentacle,tentacleSkeleton,TENTACLE_CLIPS,TENTACLE_VARIANTS} from '/modules/fishing/src/tentacle-animation.mjs';
import {tentaclePreviewState} from '/modules/fishing/src/tentacle-preview.mjs';
const q=s=>document.querySelector(s),canvas=q('#stage'),ctx=canvas.getContext('2d'),W=canvas.width,H=canvas.height;
const state={mode:'idle',model:'spiral',heading:0,rattle:1,speed:1,time:0,playing:true};
const duration=()=>state.mode==='entrance'?8:state.mode==='attack'?2.5:TENTACLE_CLIPS.idle.duration;
const fetchJSON=async url=>{const r=await fetch(url);if(!r.ok)throw Error('Could not load '+url);return r.json();};
let models,kraken,krakenImage,krakenHeading,last=performance.now(),lastRaster=-Infinity,rasters=[],frameId;
const tile=document.createElement('canvas');tile.width=tile.height=384;const pixels=tile.getContext('2d');
function sync(){
  for(const b of document.querySelectorAll('[data-mode]'))b.setAttribute('aria-pressed',String(b.dataset.mode===state.mode));
  for(const b of document.querySelectorAll('[data-model]'))b.setAttribute('aria-pressed',String(b.dataset.model===state.model));
  q('#heading').value=state.heading;q('#degrees').textContent=Math.round(state.heading)+'°';
  const names=['east','northeast','north','northwest','west','southwest','south','southeast'];
  q('#heading-label').textContent=`Facing ${names[Math.round(state.heading/45)%8]} · ${Math.round(state.heading)}°`;
  q('#rattle-value').textContent=state.rattle.toFixed(1)+'×';q('#speed-value').textContent=state.speed.toFixed(2).replace(/0$/,'')+'×';
  q('#play').textContent=state.playing?'Ⅱ':'▶';q('#play').setAttribute('aria-label',state.playing?'Pause animation':'Play animation');
  q('#part-count').textContent=String(models?.[state.model]?.scene.parts.length??108);q('#timeline').max=duration();q('#export-pose').disabled=q('#export-rig').disabled=q('#import-model').disabled=state.model==='all';
  lastRaster=-Infinity;
}
function project(p,root,scale){
  const a=state.heading*Math.PI/180,c=Math.cos(a),s=Math.sin(a),x=p.x*c-p.y*s,y=p.x*s+p.y*c;
  return {x:root.x+(x-p.z*.5)*.77*scale,y:root.y+(-y-p.z*.5)*.77*scale};
}
function water(time){
  const g=ctx.createLinearGradient(0,0,0,H);g.addColorStop(0,'#112a39');g.addColorStop(.65,'#1c4853');g.addColorStop(1,'#0c2b37');ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
  ctx.lineWidth=1;
  for(let row=0;row<18;row++){
    const y=35+row*34;ctx.strokeStyle=row%3===0?'#35636c':'#28515c';ctx.globalAlpha=.25;ctx.beginPath();
    for(let x=0;x<=W;x+=12){const yy=y+Math.sin(x*.018+row*.7+time*.7)*3+Math.sin(x*.045-row)*1.4;x?ctx.lineTo(x,yy):ctx.moveTo(x,yy);}ctx.stroke();
  }ctx.globalAlpha=1;
  const glow=ctx.createRadialGradient(W/2,H*.5,20,W/2,H*.5,490);glow.addColorStop(0,'#4a6b6d33');glow.addColorStop(1,'#102d3b00');ctx.fillStyle=glow;ctx.fillRect(0,0,W,H);
}
function splash(root,scale,pose){
  const age=pose.impactAge;if(age===null||age<0||age>.72)return;
  const skeleton=tentacleSkeleton('spiral','attack',TENTACLE_CLIPS.attack.impact),alpha=Math.max(0,1-age/.72);
  for(const bone of [12,19,27]){
    const p=project(skeleton[bone],root,scale),radius=(8+age*44)*scale;
    ctx.save();ctx.globalAlpha=alpha*.8;ctx.strokeStyle='#c2e8e5';ctx.lineWidth=2;
    ctx.beginPath();ctx.ellipse(p.x,p.y,radius,radius*.29,0,0,Math.PI*2);ctx.stroke();
    for(let i=0;i<9;i++){
      const a=i*2.399,travel=age*(35+i*4),xx=p.x+Math.cos(a)*travel*scale,yy=p.y+Math.sin(a)*travel*.2*scale-Math.sin(age/.72*Math.PI)*(15+i%3*11)*scale;
      ctx.fillStyle=i%2?'#9fd6dc':'#e1f1ec';ctx.fillRect(xx,yy,Math.max(1,3-age*3),Math.max(2,6-age*5));
    }ctx.restore();
  }
}
function makeRasters(pose){
  const selected=state.model==='all'?TENTACLE_VARIANTS:TENTACLE_VARIANTS.filter(v=>v.id===state.model);
  rasters=selected.map(v=>{
    const model=poseTentacle(models[v.id],{clip:pose.clip,time:pose.time,rattle:state.rattle});
    const compiled=compileSurfaceModel(model),image=renderSurfaceModel(compiled,state.heading,rasters.find(r=>r.id===v.id)?.image);
    return {id:v.id,name:v.name,image};
  });
}
function put(image,root,scale,alpha=1,pivot={x:192,y:192}){
  if(tile.width!==image.width||tile.height!==image.height){tile.width=image.width;tile.height=image.height;}
  pixels.putImageData(new ImageData(image.pixels,image.width,image.height),0,0);
  ctx.save();ctx.globalAlpha=alpha;ctx.imageSmoothingEnabled=false;ctx.drawImage(tile,root.x-pivot.x*scale,root.y-pivot.y*scale,image.width*scale,image.height*scale);ctx.restore();
}
function draw(now){
  const dt=Math.min(.1,(now-last)/1000);last=now;
  if(state.playing){state.time+=dt*state.speed;if(state.time>duration()){if(state.mode==='idle')state.time%=duration();else{state.time=duration();state.playing=false;sync();}}}
  if(!state.playing&&lastRaster!==-Infinity){frameId=requestAnimationFrame(draw);return;}
  const pose=tentaclePreviewState(state.mode,state.time);water(state.time);
  const angle=state.heading*Math.PI/180,all=state.model==='all',scale=all?1.5:3.1-Math.abs(Math.sin(angle))*1.1;
  const baseY=all?350+Math.sin(angle)*60:340+Math.sin(angle)*45;
  if(now-lastRaster>1000/12){makeRasters(pose);lastRaster=now;}
  if(pose.bodyOpacity>0){
    if(!krakenImage||krakenHeading!==state.heading){krakenImage=renderSurfaceModel(kraken,state.heading);krakenHeading=state.heading;}put(krakenImage,{x:W/2+90,y:baseY+18},2.3,Math.max(0,pose.bodyOpacity)*.7,kraken.model.options);
  }
  for(const [i,r] of rasters.entries()){
    const root={x:(all?230+i*320:W/2)-Math.cos(angle)*100,y:baseY};
    ctx.strokeStyle='#86c7c1';ctx.globalAlpha=.3;ctx.lineWidth=1.2;
    for(const n of [0,1]){ctx.beginPath();ctx.ellipse(root.x,root.y+5,(17+n*10+Math.sin(state.time*2+i)*3)*scale,(4+n*3)*scale,0,0,Math.PI*2);ctx.stroke();}ctx.globalAlpha=1;
    ctx.save();ctx.strokeStyle='#c7b4cb';ctx.globalAlpha=.16;ctx.setLineDash([3,6]);ctx.beginPath();ctx.moveTo(root.x,root.y);ctx.lineTo(root.x+Math.cos(angle)*75,root.y-Math.sin(angle)*75);ctx.stroke();ctx.restore();
    put(r.image,root,scale);
    // The anchored foot disappears into the water rather than resting on a floor.
    ctx.fillStyle='#214953';ctx.globalAlpha=.65;ctx.beginPath();ctx.ellipse(root.x+3*scale,root.y+5*scale,10*scale,3*scale,0,0,Math.PI*2);ctx.fill();ctx.globalAlpha=1;
    splash(root,scale,pose);
    ctx.textAlign='center';ctx.fillStyle='#c1ced0';ctx.font='13px Segoe UI';ctx.fillText(r.name,all?230+i*320:W/2,520);
    ctx.fillStyle='#749ca5';ctx.font='10px Segoe UI';ctx.fillText(all?`${i+1} / 3`:'28 articulated segments · twin sucker rows',all?230+i*320:W/2,540);
  }
  if(q('#phase').textContent!==pose.label)q('#phase').textContent=pose.label;
  q('#timeline').value=state.time;q('#time').textContent=state.time.toFixed(2)+' s';
  frameId=requestAnimationFrame(draw);
}
function download(name,data){const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
for(const b of document.querySelectorAll('[data-mode]'))b.addEventListener('click',()=>{state.mode=b.dataset.mode;state.time=0;state.playing=true;sync();});
for(const b of document.querySelectorAll('[data-model]'))b.addEventListener('click',()=>{state.model=b.dataset.model;sync();});
for(const b of document.querySelectorAll('[data-heading]'))b.addEventListener('click',()=>{state.heading=Number(b.dataset.heading);sync();});
q('#heading').addEventListener('input',e=>{state.heading=Number(e.target.value);sync();});
q('#rattle').addEventListener('input',e=>{state.rattle=Number(e.target.value);sync();});
q('#speed').addEventListener('input',e=>{state.speed=Number(e.target.value);sync();});
q('#play').addEventListener('click',()=>{if(state.time>=duration())state.time=0;state.playing=!state.playing;sync();});
q('#restart').addEventListener('click',()=>{state.time=0;state.playing=true;sync();});
q('#timeline').addEventListener('input',e=>{state.time=Number(e.target.value);state.playing=false;sync();});
canvas.addEventListener('pointerdown',e=>{const r=canvas.getBoundingClientRect(),x=(e.clientX-r.left)/r.width*W,y=(e.clientY-r.top)/r.height*H;state.heading=(Math.atan2(340-y,x-W/2)*180/Math.PI+360)%360;sync();});
q('#export-pose').addEventListener('click',()=>{
  if(state.model==='all')return;const pose=tentaclePreviewState(state.mode,state.time),model=poseTentacle(models[state.model],{clip:pose.clip,time:pose.time,rattle:state.rattle});
  download(`kraken-${state.model}-${pose.clip}-pose.json`,{version:1,tool:'surface-model',name:`Kraken ${state.model} ${pose.clip}`,scene:model.scene,options:{...model.options,rz:state.heading,frameCount:1},width:model.width,height:model.height});
});
q('#export-rig').addEventListener('click',()=>{if(state.model!=='all')download(`kraken-${state.model}-rig.json`,{...models[state.model],preview:{...state}});});
q('#import-model').addEventListener('click',()=>q('#model-file').click());
q('#model-file').addEventListener('change',async e=>{
  const file=e.target.files[0];if(!file)return;
  try{
    if(file.size>2*1024*1024)throw Error('Use a Surface model smaller than 2 MB.');
    const raw=JSON.parse(await file.text()),source=models[state.model];
    if(raw.version!==1||raw.tool!=='surface-model')throw Error('Choose a Surface Creator model JSON.');
    if(raw.rig&&raw.rig.variant!==state.model)throw Error('Select the matching tentacle variant before loading its rig.');
    const model={...source,scene:raw.scene,options:{...source.options,shade:raw.options?.shade??source.options.shade,
      outline:raw.options?.outline??source.options.outline}};
    compileSurfaceModel(model);poseTentacle(model,{time:0});
    models[state.model]=model;q('#error').hidden=true;sync();
  }catch(error){q('#error').hidden=false;q('#error').textContent=error.message;}
  e.target.value='';
});
window.addEventListener('pagehide',()=>cancelAnimationFrame(frameId));
try{
  const entries=await Promise.all(TENTACLE_VARIANTS.map(async v=>[v.id,await fetchJSON(`/modules/fishing/assets/kraken-tentacles/${v.id}.json`)]));models=Object.fromEntries(entries);
  const creatures=await fetchJSON('/modules/fishing/assets/creatures.json');kraken=compileSurfaceModel(creatures['sea-kraken']);sync();last=performance.now();frameId=requestAnimationFrame(draw);
}catch(error){q('#error').hidden=false;q('#error').textContent=error.message;q('#phase').textContent='Preview unavailable';}
