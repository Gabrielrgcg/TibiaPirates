import {WaveLightingGPU} from './wave-lighting-gpu.mjs';
import {waveLightingFrame} from './wave-lighting.mjs';
import { WATER_PRESET } from './water-config.mjs';
import { waterLayerTransform } from './water-coordinates.mjs';
import {waterTargetSize} from './water-resolution.mjs';

const vertexSource = 'attribute vec2 position; attribute vec2 uv; varying vec2 sampleUV; void main(){ sampleUV=uv; gl_Position=vec4(position,0.,1.); }';
function createProgram(gl, fragmentSource) {
  const shaders = [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]].map(([kind, source]) => {
    const shader = gl.createShader(kind); gl.shaderSource(shader, source); gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) { gl.deleteShader(shader); return null; }
    return shader;
  });
  if (shaders.some(shader => !shader)) { shaders.filter(Boolean).forEach(shader => gl.deleteShader(shader)); return null; }
  const program = gl.createProgram(); shaders.forEach(shader => gl.attachShader(program, shader));
  gl.bindAttribLocation(program, 0, 'position'); gl.bindAttribLocation(program, 1, 'uv'); gl.linkProgram(program);
  shaders.forEach(shader => gl.deleteShader(shader));
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { gl.deleteProgram(program); return null; }
  return program;
}

const materialSource = `precision highp float;
varying vec2 sampleUV;
uniform sampler2D layer0, layer1, layer2;
#if HAS_REFLECTIONS
uniform sampler2D reflection;
#endif
#if HAS_WAVES
uniform sampler2D wave;
#endif
uniform vec4 matrix0, matrix1, matrix2, world, reflectionMap, waveMap;
uniform vec2 offset0, offset1, offset2;
uniform vec3 base, layerOpacity;
uniform float opacity, darkness, reflectionOpacity, waveOpacity;
vec2 uvAt(vec2 p, vec4 m, vec2 o){return vec2(dot(p,m.xy),dot(p,m.zw))+o;}
void main(){
  vec2 p=world.xy+sampleUV*world.zw;
  vec4 a=texture2D(layer0,uvAt(p,matrix0,offset0));
  vec4 b=texture2D(layer1,uvAt(p,matrix1,offset1));
  vec4 c=texture2D(layer2,uvAt(p,matrix2,offset2));
  vec3 colour=mix(base,a.rgb,a.a*layerOpacity.x);
  colour=mix(colour,b.rgb,b.a*layerOpacity.y);
  colour=mix(colour,c.rgb,c.a*layerOpacity.z);
  colour=mix(colour,vec3(6.,21.,36.)/255.,darkness);
#if HAS_REFLECTIONS
  vec2 r=p*reflectionMap.xy+reflectionMap.zw;
  vec4 glint=texture2D(reflection,r);
  float inside=step(0.,r.x)*step(r.x,1.)*step(0.,r.y)*step(r.y,1.);
  colour=mix(colour,glint.rgb,glint.a*reflectionOpacity*inside);
#endif
#if HAS_WAVES
  vec2 w=p*waveMap.xy+waveMap.zw;
  vec4 crest=texture2D(wave,w);
  float waveInside=step(0.,w.x)*step(w.x,1.)*step(0.,w.y)*step(w.y,1.);
  colour=mix(colour,crest.rgb,crest.a*waveOpacity*waveInside);
#endif
  gl_FragColor=vec4(colour,opacity);
}`;

