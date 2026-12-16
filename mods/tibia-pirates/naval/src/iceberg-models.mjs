import {icebergShapes} from './iceberg-shapes.mjs';
import calibration from '../assets/icebergs/buoyancy.json' with {type:'json'};
import {ICE_BUOYANCY} from './ice-buoyancy.mjs';

export {ICE_BUOYANCY};
export const iceProfiles=calibration.models;
// Bake the measured density waterline into the actual solids used by both renderers.
export const floatingIceModels=Object.fromEntries(Object.entries(icebergShapes).map(([id,model])=>[id,{...model,scene:{...model.scene,
  parts:model.scene.parts.map(p=>({...p,z:Number((p.z-iceProfiles[id].waterlineZ).toFixed(6))}))}}]));
export const icebergModels=Object.fromEntries(Object.entries(floatingIceModels).filter(([id])=>id.startsWith('iceberg-')));
export const icePlateModels=Object.fromEntries(Object.entries(floatingIceModels).filter(([id])=>!id.startsWith('iceberg-')));
export function icePlacement({id,model,sizeM,x=0,y=0,heading=0,fieldId}={}){
  if(!Object.hasOwn(iceProfiles,model)||!Number.isFinite(sizeM)||sizeM<ICE_BUOYANCY.minSizeM||sizeM>ICE_BUOYANCY.maxSizeM)throw new RangeError('Choose an ice model and a size from 1 to 50 metres.');
  const scale=sizeM/iceProfiles[model].horizontalSizeM;
  return {id,fieldId,kind:'iceberg',shape:model.startsWith('ice-plate')?'plate':model.startsWith('ice-path')?'path':'berg',model,sizeM,scale,x,y,z:0,heading,exposedFraction:ICE_BUOYANCY.exposedFraction};
}
