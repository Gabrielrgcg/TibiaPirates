import {pixelContext} from './pixel-canvas.mjs';
import {outlineOpacity} from './naval-outline.mjs';
import {waterAppearance,WATER_ATTENUATION,SUBMERGED_ALPHA,decodeHeight,seabedFade,SEABED_FADE_GLSL} from './water-material.mjs';
import {waterAtlasWindow} from './water-atlas.mjs';
const LIMIT=32*1024*1024,ATLAS=2048;
const vertex=`attribute vec2 aCorner; uniform vec4 uCrop; varying vec2 vUV; void main(){vUV=mix(uCrop.xy,uCrop.zw,aCorner);gl_Position=vec4(aCorner.x*2.-1.,1.-aCorner.y*2.,0.,1.);}`;
const fragment=`precision highp float;
varying vec2 vUV;
uniform sampler2D uColour,uHeight,uGlints;
uniform vec2 uRange,uPivot,uImage;
uniform float uModelScale,uWorldScale,uZ,uOpacity,uLayer,uHasGlints,uOutline;
uniform float uSeabed;
uniform vec3 uPlane;
uniform vec4 uDest,uReflection;
${SEABED_FADE_GLSL}
void main(){
 vec4 base=texture2D(uColour,vUV); if(base.a<.001)discard;
 vec2 bytes=texture2D(uHeight,vUV).rg*255.;
 float localZ=uRange.x+(bytes.r*256.+bytes.g)/65535.*uRange.y;
 vec2 screen=(vUV*uImage-uPivot)/uModelScale;
 vec2 local=vec2(screen.x+localZ*.5,-screen.y-localZ*.5)*uWorldScale;
 float height=uZ+localZ*uWorldScale-(uPlane.x+dot(uPlane.yz,local));
 float contour=step(.5,texture2D(uHeight,vUV).b);
 if(contour>.5)base.a*=uLayer<.5?0.:uOutline*smoothstep(0.,.06,height);
 float under=1.-smoothstep(-.04,.04,height),depth=max(0.,-height);
 float part=uLayer<.5?under:1.-under;
 float alpha=base.a*part*uOpacity*(uLayer<.5?${SUBMERGED_ALPHA}*exp(-depth*${WATER_ATTENUATION}):1.);
 if(uSeabed>-999.0)alpha*=seabedFade(height,uPlane.x+dot(uPlane.yz,local)-uSeabed);
 if(alpha<.002)discard;
 vec3 colour=base.rgb;
 if(uLayer<.5){
   colour=mix(vec3(.035,.18,.23),colour*vec3(.48,.82,.86),exp(-depth*.12));
   vec2 uv=(uDest.xy+vUV*uDest.zw-uReflection.xy)/uReflection.zw;
   if(uHasGlints>.5&&uv.x>=0.&&uv.y>=0.&&uv.x<=1.&&uv.y<=1.){
     vec4 glint=texture2D(uGlints,uv);colour=mix(colour,glint.rgb,glint.a*.45);
   }
 }
 float foam=(1.-smoothstep(.025,.09,abs(height)))*.35*(1.-contour);
 colour=mix(colour,vec3(.65,.85,.81),foam);
 gl_FragColor=vec4(colour*alpha,alpha);
}`;
const makeCanvas=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c;};
const nextPower=v=>2**Math.ceil(Math.log2(Math.max(1,v)));

