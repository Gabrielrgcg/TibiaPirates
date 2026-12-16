// First-party numeric data contract, mirrored independently in ModelEditor.
// No artwork, editor document, runtime module path or executable code crosses it.
const finite=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max;
const reach=p=>Math.max(p.run,p.run+Math.max(0,1.705-p.fall)/(p.fall/p.run));
export function validateShoreProfile(p){
 if(!p||Object.keys(p).some(k=>!['format','version','run','fall','seaLevel','samples','reach'].includes(k))||p?.format!=='pirates-shoreline-profile'||p.version!==1||!finite(p.run,.125,4)||!finite(p.fall,.001,24)||!finite(p.seaLevel,-8,8)||!Array.isArray(p.samples)||p.samples.length!==65||!finite(p.reach,p.run,8)||Math.abs(p.reach-reach(p))>1e-6)throw Error('Invalid shoreline profile or shoreline reach exceeds 8 m.');
 let previous=-1;for(const q of p.samples){if(!Array.isArray(q)||q.length!==2||!finite(q[0],0,p.run)||!finite(q[1],-p.fall,p.fall*2)||q[0]<=previous)throw Error('Invalid shoreline profile samples.');previous=q[0];}
 if(p.samples[0][0]!==0||p.samples[0][1]!==0||Math.abs(p.samples[64][0]-p.run)>1e-8||Math.abs(p.samples[64][1]-p.fall)>1e-8)throw Error('Invalid shoreline profile endpoints.');return p;
}
export function exportShoreProfile(c,{bounded=true}={}){
 if(!c||!finite(c.width,4,128)||!finite(c.inclination,1,80)||!finite(c.seaLevel,-256,256)||!Array.isArray(c.handles)||c.handles.length!==2||c.handles.some(p=>!Array.isArray(p)||p.length!==2||!finite(p[0],0,1)||!finite(p[1],-.5,1.5))||c.handles[0][0]>c.handles[1][0])throw Error('Invalid authored shoreline curve.');
 const run=c.width/32,fall=run*Math.tan(c.inclination*Math.PI/180),[a,b]=c.handles;
 const samples=Array.from({length:65},(_,i)=>{const t=i/64,s=1-t,x=3*s*s*t*a[0]+3*s*t*t*b[0]+t*t*t,y=s*s*s+3*s*s*t*a[1]+3*s*t*t*b[1];return [x*run,(1-y)*fall];});
 const p={format:'pirates-shoreline-profile',version:1,run,fall,seaLevel:c.seaLevel/32,samples};p.reach=reach(p);return bounded?validateShoreProfile(p):p;
}
export function profileHeight(p,distance,ground,water){
 let drop;if(distance<=0)drop=0;else if(distance>=p.run)drop=p.fall+(distance-p.run)*p.fall/p.run;
 else{let lo=0,hi=p.samples.length-1;while(hi-lo>1){const mid=(lo+hi)>>1;if(p.samples[mid][0]>distance)hi=mid;else lo=mid;}const a=p.samples[lo],b=p.samples[hi],t=(distance-a[0])/(b[0]-a[0]);drop=a[1]+(b[1]-a[1])*t;}
 return Math.min(ground,Math.max(water-.5,ground-drop));
}

/** Preserve clamp crossings; simplify only vertically redundant samples (at most 2 mm). */
export function profileLevels(p,depth=1.705){
 const raw=[...p.samples];if(p.reach>p.run)raw.push([p.reach,p.fall+(p.reach-p.run)*p.fall/p.run]);
 const points=[];for(let i=0;i<raw.length;i++){const a=raw[i],b=raw[i+1];points.push([a[0],Math.max(0,Math.min(depth,a[1]))]);if(!b)continue;const crossings=[];for(const h of [0,depth])if((a[1]-h)*(b[1]-h)<0)crossings.push([a[0]+(b[0]-a[0])*(h-a[1])/(b[1]-a[1]),h]);points.push(...crossings.sort((a,b)=>a[0]-b[0]));}
 const chosen=new Set([0,points.length-1]),split=(lo,hi)=>{const a=points[lo],b=points[hi];let worst=.002,index=-1;for(let i=lo+1;i<hi;i++){const q=points[i],error=Math.abs(q[1]-a[1]-(b[1]-a[1])*(q[0]-a[0])/(b[0]-a[0]));if(error>worst){worst=error;index=i;}}if(index>=0){chosen.add(index);split(lo,index);split(index,hi);}};split(0,points.length-1);return [...chosen].sort((a,b)=>a-b).map(i=>points[i][0]);
}
