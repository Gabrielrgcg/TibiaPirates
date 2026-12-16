import * as THREE from '../../naval/vendor/three/three.module.min.js';
import {RopeRibbonBuffer,ropeAtlas} from './rope-pattern.mjs';

export class RopePatternMesh{
 constructor(scene,opacityShader){
  this.buffer=new RopeRibbonBuffer();this.camera={x:0,y:0,z:0};this.geometry=new THREE.BufferGeometry();
  for(const [name,array,size]of [['position',this.buffer.positions,3],['uv',this.buffer.uv,2],['color',this.buffer.colors,3],['opacity',this.buffer.opacity,1]])this.geometry.setAttribute(name,new THREE.BufferAttribute(array,size).setUsage(THREE.DynamicDrawUsage));
  this.geometry.setIndex(new THREE.BufferAttribute(this.buffer.indices,1));this.geometry.setDrawRange(0,0);
  this.texture=new THREE.DataTexture(ropeAtlas(),8,24);this.texture.wrapS=THREE.RepeatWrapping;this.texture.magFilter=THREE.NearestFilter;this.texture.minFilter=THREE.NearestFilter;this.texture.colorSpace=THREE.SRGBColorSpace;this.texture.needsUpdate=true;
  this.material=new THREE.MeshBasicMaterial({map:this.texture,vertexColors:true,side:THREE.DoubleSide,transparent:true,depthWrite:false,forceSinglePass:true});this.material.onBeforeCompile=opacityShader;
  this.mesh=new THREE.Mesh(this.geometry,this.material);this.mesh.frustumCulled=false;this.mesh.renderOrder=2;scene.add(this.mesh);
 }
 begin(camera){this.buffer.reset();this.camera.x=camera.position.x;this.camera.y=-camera.position.z;this.camera.z=camera.position.y;}
 add(line,color,alphaA,alphaB){this.buffer.add(line,this.camera,color,alphaA,alphaB);}
 finish(){for(const attribute of Object.values(this.geometry.attributes)){attribute.clearUpdateRanges();attribute.addUpdateRange(0,this.buffer.count*4*attribute.itemSize);attribute.needsUpdate=true;}this.geometry.setDrawRange(0,this.buffer.count*6);}
 dispose(){this.mesh.removeFromParent();this.geometry.dispose();this.material.dispose();this.texture.dispose();}
}
