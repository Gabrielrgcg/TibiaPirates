import {compileSurfaceModel} from './surface-compat.mjs';
import {surfaceModelAtPose} from './surface-pose.mjs';
import {damageVariant} from './damage-visuals.mjs';
import {navalSurfaceModel,usesNavalOutline} from './naval-outline.mjs';

/** Static recipe solids survive raster-heading changes; articulated poses remain current. */
export class SurfaceGeometryCache {
  constructor(models){this.models=models;this.builds=0;this.hits=0;this.clear();}
  clear(){this.plain=new WeakMap();this.contours=new WeakMap();}
  prewarm(kinds,{milliseconds=2,limit=2,now=()=>performance.now()}={}){
    const start=now();let prepared=0;
    for(const kind of kinds){
      const base=this.models.get(kind);
      if(!base||!usesNavalOutline(kind)||this.contours.has(base.model))continue;
      if(prepared>=limit||now()-start>=milliseconds)break;
      this.get(kind,{contours:true});prepared++;
    }
    return prepared;
  }
  get(kind,{pose,damage=[],contours=false}={}){
    const base=this.models.get(kind);
    let model=damage.length?damageVariant(kind,damage):null;
    if(pose){
      model=surfaceModelAtPose(model??base.model,pose);this.builds++;
      return compileSurfaceModel(contours?navalSurfaceModel(kind,model):model);
    }
    if(!model&&!contours)return base;
    model??=base.model;
    const cache=contours&&usesNavalOutline(kind)?this.contours:this.plain;
    let compiled=cache.get(model);
    if(compiled){this.hits++;return compiled;}
    compiled=compileSurfaceModel(contours?navalSurfaceModel(kind,model):model);
    cache.set(model,compiled);this.builds++;return compiled;
  }
}
