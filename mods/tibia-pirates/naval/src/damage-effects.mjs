import { fractureRecipes } from './component-damage.mjs';
import { compileWreckGeometry } from './wreck-geometry.mjs';
import { rotateWreckPoint } from './sinking.mjs';

const palette={wood:[.65,.4,.19],metal:[.66,.72,.73],cloth:[.87,.81,.65],fiber:[.68,.55,.34]};
const random=seed=>{let n=seed>>>0;return()=>{n=(1664525*n+1013904223)>>>0;return n/4294967296;};};
const vertexSource=`
attribute vec3 aPosition; attribute vec3 aColour;
attribute vec3 iAxis0; attribute vec3 iAxis1; attribute vec3 iAxis2;
attribute vec3 iOffset; attribute float iAlpha; attribute vec3 iTint;
uniform vec3 uProjection; uniform vec2 uSize; uniform vec2 uCamera;
varying vec4 colour;
void main(){
  vec3 p=iAxis0*aPosition.x+iAxis1*aPosition.y+iAxis2*aPosition.z+iOffset;
  vec2 pixel=uProjection.xy+vec2(p.x-p.z*.5,-p.y-p.z*.5)*uProjection.z;
  gl_Position=vec4(pixel.x/uSize.x*2.0-1.0,1.0-pixel.y/uSize.y*2.0,-(p.x-uCamera.x-p.y+uCamera.y+p.z*2.0)/256.0,1.0);
  colour=vec4(aColour*iTint,iAlpha);
}`;
const fragmentSource='precision mediump float; varying vec4 colour; void main(){gl_FragColor=colour;}';
const particleData=new Float32Array([-1,0,0,1,1,1, 1,0,0,1,1,1, 0,0,3,1,1,1]);

