import * as T from '../../naval/vendor/three/three.module.min.js';
import {mergeGeometries} from '../../naval/vendor/three/utils/BufferGeometryUtils.js';

export function buildQuiver(){
 const pieces=[];
 function paint(geometry,color,x,y,z){
  geometry.translate(x,y,z);
  const rgb=new T.Color(color),colors=new T.Float32BufferAttribute(new Float32Array(geometry.attributes.position.count*3),3);
  for(let i=0;i<colors.count;i++)colors.setXYZ(i,rgb.r,rgb.g,rgb.b);
  geometry.setAttribute('color',colors);pieces.push(geometry);
 }
 // Tapered leather case with bound ends and a recessed, dark mouth.
 paint(new T.CylinderGeometry(.145,.092,.67,8),0x945939,0,-.025,0);
 paint(new T.CylinderGeometry(.098,.093,.05,8),0x573527,0,-.34,0);
 paint(new T.CylinderGeometry(.139,.136,.035,8),0xcc9554,0,.18,0);
 paint(new T.CylinderGeometry(.152,.15,.055,8),0xc3874a,0,.305,0);
 paint(new T.CylinderGeometry(.127,.127,.01,8),0x35271e,0,.33,0);

 for(const [x,z,top,lean] of [[-.074,-.022,.62,.14],[0,.048,.72,0],[.074,-.025,.65,-.14]]){
  const length=top-.30;
  const shaft=new T.CylinderGeometry(.012,.012,length,5).rotateZ(lean);
  paint(shaft,0xcb9655,x-length*Math.sin(lean)/2,.30+length*Math.cos(lean)/2,z);
  const tipX=x-length*Math.sin(lean),tipY=.30+length*Math.cos(lean);
  for(const side of [-1,1]){
   const feather=new T.BoxGeometry(.029,.107,.02).rotateZ(lean-side*.29);
   paint(feather,side===1?0xf0dfad:0xc1a57c,tipX+side*.022,tipY-.046,z);
  }
 }
 const geometry=mergeGeometries(pieces);geometry.name='Arrow quiver';
 for(const piece of pieces)piece.dispose();
 const material=new T.MeshLambertMaterial({vertexColors:true,flatShading:true});
 return {frames:[{at:0,geometry,material,tip:new T.Vector3(0,1,0)}]};
}
