import {MinimapTerrain} from './minimap-terrain.mjs';
import {sharkFormCreatures} from './shark-form-visual.mjs';

import {outlineOpacity} from './naval-outline.mjs';
import {creatureFrameKey,bitingCreatureModel} from './feeding-visuals.mjs';
import {ShipWarsRenderer} from './renderer.mjs';
import {animateCreatureModel} from './surface-compat.mjs';
import {WaterBodyRenderer} from './water-body-renderer.mjs';
import {WATER_VISIBILITY} from './water-material.mjs';
import {interpolateCreature} from './marine-depth.mjs';
import {marineBodyHit} from './marine-life.mjs';
import {terrainView,terrainElevation} from './floating-terrain.mjs';
import {surfaceSampling,MAX_WORLD_TEXEL} from './surface-sampling.mjs';
import {TerrainFoundations} from './terrain-foundations.mjs';
import {foundationWaterBody} from './terrain-foundation-raster.mjs';
export function marineRenderModels(models){const result={};for(const [id,model]of Object.entries(models).filter(([id])=>!['sea-kraken','sea-leviathan'].includes(id)))for(let phase=0;phase<4;phase++){result[id+':'+phase]=animateCreatureModel(model,phase);if(/shark|megalodon|orca/.test(id)&&!id.includes('whale-shark'))result[id+':bite:'+phase]=animateCreatureModel(bitingCreatureModel(model),phase);}return result;}
export class MarineRenderer extends ShipWarsRenderer{
 constructor(canvas,ships,creatures,options={}){
  super(canvas,{...ships,...marineRenderModels(creatures)},options);this.creatureModels=creatures;this.viewCreatures=[];this.waterInstances=new Map();
  this.waterBodies=new WaterBodyRenderer({useGPU:options.useWaterGPU!==false});this.painter.onSurface=(key,raster)=>this.waterBodies.capture(key,raster);
  this.terrainFoundations=new TerrainFoundations();
  this.creatureExtents=new Map(Object.entries(creatures).map(([id,model])=>{const parts=model.scene.parts;return[id,(Math.max(...parts.map(p=>p.x+p.sx/2))-Math.min(...parts.map(p=>p.x-p.sx/2)))*model.options.scale];}));
 }
 loadNativeCoast(){
  return this.coastLoader??=import('../../fishing/src/native-coast-loader.mjs')
   .then(({nativeCoastFor})=>{this.nativeCoastFor=nativeCoastFor;})
   .catch(error=>{this.coastLoadError=error;});
 }
 async prepareMap(state){
  const raster=state.map?.coast?.raster;if(!raster)return;
  let manifest;
  if(this.modelsOnly){manifest=this.perspective?.coast?.world.manifest;}
  else{
   await this.loadNativeCoast();if(this.coastLoadError)throw this.coastLoadError;
   const view=this.nativeCoastFor(this,raster);await view.prepare(raster.url);manifest=view.manifest;
  }
  (this.minimapTerrain??=new MinimapTerrain()).source(raster.url,manifest?.pixelMap);
 }
 drawWaterSurface(state,view){
  const raster=state.map?.coast?.raster;
  if(!raster){this.nativeCoastView?.source(null);super.drawWaterSurface(state,view);return;}
  if(this.coastLoadError)throw this.coastLoadError;
  if(this.nativeCoastFor){this.nativeCoastFor(this,raster).draw(this,state);return;}
  const existing=this.nativeCoastView;
  if(existing&&(this.nativeCoastStream??false)===(raster.stream===true)){
   existing.source(raster.url);existing.draw(this,state);return;
  }
  void this.loadNativeCoast();
 }
 waterReflection(state){return state.map?.coast?.raster?null:this.waterBodies.reflectionView(this.water,{width:this.width,height:this.height,camera:this.camera,unit:this.unit});}
 dispose(){this.nativeCoastView?.dispose();this.terrainFoundations.clear();this.waterBodies.dispose();super.dispose();}
  waterBody(id,kind,c,z,scale,opacity=1,pose=null){
    const compiled=this.painter.models.get(kind),model=compiled?.model;if(!model||opacity<WATER_VISIBILITY)return null;
    const p=this.project(c.x,c.y,z),left=p.x-model.options.x*scale,top=p.y-model.options.y*scale;
    if(left+model.width*scale<0||left>this.width||top+model.height*scale<0||top>this.height)return null;
    const height=this.seaLevelAt(c),dx=(this.seaLevelAt({x:c.x+1,y:c.y})-this.seaLevelAt({x:c.x-1,y:c.y}))/2,
      dy=(this.seaLevelAt({x:c.x,y:c.y+1})-this.seaLevelAt({x:c.x,y:c.y-1}))/2;
    const body={outlineFade:id.startsWith('island:')?outlineOpacity(Math.hypot(c.x-(this.painter.outlineView?.focus.x??this.camera.x),c.y-(this.painter.outlineView?.focus.y??this.camera.y))):1,id,kind,family:kind.split(':')[0],degrees:(c.heading??0)*180/Math.PI,x:p.x,y:p.y,z,scale,worldScale:model.options.scale*scale/(this.unit*this.camera.zoom),opacity,pose,plane:{height,dx,dy}};body.sampling=surfaceSampling(body,model,this,compiled);if(body.sampling?.offscreen)return null;body.maxPixelSize=body.sampling?this.unit*this.camera.zoom*MAX_WORLD_TEXEL:null;return body;
  }

