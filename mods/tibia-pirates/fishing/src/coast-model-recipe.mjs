import {modelVolumes} from './coast-world.mjs';
import {LAND_SLAB_THICKNESS} from '../../naval/src/land-surfaces.mjs';

function encoded(p){const runs=[];let last=-1;for(let i=0;i<p.length;i+=4){const color=(p[i]+p[i+1]*256+p[i+2]*65536+p[i+3]*16777216)>>>0;if(color===last)runs[runs.length-2]++;else{runs.push(1,color);last=color;}}return {width:32,height:32,runs};}
export function coastModelRecipe(model,faces,name){
 const boxes=modelVolumes(model),scene={version:2,parts:[],groups:[{id:'base',name}],mirrors:[],textures:faces.map((p,i)=>({id:'face:'+i,image:encoded(p)}))};
 const add=(b,index)=>{const [x,y,X,Y,z,Z]=b;scene.parts.push({kind:'Cube',id:'part:'+index,name:name+' '+index,group:'base',visible:true,locked:false,operation:'Add',x:((x+X)/2-.5)*32,y:(.5-(y+Y)/2)*32,z:(z+Z)/2*32,sx:(X-x)*32,sy:(Y-y)*32,sz:(Z-z)*32,rx:0,ry:0,rz:0,color:0xffaaaaaa,material:{mapping:'flat',top:'face:0',front:'face:1',side:model<22?'face:1':'face:2',min:{x:0,y:0,z:0},max:{x:1,y:1,z:1},flipX:false}});};
 if(model<22)boxes.forEach(add);else if(model===23){
  for(const side of [-1,1]){add([side<0?0:.5,0,side<0?.5:1,1,0,LAND_SLAB_THICKNESS],scene.parts.length);const p=scene.parts.at(-1);p.x=side*8;p.z=5.6;p.sx=Math.hypot(16,11.2);p.sz=LAND_SLAB_THICKNESS*32;p.ry=side*Math.atan2(11.2,16)*180/Math.PI;}
 }else add([0,0,1,1,0,LAND_SLAB_THICKNESS],0);
 const options={camera:'Tibia oblique',scale:1,shade:20,outline:false,frameCount:1,angle:0,resultName:name};
 return {version:1,tool:'surface-model',name,scene,options};
}
