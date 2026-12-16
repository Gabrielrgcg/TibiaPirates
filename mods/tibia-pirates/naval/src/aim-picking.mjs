const radians=Math.PI/180;
const rotation=(rx=0,ry=0,rz=0)=>({cx:Math.cos(rx),sx:Math.sin(rx),cy:Math.cos(ry),sy:Math.sin(ry),cz:Math.cos(rz),sz:Math.sin(rz)});
function inverseRotate(p,r){
 const x=r.cz*p.x+r.sz*p.y,y=-r.sz*p.x+r.cz*p.y,z=p.z;
 const qx=r.cy*x-r.sy*z,qz=r.sy*x+r.cy*z;
 return {x:qx,y:r.cx*y+r.sx*qz,z:-r.sx*y+r.cx*qz};
}
const recipes=new WeakMap();
export function prepareRecipePick(ship,piece,model,parts,heading){
 let byParts=recipes.get(model);if(!byParts){byParts=new WeakMap();recipes.set(model,byParts);}
 let geometry=byParts.get(parts);
 if(!geometry){const o=model.options;geometry={scale:(o.scale??1)/32,rotation:rotation(o.rx*radians,o.ry*radians,o.rz*radians),parts:parts.map(p=>({point:p,rotation:rotation(p.rx*radians,p.ry*radians,p.rz*radians),half:{x:p.sx/2,y:p.sy/2,z:p.sz/2}}))};byParts.set(parts,geometry);}
 const c=Math.cos(ship.heading),s=Math.sin(ship.heading);
 return {geometry,rotation:rotation(0,0,heading),base:{x:ship.x+piece.x*c-piece.y*s,y:ship.y+piece.x*s+piece.y*c,z:piece.z+(ship.heave??0)}};
}
export function rayBox(origin,direction,half){
 let entry=0,exit=Infinity;for(const key of ['x','y','z']){
  if(Math.abs(direction[key])<1e-12){if(Math.abs(origin[key])>half[key])return null;continue;}
  const a=(-half[key]-origin[key])/direction[key],b=(half[key]-origin[key])/direction[key];entry=Math.max(entry,Math.min(a,b));exit=Math.min(exit,Math.max(a,b));if(entry>exit)return null;
 }return entry;
}
/** P45 picking uses the same posed recipe solids as both renderers. */
export function pickRecipe(ray,ship,piece,model,parts,heading){
 return pickPreparedRecipe(ray,prepareRecipePick(ship,piece,model,parts,heading));
}
export function pickPreparedRecipe(ray,{geometry,rotation:heading,base}){
 const {scale}=geometry;
 const transform=(p,vector=false)=>{
  const local=inverseRotate(vector?p:{x:p.x-base.x,y:p.y-base.y,z:p.z-base.z},heading);
  const rotated=inverseRotate(local,geometry.rotation);return {x:rotated.x/scale,y:rotated.y/scale,z:rotated.z/scale};
 };
 const a=transform(ray.origin),d=transform(ray.direction,true);let first=Infinity;
 for(const {point:p,rotation,half} of geometry.parts){
  const origin=inverseRotate({x:a.x-p.x,y:a.y-p.y,z:a.z-p.z},rotation),direction=inverseRotate(d,rotation);
  const t=rayBox(origin,direction,half);if(t!==null)first=Math.min(first,t);
 }return Number.isFinite(first)?first:null;
}
