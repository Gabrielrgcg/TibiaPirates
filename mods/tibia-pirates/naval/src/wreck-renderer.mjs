import { compileWreckGeometry, wreckPlacement } from './wreck-geometry.mjs';

const vertexSource = `
attribute vec3 aPosition;
attribute vec3 aNormal;
attribute vec3 aColour;
attribute float aShade;
uniform mat3 uRotation;
uniform vec3 uPosition;
uniform vec2 uCentre;
uniform vec2 uSize;
uniform float uUnit;
varying vec3 vColour;
varying float vHeight;
void main() {
  vec3 p = uRotation * aPosition + uPosition;
  vec3 normal = normalize(uRotation * aNormal);
  float light = floor(max(0.0, dot(normal, normalize(vec3(-.6,-.8,1.5)))) * 7.0 + .5) / 7.0;
  vColour = aColour * (1.0 - aShade + aShade * light);
  vHeight = p.z;
  vec2 screen = uCentre + vec2(p.x - p.z * .5, -p.y - p.z * .5) * uUnit;
  gl_Position = vec4(screen.x / uSize.x * 2.0 - 1.0, 1.0 - screen.y / uSize.y * 2.0, -(p.x-p.y+p.z*2.0)/256.0, 1.0);
}`;
const fragmentSource = `
precision mediump float;
varying vec3 vColour;
varying float vHeight;
void main() {
  float depth = max(0.0, -vHeight);
  float underwater = 1.0 - smoothstep(-.08, .06, vHeight);
  float transmission = exp(-depth * .24);
  vec3 water = vec3(.035,.18,.23);
  vec3 colour = mix(vColour, mix(water, vColour * vec3(.48,.82,.86), transmission), underwater * .87);
  float foam = (1.0 - smoothstep(.025,.11,abs(vHeight))) * .6;
  colour = mix(colour, vec3(.65,.85,.81), foam);
  gl_FragColor = vec4(colour, mix(1.0, .72 * transmission, underwater));
}`;

