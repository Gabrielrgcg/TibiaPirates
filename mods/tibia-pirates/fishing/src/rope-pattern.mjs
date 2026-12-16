import {pixelContext} from '../../naval/src/pixel-canvas.mjs';
// Original pixel tiles. X repeats along the guide; Y spans its normal.
const palette=['#00000000','#58402aff','#89603aff','#b58a52ff','#ddbb7bff','#f1dba1ff'];
export const ROPE_PATTERNS=Object.freeze([
 {name:'fine',width:8,height:4,metres:.035,repeat:.32,minPixels:1,rows:['22222222','34533453','45334533','11111111']},
 {name:'medium',width:8,height:6,metres:.075,repeat:.48,minPixels:1.8,rows:['12211221','23422342','34533453','45334533','34223422','21122112']},
 {name:'thick',width:8,height:8,metres:.14,repeat:.64,minPixels:2.8,rows:['11221122','22342234','33453345','44534453','55335533','43224322','32113211','11111111']},
].map(p=>Object.freeze({...p,rows:Object.freeze(p.rows)})));
export const ropePattern=kind=>ROPE_PATTERNS[kind==='rope'?2:kind==='mesh'?0:1];
export function ropePixels(pattern){
 const bytes=new Uint8Array(pattern.width*pattern.height*4);
 for(let y=0;y<pattern.height;y++)for(let x=0;x<pattern.width;x++){
  const hex=palette[Number(pattern.rows[y][x])].slice(1),at=(y*pattern.width+x)*4;
  for(let c=0;c<4;c++)bytes[at+c]=parseInt(hex.slice(c*2,c*2+2),16);
 }
 return bytes;
}
export function ropeAtlas(){
 const bytes=new Uint8Array(8*24*4);
 for(let i=0;i<3;i++){const p=ROPE_PATTERNS[i];bytes.set(ropePixels(p),i*8*8*4);}
 return bytes;
}

/** One camera-facing strip per existing segment, never one object per braid. Naval coordinates. */
export class RopeRibbonBuffer{
 constructor(capacity=660){
  this.capacity=capacity;this.count=0;
  this.positions=new Float32Array(capacity*12);this.uv=new Float32Array(capacity*8);
  this.colors=new Float32Array(capacity*12);this.opacity=new Float32Array(capacity*4);
  this.indices=new Uint16Array(capacity*6);
  for(let i=0;i<capacity;i++)this.indices.set([i*4,i*4+1,i*4+2,i*4+2,i*4+1,i*4+3],i*6);
 }
 reset(){this.count=0;}
 add(line,camera,color,alphaA,alphaB){
  if(this.count===this.capacity)return false;
  const {a,b}=line,p=ropePattern(line.kind),dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z,length=Math.hypot(dx,dy,dz);
  if(length<1e-8)return false;
  const vx=camera.x-(a.x+b.x)/2,vy=camera.y-(a.y+b.y)/2,vz=camera.z-(a.z+b.z)/2;
  let nx=dy*vz-dz*vy,ny=dz*vx-dx*vz,nz=dx*vy-dy*vx,norm=Math.hypot(nx,ny,nz);
  if(norm<1e-8){nx=-dy;ny=dx;nz=0;norm=Math.hypot(nx,ny);if(norm<1e-8){nx=1;ny=0;norm=1;}}
  const scale=p.metres/(2*norm);nx*=scale;ny*=scale;nz*=scale;
  const at=this.count*4,band=ROPE_PATTERNS.indexOf(p)*8,u=(line.distance??0)/p.repeat;
  for(let k=0;k<4;k++){
   const point=k<2?a:b,side=k%2?-1:1,o=(at+k)*3;
   this.positions[o]=point.x+nx*side;this.positions[o+1]=point.z+nz*side;this.positions[o+2]=-(point.y+ny*side);
   this.colors[o]=color[0];this.colors[o+1]=color[1];this.colors[o+2]=color[2];
   this.uv[(at+k)*2]=u+(k<2?0:length/p.repeat);this.uv[(at+k)*2+1]=(band+.5+(k%2)*(p.height-1))/24;
   this.opacity[at+k]=k<2?alphaA:alphaB;
  }
  this.count++;return true;
 }
}

export class CanvasRopePatterns{
 constructor(){this.patterns=new Map();}
 draw(ctx,line,a,b,style,pixelsPerMetre){
  const p=ropePattern(line.kind);let fill=this.patterns.get(p);
  if(!fill){const canvas=document.createElement('canvas');canvas.width=p.width;canvas.height=p.height;const c=pixelContext(canvas),image=c.createImageData(p.width,p.height);image.data.set(ropePixels(p));c.putImageData(image,0,0);fill=ctx.createPattern(canvas,'repeat');this.patterns.set(p,fill);}
  const length=Math.hypot(b.x-a.x,b.y-a.y),world=Math.hypot(line.b.x-line.a.x,line.b.y-line.a.y,line.b.z-line.a.z);
  if(length<.01||world<1e-8)return;
  const scaleX=length/world*p.repeat/p.width,height=Math.max(p.minPixels,p.metres*pixelsPerMetre),phase=((line.distance??0)/p.repeat*p.width)%p.width;
  ctx.save();ctx.globalAlpha=style.alpha;ctx.imageSmoothingEnabled=false;ctx.translate(a.x,a.y);ctx.rotate(Math.atan2(b.y-a.y,b.x-a.x));ctx.scale(scaleX,height/p.height);ctx.translate(-phase,-p.height/2);ctx.fillStyle=fill;ctx.fillRect(phase,0,length/scaleX+.25,p.height);
  if(line.ratio>.7){ctx.globalAlpha=.35;ctx.fillStyle=style.css;ctx.fillRect(phase,0,length/scaleX,p.height);}
  ctx.restore();
 }
 dispose(){this.patterns.clear();}
}
