import { fractureRecipes, pieceDamageId, componentRole, componentObject } from './component-damage.mjs';
const variants = new Map();
const masks = new WeakMap(), empty = Object.freeze([]);
export function brokenRoles(ship,piece){
  if(!ship.components)return empty;
  let entry=masks.get(ship.components);
  if(!entry||entry.revision!==ship.damageRevision){entry={revision:ship.damageRevision,objects:new Map()};
    for(const c of ship.components)if(c.destroyed){const id=componentObject(c);if(!entry.objects.has(id))entry.objects.set(id,[]);entry.objects.get(id).push(componentRole(c));}
    for(const roles of entry.objects.values())roles.sort();masks.set(ship.components,entry);
  }
  return entry.objects.get(pieceDamageId(piece))??empty;
}
export function damageVariant(kind,roles=[]){
  if(!roles.length)return null;
  const key=`${kind}:${roles.join(',')}`;if(variants.has(key))return variants.get(key);
  const entry=fractureRecipes[kind];if(!entry)return null;
  const hidden=new Set(roles),parts=entry.model.scene.parts.filter(p=>!hidden.has(p.group)||p.remnant);
  const model={...entry.model,scene:{...entry.model.scene,parts}};
  if(variants.size>=96)variants.delete(variants.keys().next().value);variants.set(key,model);return model;
}
export const damageVariantCount=()=>variants.size;
export function clearDamageVariants(){variants.clear();}
