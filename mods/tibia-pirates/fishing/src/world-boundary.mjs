const EPS=1e-9;
export const validBoundary=code=>Number.isInteger(code)&&code>=0&&code<=10&&(code&3)!==3&&(code&12)!==12;
export const boundaryOffset=(code=0)=>[(code&1?-.375:code&2?.375:0),(code&4?-.375:code&8?.375:0)];

/** Tibia stores the wall in the outer tile; its visible ground contact is on the right/bottom edge. */
export function sourceBoundaryCode(mask){return ((mask&5)?2:0)|((mask&10)?8:0)||10;}
export function assignWallBoundaries(layout){for(const r of layout)if(r.mask!==undefined)r.boundary=sourceBoundaryCode(r.mask);return layout;}

/** Move the centre/junction, retaining tile-edge connections and quarter-tile thickness. */
export function boundaryPrisms(boxes,code=0){
 const [dx,dy]=boundaryOffset(code),shift=(v,d)=>v===0||v===1?v:v+d;
 return boxes.map(([l,n,r,s,b,t])=>[shift(l,dx),shift(n,dy),shift(r,dx),shift(s,dy),b,t]).filter(b=>b[2]-b[0]>1e-7&&b[3]-b[1]>1e-7);
}

/** Trim exposed top faces only; the thin supporting slab remains beneath the wall bases. */
export function trimFloorTop(rect,cuts){
 if(!Array.isArray(rect)||rect.length!==4||!rect.every(Number.isFinite)||rect[2]<=0||rect[3]<=0)throw Error('Invalid floor rectangle.');let pieces=[[...rect]];
 for(const c of cuts){if(!Array.isArray(c)||c.length<4||!c.slice(0,4).every(Number.isFinite)||c[2]<0||c[3]<0)throw Error('Invalid floor footprint cut.');pieces=pieces.flatMap(r=>{const x=Math.max(r[0],c[0]),y=Math.max(r[1],c[1]),X=Math.min(r[0]+r[2],c[0]+c[2]),Y=Math.min(r[1]+r[3],c[1]+c[3]);if(X-x<=EPS||Y-y<=EPS)return [r];return [[r[0],r[1],x-r[0],r[3]],[X,r[1],r[0]+r[2]-X,r[3]],[x,r[1],X-x,y-r[1]],[x,Y,X-x,r[1]+r[3]-Y]].filter(b=>b[2]>EPS&&b[3]>EPS);});}
 return pieces;
}
