import {compileSurfaceModel} from './surface-compat.mjs';
import damageModels from '../assets/damage/models.json' with {type:'json'};
import constructionModels from '../assets/ship-construction/models.json' with {type:'json'};
import oarModels from '../assets/oars/models.json' with {type:'json'};
import {shoalModels} from './shoal-models.mjs';
import {floatingIceModels} from './iceberg-models.mjs';
import {oarModelAtPose,oarLockModel,oarPose} from './oars.mjs';

export function compileShipSurfaces(models){
 const compiled=new Map();
 for(const group of [models,damageModels,constructionModels,shoalModels,floatingIceModels])for(const [key,value]of Object.entries(group))compiled.set(key,compileSurfaceModel(value));
 for(const [key,model]of Object.entries(oarModels)){
  compiled.set(key,compileSurfaceModel(oarModelAtPose(model,oarPose())));
  compiled.set(key+'-lock',compileSurfaceModel(oarLockModel(model)));
 }
 for(const material of ['rope','chain']){
  const model=models[`anchor-${material}`];if(model)compiled.set(`anchor-${material}-windlass`,compileSurfaceModel({...model,scene:{...model.scene,parts:model.scene.parts.filter(p=>/^(Windlass|Rode drum|Hand crank|Crank grip)/.test(p.name))}}));
 }
 compiled.set('repair-chest',compileSurfaceModel(damageModels['repair-chest']));return compiled;
}
