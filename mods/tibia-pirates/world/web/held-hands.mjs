export const isTorchStage=id=>Number.isInteger(id)&&id>=2050&&id<=2056;

export function allowedEquipmentSlots(def){
 if(!def)return [];
 const slots=def.slot==='hand'||def.slot==='shield'?['left','right']:def.slot?[def.slot]:[];
 if(def.pickupable!==false&&!slots.includes('ammo'))slots.push('ammo');
 return slots;
}

export function heldHands(items){
 const equipped={};
 for(const {slot,type} of items){
  if(slot==='left'||slot==='right')equipped[slot]=type;
  else if(slot==='ammo')equipped.back=type;
 }
 return equipped;
}