/** Lazy GPU path for complete sinking assemblies; the normal sailing renderer stays unchanged. */
export class WreckRenderer {
  constructor(models) { this.models = models; this.cache = new Map(); this.gpu = null; this.attempted = false; }
  init() {
    if (this.attempted) return;
    this.attempted = true;
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: false, preserveDrawingBuffer: true });
    if (!gl || typeof gl.createShader !== 'function') return;
    const shaders = [], program = gl.createProgram();
    try {
      for (const [type, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]]) {
        const shader = gl.createShader(type); shaders.push(shader); gl.shaderSource(shader, source); gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program); if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
      this.gpu = { canvas, gl, program, attributes: Object.fromEntries(['aPosition','aNormal','aColour','aShade'].map(key => [key, gl.getAttribLocation(program, key)])),
        uniforms: Object.fromEntries(['uRotation','uPosition','uCentre','uSize','uUnit'].map(key => [key, gl.getUniformLocation(program, key)])) };
    } catch { gl.deleteProgram(program); }
    finally { for (const shader of shaders) gl.deleteShader(shader); }
  }
  assembly(ship) {
    const key = `${ship.classId}:${ship.equipmentRevision}:${ship.hardwareRevision}:${ship.lastDamage}:${ship.damageRevision ?? 0}`;
    let entry = this.cache.get(ship.id);
    if (entry?.key === key) return entry;
    if (entry?.buffer) this.gpu?.gl.deleteBuffer(entry.buffer);
    entry = { key, geometry: compileWreckGeometry(ship, this.models) };
    this.cache.set(ship.id, entry); return entry;
  }
  release(id) { const entry = this.cache.get(id); if (entry?.buffer) this.gpu?.gl.deleteBuffer(entry.buffer); this.cache.delete(id); }
  dispose() {
    for (const id of this.cache.keys()) this.release(id);
    if (this.gpu) { this.gpu.gl.deleteProgram(this.gpu.program); this.gpu.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
    this.gpu = null;
  }
  draw(ctx, ship, pose, host) {
    this.init();
    const entry = this.assembly(ship), seed = host.viewState?.map.seed;
    const placementKey = `${ship.x}:${ship.y}:${ship.heading}:${ship.sinking}:${seed}`;
    if (entry.placementKey !== placementKey) { entry.placement = wreckPlacement(entry.geometry, ship, pose, seed); entry.placementKey = placementKey; }
    const placement = entry.placement;
    this.lastPlacement = placement;
    if (!this.gpu) return this.drawFallback(ctx, entry.geometry, placement, host);
    const { gl, canvas, program, uniforms: u, attributes: a } = this.gpu;
    const dpr = host.dpr ?? 1, width = Math.ceil(host.width * dpr), height = Math.ceil(host.height * dpr);
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    gl.viewport(0, 0, width, height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.useProgram(program);
    if (!entry.buffer) { entry.buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, entry.buffer); gl.bufferData(gl.ARRAY_BUFFER, entry.geometry.vertices, gl.STATIC_DRAW); }
    else gl.bindBuffer(gl.ARRAY_BUFFER, entry.buffer);
    for (const [name, size, offset] of [['aPosition',3,0],['aNormal',3,3],['aColour',3,6],['aShade',1,9]]) {
      gl.enableVertexAttribArray(a[name]); gl.vertexAttribPointer(a[name], size, gl.FLOAT, false, 40, offset * 4);
    }
    const centre = host.project(ship.x, ship.y), unit = host.unit * host.camera.zoom;
    gl.uniformMatrix3fv(u.uRotation, false, placement.rotation);
    gl.uniform3f(u.uPosition, placement.x - ship.x, placement.y - ship.y, placement.z);
    gl.uniform2f(u.uCentre, centre.x, centre.y); gl.uniform2f(u.uSize, host.width, host.height); gl.uniform1f(u.uUnit, unit);
    gl.drawArrays(gl.TRIANGLES, 0, entry.geometry.vertices.length / 10);
    ctx.save(); ctx.imageSmoothingEnabled = true; ctx.drawImage(canvas, 0, 0, host.width, host.height); ctx.restore();
    return placement;
  }
  /** Portable Canvas fallback keeps the same 3D mesh, depth ordering, waterline and rigid transform. */
  drawFallback(ctx, geometry, placement, host) {
    const vertices = geometry.vertices, matrix = placement.rotation, faces = [];
    const transform = (x, y, z) => ({ x: matrix[0]*x+matrix[3]*y+matrix[6]*z, y: matrix[1]*x+matrix[4]*y+matrix[7]*z, z: matrix[2]*x+matrix[5]*y+matrix[8]*z });
    for (let i = 0; i < vertices.length; i += 30) {
      const n = transform(vertices[i+3], vertices[i+4], vertices[i+5]);
      if (n.x - n.y + n.z * 2 <= 0) continue;
      const points = [0,10,20].map(offset => {
        const p = transform(vertices[i+offset], vertices[i+offset+1], vertices[i+offset+2]);
        return { x: p.x + placement.x, y: p.y + placement.y, z: p.z + placement.z };
      });
      const depth = points.reduce((sum,p) => sum+p.x-p.y+p.z*2,0)/3;
      faces.push({ i, points, depth, normal: n });
    }
    faces.sort((a,b) => a.depth-b.depth);
    ctx.save();
    for (const face of faces) {
      const { i, points, normal: n } = face, height = points.reduce((s,p) => s+p.z,0)/3;
      const light = Math.max(0,(-n.x*.6-n.y*.8+n.z*1.5)/Math.sqrt(3.25)), shade=1-vertices[i+9]+vertices[i+9]*light;
      const transmission=Math.exp(-Math.max(0,-height)*.24), colour=[vertices[i+6],vertices[i+7],vertices[i+8]].map((c,index) => Math.round(c*shade*255*(height<0?[.48,.82,.86][index]:1)));
      ctx.globalAlpha=height<0?.72*transmission:1; ctx.fillStyle=`rgb(${colour.join(',')})`;
      ctx.beginPath(); points.forEach((p,index) => { const q=host.project(p.x,p.y,p.z); index?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y); }); ctx.closePath(); ctx.fill();
    }
    ctx.restore(); return placement;
  }
}
