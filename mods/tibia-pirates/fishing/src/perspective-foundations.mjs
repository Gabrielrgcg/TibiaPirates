import * as THREE from '../../naval/vendor/three/three.module.min.js';

/** Static 64 m chunks share one material and never join the per-frame instance uploads. */
export class PerspectiveFoundations{
  constructor(scene,sourceMaterial){
    this.scene=scene;this.chunks=[];this.revision=-1;
    this.material=sourceMaterial.clone();this.material.vertexColors=true;this.material.onBeforeCompile=sourceMaterial.onBeforeCompile;
    this.material.defines={...this.material.defines,TERRAIN_TRANSLUCENT:1};this.material.transparent=true;this.material.depthWrite=false;
  }
  sync(entries,revision){
    if(revision===this.revision)return;
    this.clear();this.revision=revision;const groups=new Map();
    for(const entry of entries){const {island}=entry,key=Math.floor(island.x/64)+':'+Math.floor(island.y/64);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(entry);}
    for(const entries of groups.values()){
      const positions=[],colors=[],owners=[],seabeds=[];
      for(const {id,island,geometry} of entries){
        for(let i=0;i<geometry.positions.length;i+=3){positions.push(island.x+geometry.positions[i],geometry.positions[i+2],-island.y-geometry.positions[i+1]);seabeds.push(geometry.seabed);}
        colors.push(...geometry.colors);const owner={type:'terrain',islandId:id};for(let i=0;i<geometry.positions.length/9;i++)owners.push(owner);
      }
      const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
      geometry.setAttribute('seabed',new THREE.Float32BufferAttribute(seabeds,1));
      // Vertex colours, like the authored solids, are specified in sRGB.
      const color=new THREE.Color();for(let i=0;i<colors.length;i+=3){color.setRGB(colors[i],colors[i+1],colors[i+2],THREE.SRGBColorSpace);colors[i]=color.r;colors[i+1]=color.g;colors[i+2]=color.b;}
      geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));geometry.computeVertexNormals();geometry.computeBoundingBox();geometry.computeBoundingSphere();
      const mesh=new THREE.Mesh(geometry,this.material);mesh.userData.waterBed=true;mesh.userData.foundationOwners=owners;mesh.userData.owner={type:'terrain'};
      this.scene.add(mesh);this.chunks.push(mesh);
    }
  }
  clear(){for(const mesh of this.chunks){mesh.removeFromParent();mesh.geometry.dispose();}this.chunks.length=0;}
  dispose(){this.clear();this.material.dispose();}
}
