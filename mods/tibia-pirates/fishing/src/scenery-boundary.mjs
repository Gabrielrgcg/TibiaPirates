import {sourceBoundaryCode} from './world-boundary.mjs';

export const isMountain=id=>id>=873&&id<=878||id>=903&&id<=913||id>=4468&&id<=4513||id===4826||id===4827;
export const isBoundaryScenery=id=>id>=1516&&id<=1531||isMountain(id);

export function sceneryBoundaryAxes(id,b){
 if(!isBoundaryScenery(id))return 0;
 if([1516,1517,1520,1524,1525,1528,1529].includes(id))return 10;
 if([1518,1519,1521,1526,1527].includes(id))return 5;
 if(id>=1516&&id<=1531)return 15;
 const width=b[3]-b[0],depth=b[5]-b[2];if(width<.6&&depth<.6)return 15;return width<depth*.6?5:depth<width*.6?10:15;
}

/** The supporting footprint excludes overhanging caps and floating sprite-relief details. */
export function sceneryFootprint(mesh){
 const b=mesh.bounds,p=mesh.positions,foot=[Infinity,Infinity,-Infinity,-Infinity];
 for(let i=0;i<p.length;i+=3)if(p[i+1]<=b[1]+.0001){foot[0]=Math.min(foot[0],p[i]);foot[1]=Math.min(foot[1],p[i+2]);foot[2]=Math.max(foot[2],p[i]);foot[3]=Math.max(foot[3],p[i+2]);}
 if(!foot.every(Number.isFinite))throw Error('Boundary model has no supporting footprint.');return foot;
}

/** Bake the native right/bottom contact anchor; preserve authored geometry, UVs and normals. */
export function alignBoundaryModels(meshes){
 const records=[];
 for(const [id,m]of meshes){const axes=sceneryBoundaryAxes(id,m.bounds);if(!axes)continue;const before=[...m.bounds],foot=sceneryFootprint(m),code=sourceBoundaryCode(axes),alongX=id===1528?.75:id===1529?.25:.5;
  const offset=[axes&5?1-foot[2]:alongX-(before[0]+before[3])/2,-before[1],axes&10?1-foot[3]:.5-(before[2]+before[5])/2].map(n=>Math.abs(n)<1e-6?0:n);
  if(offset.some(Boolean)){for(let i=0;i<m.positions.length;i++)m.positions[i]=Math.fround(m.positions[i]+offset[i%3]);m.bounds=before.map((n,i)=>Math.fround(n+offset[i%3]));records.push({id,axes,code,offset,before,after:[...m.bounds],footprint:sceneryFootprint(m)});}
  m.bounds[1]=0;delete m.boundary;
 }return {version:3,anchor:'native-right-bottom',records};
}
