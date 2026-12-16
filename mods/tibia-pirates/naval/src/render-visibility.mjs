/** Bounds use logical pixels throughout; backing resolution never changes visibility. */
export function screenBoundsVisible(view,left,top,right,bottom,padding=2){
 const width=Number.isFinite(view.width)?view.width:Infinity,height=Number.isFinite(view.height)?view.height:Infinity;
 return right>=-padding&&left<=width+padding&&bottom>=-padding&&top<=height+padding;
}
export function spriteVisible(view,raster,x,y,scale){
 return screenBoundsVisible(view,x-raster.x*scale,y-raster.y*scale,x+(raster.size-raster.x)*scale,y+(raster.size-raster.y)*scale);
}
export function worldBoxVisible(view,min,max,padding=2){
 const a=view.project(min.x,max.y,max.z),b=view.project(max.x,min.y,min.z);
 return screenBoundsVisible(view,a.x,a.y,b.x,b.y,padding);
}
export function worldRadiusVisible(view,p,radius,zRadius=radius,padding=2){
 return worldBoxVisible(view,{x:p.x-radius,y:p.y-radius,z:(p.z??0)-zRadius},{x:p.x+radius,y:p.y+radius,z:(p.z??0)+zRadius},padding);
}
/** A curve lies within the hull of its endpoints/control points. */
export function screenPathVisible(view,points,padding=2){
 let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
 for(const p of points){left=Math.min(left,p.x);right=Math.max(right,p.x);top=Math.min(top,p.y);bottom=Math.max(bottom,p.y);}
 return screenBoundsVisible(view,left,top,right,bottom,padding);
}
