const MAX_WAVES=8,TAU=Math.PI*2;
export const waveLightingSource=`precision highp float;
uniform sampler2D noise;
uniform vec4 waves[${MAX_WAVES}];
uniform vec2 size,noiseSize,noiseOrigin;
uniform float unit,offsetY,count,amplitude,foam,hasNoise;
void main(){
 vec2 pixel=gl_FragCoord.xy-vec2(.5);
 vec2 delta=vec2((pixel.x-size.x*.5)/unit,-(pixel.y-size.y*.53-offsetY)/unit);
 float height=0.;vec2 normal=vec2(0.);
 for(int i=0;i<${MAX_WAVES};i++){
  if(float(i)>=count)break;
  vec4 w=waves[i];float phase=dot(delta,w.yz)+w.w;
  height+=w.x*sin(phase);normal+=w.yz*w.x*cos(phase);
 }
 float grain=1.;
 if(hasNoise>.5){vec2 cell=mod(floor(noiseOrigin+delta*6.),noiseSize);grain=max(0.,texture2D(noise,(cell+.5)/noiseSize).r-.45)*3.;}
 float crest=amplitude>0.?max(0.,height/amplitude-.45)*grain*foam*.3:0.;
 float lighting=dot(normal,vec2(-.5,.8))*.55+crest;
 vec3 colour=lighting>=0.?vec3(185.,235.,232.):vec3(1.,16.,30.);
 gl_FragColor=vec4(colour/255.,floor(min(.35,abs(lighting))*255.+.5)/255.);
}`;

/** A small retained texture stays in the ocean context; no readback or Canvas upload. */
export class WaveLightingGPU{
 constructor(gl,createProgram){
  this.gl=gl;
  if(!gl.getExtension('OES_texture_float'))return;
  this.program=createProgram(gl,waveLightingSource);if(!this.program)return;
  this.uniforms=new Map();this.buffer=gl.createBuffer();this.texture=gl.createTexture();this.noiseTexture=gl.createTexture();this.framebuffer=gl.createFramebuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,0,0,1,-1,1,0,-1,1,0,1,-1,1,0,1,1,-1,1,0,1,1,1,1]),gl.STATIC_DRAW);
  this.updates=0;this.noiseUploads=0;
 }
 uniform(name){if(!this.uniforms.has(name))this.uniforms.set(name,this.gl.getUniformLocation(this.program,name));return this.uniforms.get(name);}
 prepare(frame,noise){
  if(!this.program)return false;
  const {view,key}=frame,{width,height,camera}=view,u=view.unit*camera.zoom;
  const waves=view.oceanEffects.waves.filter(w=>w.wavelength*u>=4);
  if(waves.length>MAX_WAVES)return false;
  if(this.key===key&&this.noise===noise)return true;
  const gl=this.gl;
  gl.activeTexture(gl.TEXTURE5);gl.bindTexture(gl.TEXTURE_2D,this.texture);
  const resized=this.width!==width||this.height!==height;
  if(resized){
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,width,height,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
   this.width=width;this.height=height;
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER,this.framebuffer);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,this.texture,0);
  try{
   if(resized||this.valid===undefined)this.valid=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
   if(!this.valid)return false;
   gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.noiseTexture);
   if(this.noise!==noise||!this.noiseUploads){
    gl.texImage2D(gl.TEXTURE_2D,0,gl.LUMINANCE,noise?.width??1,noise?.height??1,0,gl.LUMINANCE,gl.FLOAT,noise?.values??new Float32Array([1]));
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);this.noiseUploads++;
   }
   gl.useProgram(this.program);gl.viewport(0,0,width,height);gl.disable(gl.BLEND);
   gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);gl.vertexAttribPointer(0,2,gl.FLOAT,false,16,0);gl.vertexAttribPointer(1,2,gl.FLOAT,false,16,8);
   gl.uniform1i(this.uniform('noise'),0);gl.uniform2f(this.uniform('size'),width,height);gl.uniform1f(this.uniform('unit'),u);gl.uniform1f(this.uniform('offsetY'),camera.offsetY);
   gl.uniform1f(this.uniform('count'),waves.length);gl.uniform1f(this.uniform('foam'),view.oceanEffects.weather?.foam??1);gl.uniform1f(this.uniform('hasNoise'),noise?1:0);
   const nw=noise?.width??1,nh=noise?.height??1;
   gl.uniform2f(this.uniform('noiseSize'),nw,nh);gl.uniform2f(this.uniform('noiseOrigin'),((camera.x*6%nw)+nw)%nw,((camera.y*6%nh)+nh)%nh);
   let amplitude=0;this.coefficients??=new Float32Array(MAX_WAVES*4);this.coefficients.fill(0);
   waves.forEach((w,i)=>{const k=TAU/w.wavelength,x=Math.cos(w.direction)*k,y=Math.sin(w.direction)*k;this.coefficients.set([w.amplitude,x,y,(camera.x*x+camera.y*y-k*w.speed*view.time)%TAU],i*4);amplitude+=w.amplitude;});
   gl.uniform1f(this.uniform('amplitude'),amplitude);gl.uniform4fv(this.uniform('waves[0]'),this.coefficients);
   gl.drawArrays(gl.TRIANGLES,0,6);this.key=key;this.noise=noise;this.view=view;this.updates++;return true;
  }finally{gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.enable(gl.BLEND);}
 }
 dispose(){const gl=this.gl;if(this.buffer)gl.deleteBuffer(this.buffer);if(this.texture)gl.deleteTexture(this.texture);if(this.noiseTexture)gl.deleteTexture(this.noiseTexture);if(this.framebuffer)gl.deleteFramebuffer(this.framebuffer);if(this.program)gl.deleteProgram(this.program);this.program=null;this.uniforms?.clear();}
}