/** Retained water textures and two mesh draws; Canvas remains available without WebGL. */
export class OceanMesh {
  constructor() {
    this.canvas = document.createElement('canvas');
    const gl = this.canvas.getContext('webgl', { alpha: false, antialias: false, depth: false });
    if (!gl?.getParameter(gl.VERSION)) return;
    this.gl = gl;
    const program = createProgram(gl, 'precision mediump float; varying vec2 sampleUV; uniform sampler2D water; uniform float opacity; void main(){ vec4 color=texture2D(water,sampleUV); gl_FragColor=vec4(color.rgb,opacity); }');
    if (!program) return;
    this.program = program; this.buffer = gl.createBuffer(); this.indexBuffer = gl.createBuffer(); this.texture = gl.createTexture();
    gl.useProgram(program); gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    for (const [location, offset] of [[0, 0], [1, 8]]) {
      gl.enableVertexAttribArray(location); gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 16, offset);
    }
    this.opacity = gl.getUniformLocation(program, 'opacity');
    gl.uniform1i(gl.getUniformLocation(program, 'water'), 0); gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); this.program = null; });
  }
  get ready() { return Boolean(this.program) && !this.gl.isContextLost(); }
  prepareWaveLighting(frame,noise){
    this.waveLighting??=new WaveLightingGPU(this.gl,createProgram);
    return this.waveLighting.prepare(frame,noise);
  }
  begin(program, view) {
    const gl = this.gl;
    const {width,height}=waterTargetSize(view);
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
    gl.viewport(0, 0, width, height); gl.clearColor(0, .1, .15, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(program); gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.vertexAttribPointer(0,2,gl.FLOAT,false,16,0);gl.vertexAttribPointer(1,2,gl.FLOAT,false,16,8);
  }
  paint(ctx, image, meshes, frames, bounds, scale, view) {
    const gl = this.gl; this.begin(this.program, view);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texture);
    if (this.textureWidth !== image.width || this.textureHeight !== image.height) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      this.textureWidth = image.width; this.textureHeight = image.height;
    } else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, image);
    this.draw(ctx, image, meshes, frames, bounds, scale, view, this.opacity);
  }
  material(waves,reflections){
    this.materialPrograms??=new Map();const key=Number(waves)+2*Number(reflections);
    if(!this.materialPrograms.has(key))this.materialPrograms.set(key,{program:createProgram(this.gl,'#define HAS_WAVES '+Number(waves)+'\n#define HAS_REFLECTIONS '+Number(reflections)+'\n'+materialSource),uniforms:new Map()});
    return this.materialPrograms.get(key);
  }
  prewarm(water,viewport={width:1280,height:800}){
    if(!this.ready)return false;
    const scene={...viewport,unit:26,time:0,camera:{x:0,y:0,zoom:1,offsetY:0},oceanEffects:{waves:[],vortex:null}};
    const frame=waveLightingFrame(scene);
    const wave=this.prepareWaveLighting(frame,water.noise)?this.waveLighting:null;
    const materialWater={...water,motion:{advance(){},displacement:()=>({x:0,y:0})}},target={drawImage(){}},mesh=[{static:true}];
    // Draw each normally needed variant into the hidden context during loading.
    // Use a separate motion state so joining a running voyage cannot create drift.
    const sample={...scene,width:1,height:1};
    this.paintMaterial(target,materialWater,mesh,[{opacity:1}],sample,null);
    return this.paintMaterial(target,materialWater,mesh,[{opacity:1}],{...sample,oceanEffects:{waves:[{amplitude:0,wavelength:1,direction:0,speed:0}],vortex:null}},wave);
  }
  paintMaterial(ctx, water, meshes, frames, view, wave) {
    const layers = WATER_PRESET.waterLayers.map(config => water.layers.find(layer => layer.id === config.id));
    if (layers.some(layer => !layer || !Number.isInteger(Math.log2(layer.tile.width)) || !Number.isInteger(Math.log2(layer.tile.height)))) return false;
    const gl = this.gl;
    const waves=Boolean(view.oceanEffects.waves.length),reflections=Boolean(water.reflections&&water.reflections.enabled!==false&&(water.reflections.opacity??1)!==0);
    const material=this.material(waves,reflections);this.materialProgram=material.program;this.materialUniforms=material.uniforms;
    if (!this.materialProgram) return false;
    this.materialTextures ??= new Map();
    const uniform = name => {
      if (!this.materialUniforms.has(name)) this.materialUniforms.set(name, gl.getUniformLocation(this.materialProgram, name));
      return this.materialUniforms.get(name);
    };
    this.begin(this.materialProgram, view);
    const upload = (name, unit, image, revision = image, repeat = false) => {
      let entry = this.materialTextures.get(name);
      if (!entry) { entry = { texture: gl.createTexture() }; this.materialTextures.set(name, entry); }
      gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, entry.texture);
      if (entry.revision !== revision) {
        if (entry.width === image.width && entry.height === image.height) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, image);
        else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
        entry.width = image.width; entry.height = image.height; entry.revision = revision;
      }
      gl.uniform1i(uniform(name), unit);
    };
    water.motion.advance(view.time, view.current);
    for (const [i, layer] of layers.entries()) {
      upload('layer' + i, i, layer.tile, layer.tile, true);
      const t = waterLayerTransform(layer, water.motion.displacement(layer));
      gl.uniform4f(uniform('matrix' + i), t.xx, t.xy, t.yx, t.yy); gl.uniform2f(uniform('offset' + i), t.ox, t.oy);
    }
    const base = (view.oceanEffects?.palette?.base??WATER_PRESET.baseColor).slice(1).match(/../g).map(hex => parseInt(hex, 16) / 255);
    gl.uniform3f(uniform('base'), ...base);
    gl.uniform3f(uniform('layerOpacity'), ...layers.map(layer => layer.enabled === false ? 0 : layer.opacity));
    gl.uniform1f(uniform('darkness'), view.oceanEffects?.weather?.darkness ?? 0);
    const u = view.unit * view.camera.zoom;
    gl.uniform4f(uniform('world'), view.camera.x - view.width / (2 * u), view.camera.y + (view.height * .53 + view.camera.offsetY) / u, view.width / u, -view.height / u);
    const mask = water.mask;
    // Keep all samplers complete while their first mask result is pending; opacity is zero.
    if(reflections){
    upload('reflection', 3, mask?.canvas ?? water.layers[0].tile, mask ? `${mask.revision}:${mask.canvas.width}:${mask.canvas.height}` : water.layers[0].tile);
    gl.uniform1f(uniform('reflectionOpacity'), mask && water.reflections && water.reflections.enabled !== false ? water.reflections.opacity ?? 1 : 0);
    if (mask) {
      const old = mask.view, m = old.unit * old.camera.zoom;
      gl.uniform4f(uniform('reflectionMap'), m / old.width, -m / old.height, .5 - old.camera.x * m / old.width, .53 + (old.camera.offsetY + old.camera.y * m) / old.height);
    }
    }
    if(waves){
    if(wave?.texture){gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,wave.texture);gl.uniform1i(uniform('wave'),4);}
    else upload('wave', 4, wave?.canvas ?? water.layers[0].tile, wave ? wave.key : water.layers[0].tile);
    gl.uniform1f(uniform('waveOpacity'), wave && view.oceanEffects.waves.length ? 1 : 0);
    if (wave) {
      const old = wave.view, m = old.unit * old.camera.zoom;
      gl.uniform4f(uniform('waveMap'), m / old.width, -m / old.height, .5 - old.camera.x * m / old.width, .53 + (old.camera.offsetY + old.camera.y * m) / old.height);
    }
    }
    this.draw(ctx, view, meshes, frames, { x: 0, y: 0 }, 1, view, uniform('opacity'));
    return true;
  }
  draw(ctx, image, meshes, frames, bounds, scale, view, opacity) {
    const gl = this.gl;
    this.vertexUploadBytes = 0;
    for (const [index, mesh] of meshes.entries()) {
      if (frames[index].opacity === 0) continue;
      if(mesh.static){
        if(!this.flatBuffer){
          this.flatBuffer=gl.createBuffer();this.flatIndexBuffer=gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER,this.flatBuffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,1,0,0,1,1,1,0,-1,-1,0,1,1,-1,1,1]),gl.STATIC_DRAW);
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,this.flatIndexBuffer);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array([0,1,3,0,3,2]),gl.STATIC_DRAW);this.vertexUploadBytes+=64;
        }
        gl.bindBuffer(gl.ARRAY_BUFFER,this.flatBuffer);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,this.flatIndexBuffer);
        gl.vertexAttribPointer(0,2,gl.FLOAT,false,16,0);gl.vertexAttribPointer(1,2,gl.FLOAT,false,16,8);gl.uniform1f(opacity,frames[index].opacity);gl.drawElements(gl.TRIANGLES,6,gl.UNSIGNED_SHORT,0);continue;
      }
      const size = mesh.points.length * 4;
      if (this.vertices?.length !== size) {
        this.vertices = new Float32Array(size); gl.bufferData(gl.ARRAY_BUFFER, this.vertices.byteLength, gl.DYNAMIC_DRAW);
      }
      if (this.columns !== mesh.columns || this.rows !== mesh.rows) {
        this.indices = new Uint16Array(mesh.columns * mesh.rows * 6);
        let cursor = 0;
        for (let row = 0; row < mesh.rows; row++) for (let column = 0; column < mesh.columns; column++) {
          const p = row*(mesh.columns+1)+column, q = p+1, r = p+mesh.columns+1, s = r+1;
          this.indices.set([p,q,s,p,s,r], cursor); cursor += 6;
        }
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.indices, gl.STATIC_DRAW);
        this.columns = mesh.columns; this.rows = mesh.rows;
      }
      let cursor = 0;
      for (const point of mesh.points) {
        this.vertices[cursor++] = point.x / view.width * 2 - 1;
        this.vertices[cursor++] = 1 - point.y / view.height * 2;
        this.vertices[cursor++] = (point.sx - bounds.x) * scale / image.width;
        this.vertices[cursor++] = (point.sy - bounds.y) * scale / image.height;
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.vertices); gl.uniform1f(opacity, frames[index].opacity);
      this.vertexUploadBytes += this.vertices.byteLength;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer);
      gl.drawElements(gl.TRIANGLES, this.indices.length, gl.UNSIGNED_SHORT, 0);
    }
    if((view.waterPixelSize??1)>1){ctx.save();ctx.imageSmoothingEnabled=false;ctx.drawImage(this.canvas,0,0,view.width,view.height);ctx.restore();}
    else ctx.drawImage(this.canvas, 0, 0, view.width, view.height);
  }
  dispose() {
    const gl = this.gl;
    if (gl) {
      gl.deleteBuffer(this.buffer); gl.deleteBuffer(this.indexBuffer); gl.deleteTexture(this.texture); if (this.program) gl.deleteProgram(this.program);
      for(const material of this.materialPrograms?.values()??[])if(material.program)gl.deleteProgram(material.program);
      if(this.flatBuffer)gl.deleteBuffer(this.flatBuffer);if(this.flatIndexBuffer)gl.deleteBuffer(this.flatIndexBuffer);
      for (const entry of this.materialTextures?.values() ?? []) gl.deleteTexture(entry.texture);
    }
    this.waveLighting?.dispose();this.waveLighting=null;
    this.materialPrograms?.clear();this.flatBuffer=this.flatIndexBuffer=null;
    this.materialTextures?.clear(); this.materialUniforms?.clear(); this.materialProgram = null;
    this.gl = null;
    this.canvas.width = this.canvas.height = 0; this.vertices = this.indices = null; this.program = null;
  }
}
