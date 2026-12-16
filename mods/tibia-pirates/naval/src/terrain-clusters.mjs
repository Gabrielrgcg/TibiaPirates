export function seededTerrainRandom(seed){let value=seed>>>0;return ()=>{value=(value+0x6d2b79f5)>>>0;let n=Math.imul(value^value>>>15,1|value);n^=n+Math.imul(n^n>>>7,61|n);return ((n^n>>>14)>>>0)/4294967296;};}

/** Distance from a solid's origin to its convex boundary along a ray; one pass over its edges. */
export function radialReach(outline,angle){
  const dx=Math.cos(angle),dy=Math.sin(angle);let distance=Infinity;
  for(let i=0;i<outline.length;i++){
    const a=outline[i],b=outline[(i+1)%outline.length],nx=b.y-a.y,ny=a.x-b.x,denominator=nx*dx+ny*dy;
    if(denominator>1e-10)distance=Math.min(distance,(nx*a.x+ny*a.y)/denominator);
  }
  if(!Number.isFinite(distance)||distance<=0)throw RangeError('Terrain footprint must contain its placement origin.');
  return distance;
}

/** Bounded local placement only; existing solids, colliders and seabed bases do the rendering. */
export function growCluster({pieces,shape='mound',seed=860,reach=p=>p.radius}){
  if(!Array.isArray(pieces)||pieces.length<1||pieces.length>7||pieces.some(p=>!Number.isFinite(p.radius)||p.radius<=0)||!['single','mound','chain','crescent','ridge'].includes(shape))throw RangeError('Invalid terrain cluster.');
  const rng=seededTerrainRandom(seed),rotation=rng()*Math.PI*2,result=[];
  for(const [i,piece]of pieces.entries()){
    let x=0,y=0;
    if(i){
      const parent=shape==='mound'?result[0]:result[i-1];
      const angle=rotation+(shape==='mound'?(i-1)*Math.PI*2/(pieces.length-1):shape==='crescent'?(i-1)*.42:shape==='ridge'?(i%2?.32:-.32):0)+(rng()-.5)*.16;
      const step=(reach(parent,angle)+reach(piece,angle+Math.PI))*.88;
      x=parent.x+Math.cos(angle)*step;y=parent.y+Math.sin(angle)*step;
    }
    result.push({...piece,x,y});
  }
  const left=Math.min(...result.map(p=>p.x-p.radius)),right=Math.max(...result.map(p=>p.x+p.radius)),bottom=Math.min(...result.map(p=>p.y-p.radius)),top=Math.max(...result.map(p=>p.y+p.radius));
  return result.map(p=>({...p,x:p.x-(left+right)/2,y:p.y-(bottom+top)/2}));
}
