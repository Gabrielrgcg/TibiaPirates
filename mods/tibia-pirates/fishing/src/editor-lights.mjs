import * as T from '../../naval/vendor/three/three.module.min.js';
import {landFloorHeight} from '../../naval/src/land-surfaces.mjs';
import {indexedFixtures,fixtureHeight,fixtureProfile,fixtureOverride,fixtureModels,modelLightKey,checkModelLightFloor} from '../../world/web/lighting.mjs';

function lightMarkerTexture(){
 const canvas=document.createElement('canvas');canvas.width=canvas.height=64;
 const ctx=canvas.getContext('2d');
 ctx.fillStyle='#30240e';ctx.strokeStyle='#ffdd80';ctx.lineWidth=4;
 ctx.beginPath();ctx.arc(32,32,28,0,2*Math.PI);ctx.fill();ctx.stroke();
 ctx.fillStyle='#fff1b0';ctx.beginPath();ctx.arc(32,27,11,0,2*Math.PI);ctx.fill();
 ctx.fillRect(26,32,12,9);ctx.fillRect(28,44,8,3);
 const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;return texture;
}

export function editorLights({panel,scene,camera,canvas,fixtures,documentState,edit,flight,floor,focus,status}){
 const rows=new Map(indexedFixtures(fixtures)),models=fixtureModels(fixtures);
 const editKey=k=>rows.has(k)?modelLightKey(rows.get(k)[3]):k;
 function local(k){
  const row=rows.get(k),lights=documentState().lights;
  if(!row)return lights?.[k];
  return fixtureOverride(row,k,lights)??{x:row[0],y:row[1],floor:row[2],height:fixtureHeight(row[3]),strength:1};
 }
 function setLight(key,v,options){
  const row=rows.get(key);if(!row)return edit(key,v,options);
  const model=editKey(key),shift=v.floor-row[2];
  try{checkModelLightFloor(models.get(model),shift);}catch(error){status(error.message,true);return false;}
  return edit(model,{...v,x:v.x-row[0],y:v.y-row[1],floor:shift},options);
 }
 const title=k=>rows.has(k)?fixtureProfile(rows.get(k)[3])+' '+rows.get(k)[3]+(k.split(':')[6]?' #'+k.split(':')[6]:''):'Placed light';
 panel.innerHTML=`<button data-find-light>Find nearest light</button> <button data-add-light>Add light here</button>
 <p data-light-count aria-live="polite"></p><label>Nearby lights <select data-lights></select></label>
 <fieldset data-light-fields disabled><legend>Light source</legend><p data-light-scope></p>
 <label>East (X) <input type="number" step=".05" data-light="x"></label>
 <label>North (Y) <input type="number" step=".05" data-light="y"></label>
 <label>Floor <input type="number" min="0" max="15" data-light="floor"></label>
 <label>Height above floor (m) <input type="number" min="0" max="8" step=".05" data-light="height"></label>
 <label>Strength (%) <input type="number" min="0" max="200" step="5" data-light="strength"></label>
 <button data-share-light hidden>Use these settings for all instances</button>
 <button data-reset-light></button></fieldset>`;
 const q=s=>panel.querySelector(s),list=q('[data-lights]'),fields=[...panel.querySelectorAll('[data-light]')];
 const markers=new T.Group(),texture=lightMarkerTexture();
 const normal=new T.SpriteMaterial({map:texture,depthTest:false,depthWrite:false,fog:false,sizeAttenuation:false});
 const active=normal.clone();active.color.setHex(0x9effcb);
 const preview=new T.PointLight(0xffc582,0,5);scene.add(markers,preview);
 let selected=null,previousDocument,sector='',lastSelection,nearest=[],markerSize=0;
 const buckets=new Map(),bucket=(x,y,f)=>[Math.floor(x/16),Math.floor(y/16),f].join(':');
 for(const [key,[x,y,f]] of rows){const id=bucket(x,y,f);if(!buckets.has(id))buckets.set(id,[]);buckets.get(id).push(key);}
 function refresh(){
  const v=selected&&local(selected);
  if(!v)selected=null;
  q('[data-light-fields]').disabled=!v;
  for(const input of fields)input.value=v?String(input.dataset.light==='strength'?Math.round(v.strength*100):v[input.dataset.light]):'';
  const model=models.get(editKey(selected));
  q('[data-light-scope]').textContent=model?'Position and strength apply to all '+model.count+' instances of model '+rows.get(selected)[3]+'.':v?'This is an independently placed light.':'';
  const saved=documentState().lights;
  q('[data-share-light]').hidden=!(model&&saved?.[selected]&&!saved[editKey(selected)]);
  q('[data-reset-light]').textContent=model?'Restore model lights':'Remove light';
  if(v){preview.position.set(v.x,landFloorHeight(v.floor)+v.height,-v.y);preview.intensity=v.strength*6;}
  preview.visible=!panel.hidden&&Boolean(v);
 }
 function select(key){selected=key;list.value=key??'';refresh();}
 function update(){
  markers.visible=!panel.hidden;
  if(panel.hidden){preview.visible=false;sector='';return;}
  const p=flight(),f=floor(),doc=documentState(),next=[Math.floor(p.x/4),Math.floor(p.y/4),f].join(':');
  // SpriteMaterial with sizeAttenuation off measures size at unit view depth.
  const size=2*Math.tan(camera.fov*Math.PI/360)*32/Math.max(1,canvas.clientHeight);
  if(size!==markerSize){markerSize=size;for(const marker of markers.children)marker.scale.setScalar(size);}
  if(next===sector&&doc===previousDocument&&lastSelection===selected)return;
  sector=next;previousDocument=doc;lastSelection=selected;
  const edits=doc.lights??{},keys=new Set();
  function nearbySources(cx,cy,level){
   for(let x=-2;x<=2;x++)for(let y=-2;y<=2;y++){
    for(const k of buckets.get(bucket(cx+x*16,cy+y*16,level))??[])keys.add(k);
   }
  }
  nearbySources(p.x,p.y,f);
  for(const [key,v] of Object.entries(edits)){
   if(models.has(key)){if(v.x||v.y||v.floor)nearbySources(p.x-v.x,p.y-v.y,f-v.floor);}
   else if(rows.has(key)||key.startsWith('light:new:'))keys.add(key);
  }
  nearest=[...keys].map(key=>({key,v:local(key)})).filter(({v})=>v.floor===f&&Math.hypot(v.x-p.x,v.y-p.y)<=24)
   .sort((a,b)=>Math.hypot(a.v.x-p.x,a.v.y-p.y)-Math.hypot(b.v.x-p.x,b.v.y-p.y)).slice(0,64);
  q('[data-light-count]').textContent=nearest.length
   ?nearest.length+' nearby on floor '+f+'. Click a bulb to edit it.'
   :'No lights within 24 m on floor '+f+'.';
  if(selected&&local(selected)&&!nearest.some(r=>r.key===selected))nearest.push({key:selected,v:local(selected)});
  list.replaceChildren(new Option('Select a light',''),...nearest.map(({key,v})=>new Option(title(key)+' · '+v.x+', '+v.y,key)));
  list.value=selected??'';
  markers.clear();
  for(const {key,v} of nearest){
   if(v.floor!==f)continue;
   const marker=new T.Sprite(key===selected?active:normal);
   marker.renderOrder=998;marker.scale.setScalar(markerSize);
   marker.userData.lightKey=key;marker.position.set(v.x,landFloorHeight(v.floor)+v.height,-v.y);markers.add(marker);
  }
  refresh();
 }
 list.onchange=()=>select(list.value||null);
 q('[data-find-light]').onclick=()=>{
  const p=flight(),f=floor();let closest=null,min=Infinity;
  for(const key of [...rows.keys(),...Object.keys(documentState().lights??{}).filter(k=>k.startsWith('light:new:'))]){
   const v=local(key);if(v.floor!==f)continue;
   const distance=Math.hypot(v.x-p.x,v.y-p.y);if(distance<min){closest=key;min=distance;}
  }
  if(!closest){q('[data-light-count]').textContent='No lights on floor '+f+'. Add one here or choose another source floor.';return;}
  select(closest);focus();update();
 };
 q('[data-add-light]').onclick=()=>{
  const p=flight(),key='light:new:'+crypto.randomUUID();
  if(edit(key,{x:+p.x.toFixed(2),y:+p.y.toFixed(2),height:1.6,floor:floor(),strength:1})){select(key);update();}
 };
 q('[data-share-light]').onclick=()=>{if(selected)setLight(selected,local(selected));refresh();};
 q('[data-reset-light]').onclick=()=>{
  if(!selected)return;
  const model=editKey(selected),row=rows.get(selected);
  const legacy=row&&Object.keys(documentState().lights??{}).some(k=>rows.has(k)&&editKey(k)===model);
  const original=legacy?{x:0,y:0,floor:0,height:fixtureHeight(row[3]),strength:1}:null;
  if(edit(model,original)){select(row?selected:null);update();}
 };
 for(const input of fields)input.onchange=()=>{
  const v=local(selected),field=input.dataset.light;
  if(!v)return;
  if(!Number.isFinite(input.valueAsNumber)){status('Enter a number for the light.',true);refresh();return;}
  setLight(selected,{...v,[field]:field==='strength'?input.valueAsNumber/100:input.valueAsNumber});refresh();
 };
 return {update,editKey,
  get selected(){return panel.hidden?null:selected;},
  get position(){const v=local(selected);return v&&!panel.hidden?new T.Vector3(v.x,landFloorHeight(v.floor)+v.height,-v.y):null;},
  values(key){const v=local(key);return [v.x,v.y,v.height];},
  move(key,coords,options){const v=local(key);return setLight(key,{...v,x:coords[0],y:coords[1],height:Math.max(0,Math.min(8,coords[2]))},options);},
  pick(ray){const hit=ray.intersectObjects(markers.children,false)[0];if(hit)select(hit.object.userData.lightKey);},
  clear(){select(null);},dispose(){markers.clear();markers.removeFromParent();preview.removeFromParent();texture.dispose();normal.dispose();active.dispose();preview.dispose();}};
}
