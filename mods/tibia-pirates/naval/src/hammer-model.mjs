import * as THREE from '../vendor/three/three.module.min.js';
import {hammerSwing} from './repair-hammer.mjs';

/** Original low-poly shipwright's mallet. Geometry is authored here; no bitmap asset. */
export class RepairHammerModel{
 constructor(instance){
  this.instance=instance;this.root=new THREE.Group();this.root.name='Repair hammer';this.root.visible=false;
  this.materials=[new THREE.MeshLambertMaterial({color:0x81532f,flatShading:true}),new THREE.MeshLambertMaterial({color:0x82939c,flatShading:true}),new THREE.MeshLambertMaterial({color:0xc6a664,flatShading:true})];
  this.geometries=[];
  const box=(size,position,material)=>{const geometry=new THREE.BoxGeometry(...size);this.geometries.push(geometry);const mesh=new THREE.Mesh(geometry,this.materials[material]);mesh.position.set(...position);this.root.add(mesh);};
  box([.095,.7,.095],[0,.22,0],0);box([.5,.23,.25],[0,.55,0],1);box([.08,.25,.27],[0,.55,0],2);box([.11,.14,.11],[0,-.06,0],2);
  this.arm=instance.rest.find(r=>r.bone.name==='RightArm');this.forearm=instance.rest.find(r=>r.bone.name==='RightForeArm');this.hand=instance.rest.find(r=>r.bone.name==='RightHand');
  this.rotation=new THREE.Quaternion();this.axis=new THREE.Vector3(1,0,0);this.active=false;
  // Orient the grip in the hand's bind space, rather than inheriting an arbitrary GLB bone axis.
  if(this.hand){this.hand.bone.add(this.root);instance.root.updateMatrixWorld(true);this.hand.bone.getWorldQuaternion(this.rotation).invert();this.root.quaternion.copy(this.rotation);}
 }
 restore(){if(!this.active)return;for(const r of [this.arm,this.forearm,this.hand])if(r)r.bone.quaternion.copy(r.quaternion);this.active=false;}
 update(actor,now){
  const on=Boolean((actor.hammer||actor.itemSlot===3&&actor.hammerEnabled)&&!actor.dead&&!actor.water&&!actor.knockdown&&!actor.krakenMotion&&!actor.krakenGrab);this.root.visible=on;
  if(!on||!this.hand)return;
  const swing=actor.hammer?hammerSwing(now/1000-actor.hammer.startedAt):.15;
  // Apply absolute offsets after locomotion has posed the bones, never accumulate frame rotations.
  for(const [r,angle]of [[this.arm,-1.1+1.55*swing],[this.forearm,-.35-.65*swing]])if(r)r.bone.quaternion.multiply(this.rotation.setFromAxisAngle(this.axis,angle));
  this.active=true;
 }
 dispose(){this.root.removeFromParent();for(const g of this.geometries)g.dispose();for(const m of this.materials)m.dispose();}
}
