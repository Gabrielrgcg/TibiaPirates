const identity=()=>new Float64Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
export function multiplyTransforms(a,b){
 const out=new Float64Array(16);
 for(let c=0;c<4;c++)for(let r=0;r<4;r++)out[c*4+r]=a[r]*b[c*4]+a[4+r]*b[c*4+1]+a[8+r]*b[c*4+2]+a[12+r]*b[c*4+3];
 return out;
}
export function localTransform({x=0,y=0,z=0,yaw=0,pitch=0,roll=0,scale=1}={}){
 const c=Math.cos(yaw),s=Math.sin(yaw),p=Math.cos(pitch),q=Math.sin(pitch),r=Math.cos(roll),t=Math.sin(roll);
 return new Float64Array([c*p*scale,s*p*scale,-q*scale,0,(c*q*t-s*r)*scale,(s*q*t+c*r)*scale,p*t*scale,0,(c*q*r+s*t)*scale,(s*q*r-c*t)*scale,p*r*scale,0,x,y,z,1]);
}
export const interpolateAngle=(before,after,alpha)=>before+(((after-before+Math.PI)%(Math.PI*2)+Math.PI*2)%(Math.PI*2)-Math.PI)*alpha;

/** Lazy parent/local composition: unchanged branches retain their matrices. */
export class AssemblyTransforms{
 constructor(definitions){
  this.nodes=new Map();this.channels=new Map();this.builds=0;this.serial=0;
  for(const d of definitions){if(this.nodes.has(d.id))throw Error('Duplicate assembly node');const node={...d,local:new Float64Array(d.local??identity()),pose:identity(),revision:++this.serial};this.nodes.set(d.id,node);if(d.channel){if(this.channels.has(d.channel))throw Error('Duplicate assembly channel');this.channels.set(d.channel,node);}}
  const visit=(node,path=new Set())=>{if(path.has(node))throw Error('Assembly cycle');if(node.checked)return;if(node.parentId!==undefined){const parent=this.nodes.get(node.parentId);if(!parent)throw Error('Missing assembly parent');path.add(node);visit(parent,path);path.delete(node);}node.checked=true;};
  for(const node of this.nodes.values())visit(node);
 }
 setLocal(id,value){const node=this.nodes.get(id);if(!node)throw Error('Unknown assembly node');if(value.some((v,i)=>v!==node.local[i])){node.local=new Float64Array(value);node.revision=++this.serial;}}
 setPose(channel,pose){const node=this.channels.get(channel);if(!node)throw Error('Unknown assembly channel');const key=[pose.x??0,pose.y??0,pose.z??0,pose.yaw??0,pose.pitch??0,pose.roll??0,pose.scale??1].join(':');if(node.poseKey===key)return;node.poseKey=key;node.pose=localTransform(pose);node.revision=++this.serial;}
 world(id){
  const node=this.nodes.get(id);if(!node)throw Error('Unknown assembly node');const parent=node.parentId===undefined?null:this.nodes.get(node.parentId);const parentWorld=parent?this.world(parent.id):null;
  if(!node.world||node.applied!==node.revision||node.parentRevision!==(parent?.worldRevision??0)){
   const local=multiplyTransforms(node.local,node.pose);node.world=parentWorld?multiplyTransforms(parentWorld,local):local;node.applied=node.revision;node.parentRevision=parent?.worldRevision??0;node.worldRevision=++this.serial;this.builds++;
  }return node.world;
 }
}