export class DamageEffects {
  constructor({clock=()=>performance.now()}={}){
    this.clock=clock;this.finishedAt=null;this.fragments=[];this.particles=[];this.seen=new Set();this.meshes=new Map();
    this.gpu=null;this.attempted=false;this.lastTime=0;this.buffer=new Float32Array(0);
    this.particleMesh={data:particleData,pivot:{x:0,y:0,z:0},radius:3,buffer:null};
  }
  mesh(kind,fragment){
    const key=kind+':'+fragment.id;if(this.meshes.has(key)){const entry=this.meshes.get(key);this.meshes.delete(key);this.meshes.set(key,entry);return entry;}
    const recipe=fractureRecipes[kind].model,parts=fragment.parts.map(i=>recipe.scene.parts[i]);
    const visible=parts.length>24?parts.toSorted((a,b)=>b.sx*b.sy*b.sz-a.sx*a.sy*a.sz).slice(0,24):parts;
    const model={...recipe,scene:{...recipe.scene,parts:visible}};
    const geometry=compileWreckGeometry({components:[],cannons:[],harpoons:[],fittings:{anchors:[]}},new Map([['fragment',{model}]]),
      [{kind:'fragment',x:0,y:0,z:0,rotation:0}],{radialSegments:8,sphereRings:4,sphereSegments:6});
    const scale=recipe.options.scale/32,pivot={x:fragment.pivot.x*scale,y:fragment.pivot.y*scale,z:fragment.pivot.z*scale},data=new Float32Array(geometry.vertices.length/10*6);
    let radius=0;const bounds={left:Infinity,right:-Infinity,bottom:Infinity,top:-Infinity,low:Infinity,high:-Infinity};
    for(let i=0,j=0;i<geometry.vertices.length;i+=10,j+=6){const v=geometry.vertices,x=v[i]-pivot.x,y=v[i+1]-pivot.y,z=v[i+2]-pivot.z;
      data.set([x,y,z,v[i+6]*.8,v[i+7]*.8,v[i+8]*.8],j);radius=Math.max(radius,Math.hypot(x,y,z));
      bounds.left=Math.min(bounds.left,x);bounds.right=Math.max(bounds.right,x);bounds.bottom=Math.min(bounds.bottom,y);bounds.top=Math.max(bounds.top,y);bounds.low=Math.min(bounds.low,z);bounds.high=Math.max(bounds.high,z);
    }
    const entry={data,pivot,radius,bounds,buffer:null};
    if(this.meshes.size>=64){const oldest=this.meshes.keys().next().value,old=this.meshes.get(oldest);if(old.buffer)this.gpu?.gl.deleteBuffer(old.buffer);this.meshes.delete(oldest);}
    this.meshes.set(key,entry);return entry;
  }
  reset(){this.fragments=[];this.particles=[];this.seen.clear();this.finishedAt=null;this.lastTime=0;}
  receive(state){
    if(state.time<this.lastTime)this.reset();this.lastTime=state.time;
    if(state.phase==='finished')this.finishedAt??=this.clock();else this.finishedAt=null;
    const now=state.time+(this.finishedAt===null?0:(this.clock()-this.finishedAt)/1000);this.visualTime=now;
    const events=[...(state.events??[]).filter(e=>e.type==='component-break'),...(state.effects??[]).filter(e=>e.kind==='material-hit')];
    for(const e of events){const id=`${e.type??e.kind}:${e.id}`;if(this.seen.has(id))continue;this.seen.add(id);if(this.seen.size>512)this.seen.delete(this.seen.values().next().value);
      const age=e.type?state.time-e.time:e.age??0;if(age>4)continue;
      const rng=random(e.seed??e.id),direction=e.direction??{x:1,y:0},born=now-age;
      if(e.type==='component-break'){
        const recipe=fractureRecipes[e.model];if(!recipe)continue;
        let fragments=recipe.fragments.filter(f=>f.role===e.role);
        if(e.assemblyRoles){const parts=[...new Set(recipe.fragments.filter(f=>e.assemblyRoles.includes(f.role)).flatMap(f=>f.parts))],pivot={x:0,y:0,z:0};
          for(const i of parts)for(const axis of ['x','y','z'])pivot[axis]+=recipe.model.scene.parts[i][axis]/parts.length;
          fragments=parts.length?[{id:e.role+'-assembly-'+e.assemblyRoles.toSorted().join('-'),role:e.role,parts,pivot,material:'wood'}]:[];
        }
        for(const fragment of fragments)this.fragments.push({born,x:e.originX??e.x,y:e.originY??e.y,z:e.z??.85,heading:e.heading??0,kind:e.model,fragment,
          vx:direction.x*(1+rng()*2)+(rng()-.5),vy:direction.y*(1+rng()*2)+(rng()-.5),vz:1.5+rng()*2,spin:(rng()-.5)*3});
      }else for(let i=0;i<6;i++)this.particles.push({born,x:e.x,y:e.y,z:e.z??.9,vx:direction.x*(1+rng()*3)+(rng()-.5)*3,vy:direction.y*(1+rng()*3)+(rng()-.5)*3,vz:1+rng()*2,material:e.material??'wood',size:.025+rng()*.035});
    }
    this.fragments=this.fragments.filter(f=>now-f.born<4).slice(-16);this.particles=this.particles.filter(p=>now-p.born<1.2).slice(-128);
  }
  init(){
    if(this.attempted)return;this.attempted=true;
    const canvas=document.createElement('canvas'),gl=canvas.getContext('webgl',{alpha:true,antialias:false,premultipliedAlpha:false});
    if(!gl||typeof gl.createShader!=='function')return;
    const program=gl.createProgram(),shaders=[];
    for(const[type,source]of [[gl.VERTEX_SHADER,vertexSource],[gl.FRAGMENT_SHADER,fragmentSource]]){
      const shader=gl.createShader(type);shaders.push(shader);gl.shaderSource(shader,source);gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){for(const s of shaders)gl.deleteShader(s);gl.deleteProgram(program);return;}gl.attachShader(program,shader);
    }
    gl.linkProgram(program);for(const s of shaders)gl.deleteShader(s);if(!gl.getProgramParameter(program,gl.LINK_STATUS)){gl.deleteProgram(program);return;}
    const attributes=Object.fromEntries(['aPosition','aColour','iAxis0','iAxis1','iAxis2','iOffset','iAlpha','iTint'].map(k=>[k,gl.getAttribLocation(program,k)]));
    const uniforms=Object.fromEntries(['uProjection','uSize','uCamera'].map(k=>[k,gl.getUniformLocation(program,k)]));
    this.gpu={canvas,gl,program,attributes,uniforms,instances:gl.createBuffer(),instancing:gl.getExtension('ANGLE_instanced_arrays')};
  }
  draw(ctx,state,host){
    this.receive(state);if(!this.fragments.length&&!this.particles.length)return;this.init();
    const batches=new Map(),fallback=[],origin=host.project(0,0,0),unit=host.unit?host.unit*host.camera.zoom:Math.abs(host.project(1,0,0).x-origin.x);
    let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
    const add=(mesh,axes,offset,alpha,tint,material)=>{
      const p=host.project(offset.x,offset.y,offset.z),radius=mesh.radius*unit*2+2;
      if(p.x+radius<0||p.x-radius>host.width||p.y+radius<0||p.y-radius>host.height)return;
      left=Math.min(left,p.x-radius);right=Math.max(right,p.x+radius);top=Math.min(top,p.y-radius);bottom=Math.max(bottom,p.y+radius);
      if(!this.gpu){fallback.push({mesh,axes,offset,alpha,tint,material});return;}
      if(!batches.has(mesh))batches.set(mesh,[]);batches.get(mesh).push(...axes.flatMap(v=>[v.x,v.y,v.z]),offset.x,offset.y,offset.z,alpha,...tint);
    };
    for(const f of this.fragments){const age=this.visualTime-f.born,mesh=this.mesh(f.kind,f.fragment),pivot=rotateWreckPoint(mesh.pivot,{roll:0,pitch:0,yaw:f.heading}),pose={roll:f.spin*age,pitch:age*.65,yaw:f.heading+f.spin*age*.3};
      const axes=[{x:1,y:0,z:0},{x:0,y:1,z:0},{x:0,y:0,z:1}].map(p=>rotateWreckPoint(p,pose));
      add(mesh,axes,{x:f.x+pivot.x+f.vx*Math.min(age,1),y:f.y+pivot.y+f.vy*Math.min(age,1),z:Math.max(.06,f.z+pivot.z+f.vz*age-4.9*age*age)},Math.min(1,(4-age)*2),[1,1,1],f.fragment.material);
    }
    for(const p of this.particles){const age=this.visualTime-p.born;add(this.particleMesh,[{x:p.size,y:0,z:0},{x:0,y:p.size,z:0},{x:0,y:0,z:p.size}],
      {x:p.x+p.vx*age,y:p.y+p.vy*age,z:Math.max(.03,p.z+p.vz*age-4.9*age*age)},1-age/1.2,palette[p.material]??palette.wood,p.material);}
    if(left===Infinity)return;
    if(!this.gpu){this.drawFallback(ctx,fallback,host);return;}
    left=Math.max(0,Math.floor(left));top=Math.max(0,Math.floor(top));right=Math.min(host.width,Math.ceil(right));bottom=Math.min(host.height,Math.ceil(bottom));
    const width=right-left,height=bottom-top,{gl,canvas,program,attributes:a,uniforms:u,instances,instancing}=this.gpu,dpr=host.dpr??1;
    const w=Math.ceil(width*dpr),h=Math.ceil(height*dpr);if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
    gl.viewport(0,0,w,h);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.enable(gl.DEPTH_TEST);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.useProgram(program);
    gl.uniform3f(u.uProjection,origin.x-left,origin.y-top,unit);gl.uniform2f(u.uSize,width,height);gl.uniform2f(u.uCamera,host.camera.x,host.camera.y);
    const instanceAttributes=[['iAxis0',3,0],['iAxis1',3,12],['iAxis2',3,24],['iOffset',3,36],['iAlpha',1,48],['iTint',3,52]];
    for(const[mesh,data]of batches){
      if(!mesh.buffer){mesh.buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,mesh.buffer);gl.bufferData(gl.ARRAY_BUFFER,mesh.data,gl.STATIC_DRAW);}else gl.bindBuffer(gl.ARRAY_BUFFER,mesh.buffer);
      gl.enableVertexAttribArray(a.aPosition);gl.vertexAttribPointer(a.aPosition,3,gl.FLOAT,false,24,0);gl.enableVertexAttribArray(a.aColour);gl.vertexAttribPointer(a.aColour,3,gl.FLOAT,false,24,12);
      if(instancing){
        if(this.buffer.length<data.length)this.buffer=new Float32Array(Math.ceil(data.length/256)*256);this.buffer.set(data);
        gl.bindBuffer(gl.ARRAY_BUFFER,instances);gl.bufferData(gl.ARRAY_BUFFER,this.buffer.subarray(0,data.length),gl.DYNAMIC_DRAW);
        for(const[name,size,offset]of instanceAttributes){gl.enableVertexAttribArray(a[name]);gl.vertexAttribPointer(a[name],size,gl.FLOAT,false,64,offset);instancing.vertexAttribDivisorANGLE(a[name],1);}
        instancing.drawArraysInstancedANGLE(gl.TRIANGLES,0,mesh.data.length/6,data.length/16);
        for(const[name]of instanceAttributes){instancing.vertexAttribDivisorANGLE(a[name],0);gl.disableVertexAttribArray(a[name]);}
      }else{
        for(const[name]of instanceAttributes)gl.disableVertexAttribArray(a[name]);
        for(let i=0;i<data.length;i+=16){for(const[name,size,offset]of instanceAttributes){const j=i+offset/4;if(size===1)gl.vertexAttrib1f(a[name],data[j]);else gl.vertexAttrib3f(a[name],data[j],data[j+1],data[j+2]);}gl.drawArrays(gl.TRIANGLES,0,mesh.data.length/6);}
      }
    }
    ctx.drawImage(canvas,left,top,width,height);
  }
  drawFallback(ctx,items,host){
    const faces=[],transform=(v,item)=>({x:item.offset.x+item.axes[0].x*v.x+item.axes[1].x*v.y+item.axes[2].x*v.z,y:item.offset.y+item.axes[0].y*v.x+item.axes[1].y*v.y+item.axes[2].y*v.z,z:item.offset.z+item.axes[0].z*v.x+item.axes[1].z*v.y+item.axes[2].z*v.z});
    for(const item of items){
      let polygons;
      if(item.mesh===this.particleMesh)polygons=[[{x:-1,y:0,z:0},{x:1,y:0,z:0},{x:0,y:0,z:3}]];
      else{const b=item.mesh.bounds,corners=[];for(const z of [b.low,b.high])for(const y of [b.bottom,b.top])for(const x of [b.left,b.right])corners.push({x,y,z});
        polygons=[[0,1,3,2],[4,6,7,5],[0,4,5,1],[2,3,7,6],[0,2,6,4],[1,5,7,3]].map(indices=>indices.map(i=>corners[i]));}
      for(const poly of polygons){const world=poly.map(p=>transform(p,item));faces.push({points:world.map(p=>host.project(p.x,p.y,p.z)),depth:world.reduce((v,p)=>v+p.x-p.y+p.z*2,0)/world.length,colour:item.mesh===this.particleMesh?item.tint:palette[item.material]??palette.wood,alpha:item.alpha});}
    }
    faces.sort((a,b)=>a.depth-b.depth);ctx.save();for(const face of faces){ctx.globalAlpha=face.alpha;ctx.fillStyle=`rgb(${face.colour.map(v=>Math.round(v*255)).join(',')})`;ctx.beginPath();face.points.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();ctx.fill();}ctx.restore();
  }
  dispose(){if(this.gpu){const{gl,instances,program}=this.gpu;for(const mesh of [...this.meshes.values(),this.particleMesh])if(mesh.buffer)gl.deleteBuffer(mesh.buffer);gl.deleteBuffer(instances);gl.deleteProgram(program);gl.getExtension('WEBGL_lose_context')?.loseContext();}this.gpu=null;this.reset();this.meshes.clear();this.buffer=new Float32Array(0);}
}
