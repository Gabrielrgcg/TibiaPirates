import {heroKit} from './hero-loadout.mjs';
import * as THREE from '../vendor/three/three.module.min.js';
/** Original brass-and-walnut flintlock, shared by all purchased pistol builds. */
export class HandheldModel{
 constructor(instance){
  this.root=new THREE.Group();this.root.name='Equipped pistol';this.root.visible=false;
  this.arm=instance.rest.find(r=>r.bone.name==='RightArm');this.hand=instance.rest.find(r=>r.bone.name==='RightHand');this.active=false;
  this.rotation=new THREE.Quaternion();this.axis=new THREE.Vector3(1,0,0);this.geometries=[];
  this.materials=[new THREE.MeshLambertMaterial({color:0x704327}),new THREE.MeshLambertMaterial({color:0xbba76d}),new THREE.MeshLambertMaterial({color:0x353d41})];
  for(const [size,position,m]of [[[.13,.32,.12],[0,-.1,0],0],[[.15,.13,.46],[0,.08,-.17],1],[[.08,.08,.51],[0,.1,-.2],2]]){const g=new THREE.BoxGeometry(...size);this.geometries.push(g);const mesh=new THREE.Mesh(g,this.materials[m]);mesh.position.set(...position);this.root.add(mesh);}
  if(this.hand){this.hand.bone.add(this.root);instance.root.updateMatrixWorld(true);this.hand.bone.getWorldQuaternion(this.rotation).invert();this.root.quaternion.copy(this.rotation);}
 }
 restore(){if(this.active&&this.arm)this.arm.bone.quaternion.copy(this.arm.quaternion);this.active=false;}
 update(actor,now){
  this.root.visible=heroKit(actor.heroId).weapon==='pistol'&&!actor.hammer&&!actor.dead&&!actor.water&&!actor.stationId;
  const elapsed=now/1000-(actor.handheld?.firedAt??-100),attacking=elapsed>=0&&elapsed<.4;
  if(!this.arm||actor.dead||actor.hammer||actor.stationId)return;
  if(attacking){const swing=Math.sin(elapsed/.4*Math.PI);this.arm.bone.quaternion.multiply(this.rotation.setFromAxisAngle(this.axis,this.root.visible?-1.2-.2*swing:-1.4*swing));this.active=true;}
 }
 dispose(){this.root.removeFromParent();for(const g of this.geometries)g.dispose();for(const m of this.materials)m.dispose();}
}
