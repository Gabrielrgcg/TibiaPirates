import {segmentCircle} from '../../naval/src/component-damage.mjs';
/** Earliest planar sweep against a finite capsule, including a collapsed/vertical bone. */
export function sweepCapsule(start,end,a,b,r){
 let first=Infinity;for(const p of [a,b]){const h=segmentCircle(start,end,p,r);if(h)first=Math.min(first,h.entry);}
 const dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy);if(length<1e-8)return first;
 const convert=p=>({x:((p.x-a.x)*dx+(p.y-a.y)*dy)/length,y:((p.y-a.y)*dx-(p.x-a.x)*dy)/length});
 const p=convert(start),q=convert(end);let near=0,far=1;
 for(const [axis,lo,hi]of[['x',0,length],['y',-r,r]]){const d=q[axis]-p[axis];if(Math.abs(d)<1e-9){if(p[axis]<lo||p[axis]>hi)return first;}else{const t1=(lo-p[axis])/d,t2=(hi-p[axis])/d;near=Math.max(near,Math.min(t1,t2));far=Math.min(far,Math.max(t1,t2));}}
 return near<=far?Math.min(first,near):first;
}