/** One texture cache and atlas for every water-crossing body; Z only changes uniforms. */
export class WaterBodyRenderer{
  constructor({useGPU=true}={}){this.useGPU=useGPU;this.frames=new Map();this.latest=new Map();this.fallbacks=new Map();this.tiles=new Map();this.gpuFrames=new Map();this.gpuBytes=0;this.bytes=0;this.uploads=0;this.gpu=null;this.attempted=false;this.preparedMs=0;}
  capture(key,result){
    if(!result.surface)return;
    if(this.active&&!result.slots.some(slot=>this.active.has(slot)))return;
    if(!this.frames.has(key)){
      const frame={...result,bytes:result.width*result.height*8};this.frames.set(key,frame);this.bytes+=frame.bytes;
    }
    for(const slot of result.slots)this.latest.set(slot,key);
    while(this.bytes>LIMIT){const oldest=this.frames.keys().next().value;this.remove(oldest);}
  }
  remove(key){
    const frame=this.frames.get(key);if(!frame)return;
    this.bytes-=frame.bytes;this.frames.delete(key);
    for(const [slot,k] of this.latest)if(k===key)this.latest.delete(slot);
  }
  request(painter,ctx,body){
    this.viewport=painter.viewport??null;
    this.active?.add(body.id);
    if(body.procedural){
      const {key,raster}=body.procedural;
      if(!this.frames.has(key))this.capture(key,{...raster(),key,slots:[body.id]});
      else this.latest.set(body.id,key);
      return;
    }
    if(!this.latest.has(body.id)){const prior=painter.latest.get(body.id);if(prior)painter.removeRaster(prior.key);}
    painter.draw(ctx,body.kind,body.degrees,body.x,body.y,body.scale,body.opacity??1,body.id,body.family??body.kind,body.pose??null,[],true,null,body.sampling??null);
  }
  init(){
    if(this.attempted)return;this.attempted=true;if(!this.useGPU)return;
    const canvas=makeCanvas(1,1),gl=canvas.getContext('webgl',{alpha:true,antialias:false,premultipliedAlpha:true,preserveDrawingBuffer:true});
    if(!gl||typeof gl.createShader!=='function')return;
    const program=gl.createProgram(),shaders=[];let corners,glints;
    try{
      for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
        const shader=gl.createShader(type);shaders.push(shader);gl.shaderSource(shader,source);gl.compileShader(shader);
        if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));gl.attachShader(program,shader);
      }
      gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
      corners=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,corners);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([0,0,1,0,0,1,0,1,1,0,1,1]),gl.STATIC_DRAW);
      const names=['uColour','uHeight','uGlints','uRange','uPivot','uImage','uModelScale','uWorldScale','uZ','uOpacity','uLayer','uPlane','uDest','uReflection','uHasGlints','uCrop','uOutline','uSeabed'];
      glints=gl.createTexture();this.gpu={canvas,gl,program,corners,glints,uniforms:Object.fromEntries(names.map(n=>[n,gl.getUniformLocation(program,n)])),corner:gl.getAttribLocation(program,'aCorner'),max:Math.min(ATLAS,gl.getParameter(gl.MAX_TEXTURE_SIZE))};
      this.uploadTexture(glints,1,1,new Uint8Array(4),2);
      canvas.addEventListener?.('webglcontextlost',event=>{event.preventDefault();this.gpu=null;this.gpuFrames.clear();this.gpuBytes=0;this.tiles.clear();});
    }catch{if(corners)gl.deleteBuffer(corners);if(glints)gl.deleteTexture(glints);gl.deleteProgram(program);}
    finally{for(const shader of shaders)gl.deleteShader(shader);}
  }
  uploadTexture(texture,width,height,pixels,unit){
    const {gl}=this.gpu;gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,width,height,0,gl.RGBA,gl.UNSIGNED_BYTE,pixels);this.uploads++;
  }
  reflectionView(water,view){
    const mask=water?.mask;if(!mask?.view)return null;
    const old=mask.view,scale=view.unit*view.camera.zoom/(old.unit*old.camera.zoom),u=view.unit*view.camera.zoom;
    return {canvas:mask.canvas,key:water.lastMask,x:view.width/2+(old.camera.x-view.camera.x)*u-old.width/2*scale,
      y:view.height*.53+view.camera.offsetY+(view.camera.y-old.camera.y)*u-(old.height*.53+old.camera.offsetY)*scale,width:old.width*scale,height:old.height*scale};
  }
  prepare(bodies,reflection=null,time=0,owners=null){
    const start=performance.now();if(bodies.length)this.init();this.tiles.clear();this.shadedPixels=this.uncroppedPixels=0;this.fallbackActive=new Set();this.reflection=reflection;
    const active=owners??new Set(bodies.map(b=>b.id));
    this.active=active;
    for(const slot of this.latest.keys())if(!active.has(slot))this.latest.delete(slot);
    for(const [slot,saved] of this.fallbacks)if(!active.has(slot)){saved.under.width=saved.above.width=0;this.fallbacks.delete(slot);}
    for(const [key,frame] of this.frames)if(!frame.slots.some(slot=>active.has(slot)))this.remove(key);
    for(const [slot,record] of this.gpuFrames)if(!active.has(slot)){for(const texture of record.textures)this.gpu.gl.deleteTexture(texture);this.gpuBytes-=record.bytes;this.gpuFrames.delete(slot);}
    if(!bodies.length&&this.gpu)this.gpu.canvas.width=this.gpu.canvas.height=0;
    const ready=[];
    for(const body of bodies){
      const key=this.latest.get(body.id),frame=this.frames.get(key);if(!frame)continue;
      this.frames.delete(key);this.frames.set(key,frame);ready.push({...body,scale:body.scale/(frame.surface.rasterDensity??1),frame});
    }
    if(this.bypass){for(const {frame} of ready)if(!frame.plain){frame.plain=makeCanvas(frame.width,frame.height);pixelContext(frame.plain).putImageData(new ImageData(frame.pixels,frame.width,frame.height),0,0);}}
    else if(this.gpu)this.prepareGPU(ready,reflection,time);else for(const body of ready)this.prepareFallback(body,time);
    this.preparedMs=performance.now()-start;
  }
  prepareGPU(bodies,reflection,time=0){
    if(!bodies.length)return;
    const {gl,canvas,program,uniforms:u,corner,corners,max}=this.gpu;
    let resolution=1,packed,height,atlasWidth;
    do{
      packed=[];let x=0,y=0,row=0;
      const area=bodies.reduce((sum,b)=>{const c=b.frame.surface.heights.bounds;return sum+c.width*c.height*Math.min(1,b.scale)**2*2;},0)*resolution**2;
      atlasWidth=Math.min(max,nextPower(Math.max(64,Math.sqrt(area),...bodies.map(b=>b.frame.surface.heights.bounds.width*Math.min(1,b.scale)*resolution))));
      for(const body of bodies){
       if(body.maxPixelSize&&body.scale/resolution>body.maxPixelSize+1e-8){this.prepareFallback(body,time);continue;}
       for(const layer of [0,1]){
        const heights=body.frame.surface.heights,slope=(Math.abs(body.plane.dx)+Math.abs(body.plane.dy))*body.frame.width*body.worldScale;
        if(layer===1&&body.z+(heights.min+heights.span)*body.worldScale-body.plane.height+slope<-.04)continue;
        if(layer===0&&body.z+heights.min*body.worldScale-body.plane.height-slope>.04)continue;
        const crop=body.frame.surface.heights.bounds;
        const width=Math.max(4,Math.ceil(crop.width*Math.min(1,body.scale)*resolution)),h=Math.max(4,Math.ceil(crop.height*Math.min(1,body.scale)*resolution));
        if(x+width>atlasWidth){x=0;y+=row;row=0;}packed.push({body,layer,x,y,width,height:h,crop,window:waterAtlasWindow(body,resolution,this.viewport)});x+=width;row=Math.max(row,h);
       }
      }
      height=nextPower(y+row);if(height>max)resolution*=.75;
    }while(height>max);
    if(canvas.width!==atlasWidth||canvas.height!==height){canvas.width=atlasWidth;canvas.height=height;}
    this.shadedPixels=packed.reduce((sum,t)=>sum+(t.window?t.window.width*t.window.height:0),0);this.uncroppedPixels=packed.reduce((sum,t)=>sum+t.width*t.height,0);
    gl.disable(gl.SCISSOR_TEST);gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER,corners);gl.enableVertexAttribArray(corner);gl.vertexAttribPointer(corner,2,gl.FLOAT,false,0,0);
    gl.uniform1i(u.uColour,0);gl.uniform1i(u.uHeight,1);gl.uniform1i(u.uGlints,2);
    if(reflection&&this.glintKey!==reflection.key){
      gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,this.gpu.glints);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,reflection.canvas);this.glintKey=reflection.key;
    }
    gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,this.gpu.glints);
    gl.uniform1f(u.uHasGlints,reflection?1:0);gl.uniform4f(u.uReflection,reflection?.x??0,reflection?.y??0,reflection?.width??1,reflection?.height??1);
    for(const tile of packed){
      const {body,layer}=tile,{frame}=body,{surface:s}=frame;
      const window=tile.window;
      if(!window){this.tiles.set(body.id+':'+layer,tile);continue;}
      let record=this.gpuFrames.get(body.id);
      if(!record||record.width!==frame.width||record.height!==frame.height){
        if(this.gpuBytes+frame.width*frame.height*8-(record?.bytes??0)>LIMIT){this.prepareFallback(body,time);continue;}
        if(record){for(const texture of record.textures)gl.deleteTexture(texture);this.gpuBytes-=record.bytes;}
        record={textures:[gl.createTexture(),gl.createTexture()],width:frame.width,height:frame.height,bytes:frame.width*frame.height*8};this.gpuFrames.set(body.id,record);this.gpuBytes+=record.bytes;
        this.uploadTexture(record.textures[0],frame.width,frame.height,frame.pixels,0);this.uploadTexture(record.textures[1],frame.width,frame.height,s.heights.pixels,1);record.key=frame.key;
      }else if(record.key!==frame.key){
        for(let i=0;i<2;i++){gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,record.textures[i]);gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,frame.width,frame.height,gl.RGBA,gl.UNSIGNED_BYTE,i?s.heights.pixels:frame.pixels);this.uploads++;}record.key=frame.key;
      }
      for(let i=0;i<2;i++){gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,record.textures[i]);}
      gl.enable(gl.SCISSOR_TEST);gl.scissor(tile.x+window.left,canvas.height-tile.y-window.top-window.height,window.width,window.height);
      gl.viewport(tile.x,canvas.height-tile.y-tile.height,tile.width,tile.height);
      gl.uniform2f(u.uRange,s.heights.min,s.heights.span);gl.uniform2f(u.uPivot,s.x,s.y);gl.uniform2f(u.uImage,frame.width,frame.height);
      gl.uniform4f(u.uCrop,tile.crop.left/frame.width,tile.crop.top/frame.height,(tile.crop.left+tile.crop.width)/frame.width,(tile.crop.top+tile.crop.height)/frame.height);
      gl.uniform1f(u.uModelScale,s.scale);gl.uniform1f(u.uWorldScale,body.worldScale);gl.uniform1f(u.uZ,body.z);gl.uniform1f(u.uOpacity,body.opacity??1);gl.uniform1f(u.uLayer,layer);gl.uniform1f(u.uOutline,body.outlineFade??1);
      gl.uniform1f(u.uSeabed,body.seabed??-10000);
      gl.uniform3f(u.uPlane,body.plane.height,body.plane.dx,body.plane.dy);
      gl.uniform4f(u.uDest,body.x-s.x*body.scale,body.y-s.y*body.scale,frame.width*body.scale,frame.height*body.scale);
      gl.drawArrays(gl.TRIANGLES,0,6);this.tiles.set(body.id+':'+layer,tile);
    }
    gl.disable(gl.SCISSOR_TEST);
  }
  prepareFallback(body,time){
    this.fallbackActive??=new Set();this.fallbackActive.add(body.id);
    const {frame}=body,{surface:s}=frame;
    const key=frame.key+':'+Math.round(body.z*5)+':'+Math.round(body.plane.height*5)+':'+Math.round(body.plane.dx*20)+':'+Math.round(body.plane.dy*20)+':'+Math.round(time*8)+':'+Math.round((body.outlineFade??1)*255)+':'+body.seabed;
    let saved=this.fallbacks.get(body.id);
    const paused=saved?.lastTime===time;if(saved)saved.lastTime=time;
    if(!paused&&saved?.tick===Math.floor(time*8)&&saved.frameKey===frame.key&&saved.outlineFade===body.outlineFade&&saved.seabed===body.seabed){saved.body=body;return;}
    if(saved?.key===key){saved.body=body;return;}
    if(!saved||saved.width!==frame.width||saved.height!==frame.height){
      saved={under:makeCanvas(frame.width,frame.height),above:makeCanvas(frame.width,frame.height),width:frame.width,height:frame.height,
        below:new Uint8ClampedArray(frame.pixels.length),top:new Uint8ClampedArray(frame.pixels.length)};this.fallbacks.set(body.id,saved);
    }
    saved.seabed=body.seabed;saved.outlineFade=body.outlineFade;saved.key=key;saved.tick=Math.floor(time*8);saved.lastTime=time;saved.frameKey=frame.key;saved.body=body;saved.hasAbove=false;saved.below.fill(0);saved.top.fill(0);
    for(let i=0;i<frame.width*frame.height;i++)if(frame.pixels[i*4+3]){
      const z=decodeHeight(s.heights,i),x=((i%frame.width+.5-s.x)/s.scale+z*.5)*body.worldScale,y=(-(Math.floor(i/frame.width)+.5-s.y)/s.scale-z*.5)*body.worldScale;
      const h=body.z+z*body.worldScale-body.plane.height-body.plane.dx*x-body.plane.dy*y,appearance=waterAppearance(h);
      const fade=seabedFade(h,body.seabed===undefined?undefined:body.plane.height+body.plane.dx*x+body.plane.dy*y-body.seabed);
      for(const [pixels,factor] of [[saved.below,appearance.under],[saved.top,1-appearance.under]]){
        const contour=s.heights.pixels[i*4+2]===255,under=pixels===saved.below,depth=Math.max(0,-h),transmission=Math.exp(-depth*.12);
        for(let c=0;c<3;c++)pixels[i*4+c]=under?([.035,.18,.23][c]*(1-transmission)+frame.pixels[i*4+c]/255*[.48,.82,.86][c]*transmission)*255:frame.pixels[i*4+c];
        pixels[i*4+3]=frame.pixels[i*4+3]*factor*(under?SUBMERGED_ALPHA*Math.exp(-depth*WATER_ATTENUATION):1)*fade*(contour?(under?0:(body.outlineFade??1)*outlineOpacity(0,h)):1);
        if(!under&&pixels[i*4+3])saved.hasAbove=true;
      }
    }
    pixelContext(saved.under).putImageData(new ImageData(saved.below,frame.width,frame.height),0,0);pixelContext(saved.above).putImageData(new ImageData(saved.top,frame.width,frame.height),0,0);
    if(this.reflection){
      const ctx=pixelContext(saved.under),r=this.reflection,left=body.x-s.x*body.scale,top=body.y-s.y*body.scale;
      ctx.save();ctx.globalCompositeOperation='source-atop';ctx.globalAlpha=.3;ctx.drawImage(r.canvas,(r.x-left)/body.scale,(r.y-top)/body.scale,r.width/body.scale,r.height/body.scale);ctx.restore();
    }
  }
  draw(ctx,body,layer){
    if(this.bypass){const frame=this.frames.get(this.latest.get(body.id));if(layer==='under'&&frame?.plain){const s=frame.surface,scale=body.scale/(s.rasterDensity??1);ctx.drawImage(frame.plain,body.x-s.x*scale,body.y-s.y*scale,frame.width*scale,frame.height*scale);}return;}
    const tile=this.tiles.get(body.id+':'+(layer==='under'?0:1));
    if(tile){const placed=tile.body,s=placed.frame.surface,c=tile.crop;ctx.save();ctx.imageSmoothingEnabled=false;ctx.drawImage(this.gpu.canvas,tile.x,tile.y,tile.width,tile.height,body.x+(c.left-s.x)*placed.scale,body.y+(c.top-s.y)*placed.scale,c.width*placed.scale,c.height*placed.scale);ctx.restore();}
    else{const saved=this.fallbacks.get(body.id),key=this.latest.get(body.id),frame=this.frames.get(key);if(saved&&frame&&this.fallbackActive?.has(body.id)){const s=frame.surface,scale=body.scale/(s.rasterDensity??1);ctx.save();ctx.globalAlpha=body.opacity??1;ctx.imageSmoothingEnabled=false;ctx.drawImage(layer==='under'?saved.under:saved.above,body.x-s.x*scale,body.y-s.y*scale,frame.width*scale,frame.height*scale);ctx.restore();}}
  }
  hasAbove(body){return !this.bypass&&(this.fallbackActive?.has(body.id)?this.fallbacks.get(body.id)?.hasAbove:this.tiles.has(body.id+':1'));}
  stats(){return {gpu:Boolean(this.gpu),textureBytes:this.gpu?this.gpuBytes:this.bytes,frameBytes:this.bytes,atlasBytes:(this.gpu?.canvas.width??0)*(this.gpu?.canvas.height??0)*4,shadedPixels:this.shadedPixels??0,uncroppedPixels:this.uncroppedPixels??0,frames:this.frames.size,active:this.latest.size,uploads:this.uploads,prepareMs:this.preparedMs};}
  dispose(){for(const key of [...this.frames.keys()])this.remove(key);this.latest.clear();this.tiles.clear();this.fallbacks.clear();this.fallbackActive?.clear();if(this.gpu){const {gl}=this.gpu;for(const record of this.gpuFrames.values())for(const texture of record.textures)gl.deleteTexture(texture);gl.deleteTexture(this.gpu.glints);gl.deleteBuffer(this.gpu.corners);gl.deleteProgram(this.gpu.program);this.gpu.canvas.width=this.gpu.canvas.height=0;gl.getExtension('WEBGL_lose_context')?.loseContext();}this.gpuFrames.clear();this.gpuBytes=0;this.gpu=null;}
}