 waterOwners(){return new Set([...this.viewCreatures.map(c=>'creature:'+c.id),...(this.viewArms??[]).map(a=>'arm:'+a.id),...[...this.waterInstances.keys()].filter(id=>id.startsWith('island:'))]);}
 prepareViewEntities({state,before,alpha}){this.viewCreatures=[...(state.creatures??[]),...sharkFormCreatures(state)].filter(c=>c.hp>0).map(c=>interpolateCreature(before.creatures?.find(p=>p.id===c.id)??c,c,alpha));}
 collectWaterTerrain(state,u){
  if(this.overview)return;
  for(const entry of this.terrainFoundations.sync(state.map)){const body=foundationWaterBody(entry,this);if(body)this.waterInstances.set(body.id,body);}
  for(const island of terrainView(state,this.viewBefore??state,this.terrainAlpha??1)){
   const body=this.waterBody('island:'+island.id,island.model,island,terrainElevation(island,this.seaLevelAt(island)),u/32*island.scale);
   if(body){const base=this.terrainFoundations.entries.get(island.id)?.geometry;if(base)body.seabed=base.seabed;this.waterInstances.set(body.id,body);}
  }
 }
 drawWaterEntities({state,u}){
  this.waterInstances.clear();const ctx=this.ctx;
  if(this.overview){this.waterBodies.prepare([],null,state.time,new Set());return;}
  this.collectWaterTerrain(state,u);for(const body of this.waterInstances.values())this.waterBodies.request(this.painter,ctx,body);
  for(const c of this.viewCreatures){const extent=this.creatureExtents.get(c.speciesId);if(!extent)continue;const body=this.waterBody('creature:'+c.id,creatureFrameKey(c),c,c.z,c.length*u/extent);if(body){this.waterInstances.set(body.id,body);this.waterBodies.request(this.painter,ctx,body);}}
  const reflection=this.waterReflection(state);this.waterBodies.prepare([...this.waterInstances.values()],reflection,state.time,this.waterOwners());
  ctx.save();this.clipAboveWaterHulls();for(const body of this.waterInstances.values())this.waterBodies.draw(ctx,body,'under');ctx.restore();
 }
 drawWorldEntities({state,items,u}){if(this.overview)return;for(const island of state.map.islands??[]){const body=this.waterInstances.get('island:'+island.id);if(body)items.push({depth:this.project(island.x,island.y).y,draw:()=>this.waterBodies.draw(this.ctx,body,'above')});}for(const c of this.viewCreatures){const body=this.waterInstances.get('creature:'+c.id),p=this.project(c.x,c.y,this.seaLevelAt(c));if(!body)continue;items.push({depth:this.project(c.x,c.y).y,draw:()=>{this.ctx.save();this.clipAboveWaterHulls(c);this.waterBodies.draw(this.ctx,body,'above');this.ctx.restore();if(c.attackAt!==null){this.ctx.strokeStyle='#f3a364';this.ctx.lineWidth=2;this.ctx.beginPath();this.ctx.ellipse(p.x,p.y,c.length*u*.6,c.width*u*.45,0,0,Math.PI*2);this.ctx.stroke();}}});}}
 aimAt(x,y){const base=super.aimAt(x,y);if(this.perspectiveActive||this.underground)return base;const zero=this.unproject(x,y),a={x:zero.x+100,y:zero.y-100,z:200},b={x:zero.x-50,y:zero.y+50,z:-100};let first=Infinity,point=base;for(const c of this.viewCreatures){const t=marineBodyHit(a,b,c);if(t!==null&&t<first&&(base.z<=this.seaLevelAt(base)+.05||200-300*t>base.z)){first=t;point={x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z-300*t};}}return point;}
}
