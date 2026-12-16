import * as T from '../vendor/three/three.module.min.js';
import {clone} from '../vendor/three/utils/SkeletonUtils.js';

const sampledMotion=new WeakMap();
function legLength(bones){
 let length=0,count=0;
 for(const side of ['Left','Right']){
  const chain=['UpLeg','Leg','Foot'].map(name=>bones.get(side+name));
  if(chain.some(b=>!b))continue;
  const points=chain.map(b=>b.getWorldPosition(new T.Vector3()));
  length+=points[0].distanceTo(points[1])+points[1].distanceTo(points[2]);count++;
 }
 return count?length/count:0;
}
function sampleMotion(source){
 if(sampledMotion.has(source))return sampledMotion.get(source);
 const scene=clone(source.scene);let mesh;scene.traverse(o=>{if(o.isSkinnedMesh)mesh=o;});scene.updateMatrixWorld(true);
 const bones=new Map(mesh.skeleton.bones.map(b=>[b.name,b])),hip=bones.get('Hips'),origin=hip.getWorldPosition(new T.Vector3());
 const rest=new Map([...bones].map(([name,b])=>[name,b.getWorldQuaternion(new T.Quaternion()).invert()])),length=legLength(bones),mixer=new T.AnimationMixer(scene),clips=[];
 try{
  for(const clip of source.clips){
   const times=[...new Set([0,clip.duration,...clip.tracks.flatMap(t=>Array.from(t.times))])].sort((a,b)=>a-b),frames=[];
   const action=mixer.clipAction(clip);action.reset().setLoop(T.LoopOnce,1);action.clampWhenFinished=true;action.play();
   for(const time of times){
    mixer.setTime(time);scene.updateMatrixWorld(true);
    frames.push({rotations:new Map([...bones].map(([name,b])=>[name,b.getWorldQuaternion(new T.Quaternion()).multiply(rest.get(name)).normalize()])),translation:hip.getWorldPosition(new T.Vector3()).sub(origin)});
   }
   clips.push({name:clip.name,duration:clip.duration,times,frames});mixer.stopAllAction();
  }
 }finally{mixer.uncacheRoot(scene);mesh.skeleton.dispose();}
 const result={clips,length};sampledMotion.set(source,result);return result;
}

/** Both assets use game world axes; bone-local axes and spine chains can differ. */
export function outfitClips(source,bones){
 const motion=sampleMotion(source),byName=new Map(bones.map(b=>[b.name,b])),hip=byName.get('Hips'),length=legLength(byName),scale=motion.length>0&&length>0?length/motion.length:1;
 const rest=new Map(bones.map(b=>[b.name,b.getWorldQuaternion(new T.Quaternion())])),ordered=[];
 const visit=b=>{ordered.push(b);for(const child of b.children)if(child.isBone)visit(child);};visit(hip);
 return motion.clips.map(clip=>{
  const values=new Map(ordered.map(b=>[b.name,[]])),positions=[];
  for(const frame of clip.frames){
   const worlds=new Map();
   for(const bone of ordered){
    const parent=worlds.get(bone.parent.name),delta=frame.rotations.get(bone.name),world=delta?delta.clone().multiply(rest.get(bone.name)):(parent??new T.Quaternion()).clone().multiply(bone.quaternion);
    worlds.set(bone.name,world);const local=parent?parent.clone().invert().multiply(world):world;
    local.normalize().toArray(values.get(bone.name),values.get(bone.name).length);
   }
   hip.position.clone().addScaledVector(frame.translation,scale).toArray(positions,positions.length);
  }
  // Authored joint offsets remain fixed: translating child joints tears rigid outfit pieces apart.
  const tracks=ordered.map(b=>new T.QuaternionKeyframeTrack(b.name+'.quaternion',clip.times,values.get(b.name)));
  tracks.push(new T.VectorKeyframeTrack('Hips.position',clip.times,positions));return new T.AnimationClip(clip.name,clip.duration,tracks);
 });
}
