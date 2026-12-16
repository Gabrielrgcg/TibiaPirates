import {pixelContext} from './pixel-canvas.mjs';
import { oceanFlowFrames, prepareOceanWaves, displaceOceanPoint, advectOceanPoint } from './ocean-effects.mjs';
import { OceanMesh } from './ocean-mesh.mjs';
import { renderWaveLighting, waveLightingFrame } from './wave-lighting.mjs';

const project = (point, view) => {
  const u = view.unit * view.camera.zoom;
  return { x: view.width / 2 + (point.x - view.camera.x) * u,
    y: view.height * .53 + view.camera.offsetY - (point.y - view.camera.y) * u };
};

/** Inverse-mapped destination mesh: shared source pixels include every shade and reflection. */
export function oceanMesh(view, age, accelerated = false) {
  return new OceanGeometry().update(view, [{age,opacity:1}], accelerated)[0];
}

/** Reuses grid storage and wave displacement across the two vortex flow phases. */
export class OceanGeometry {
  constructor() { this.grids=[];this.flatMeshes=[];this.meshes=this.grids;this.world = {}; this.displaced = {}; this.source = {}; this.field = {}; this.builds = 0; }
  update(view, frames, accelerated = false) {
    if(!view.oceanEffects.waves.length&&!view.oceanEffects.vortex){
      if(!this.flatMesh||this.flatMesh.width!==view.width||this.flatMesh.height!==view.height){
        const {width,height}=view;
        this.flatMesh={static:true,width,height,columns:1,rows:1,points:[[0,0],[width,0],[0,height],[width,height]].map(([x,y])=>({x,y,sx:x,sy:y}))};this.builds++;
      }
      this.flatMeshes.length=1;this.flatMeshes[0]=this.flatMesh;this.meshes=this.flatMeshes;return this.meshes;
    }
    this.meshes=this.grids;
    const columns = Math.min(accelerated ? 64 : 20, Math.max(2, Math.ceil(view.width / (accelerated ? 20 : 72))));
    const rows = Math.min(accelerated ? 48 : 14, Math.max(2, Math.ceil(view.height / (accelerated ? 20 : 72))));
    this.meshes.length = frames.length;
    for (let i = 0; i < frames.length; i++) {
      let mesh = this.meshes[i];
      if (!mesh || mesh.static || mesh.columns !== columns || mesh.rows !== rows || this.width !== view.width || this.height !== view.height) {
        const points = [];
        for (let row = 0; row <= rows; row++) for (let column = 0; column <= columns; column++) points.push({x:column*view.width/columns,y:row*view.height/rows,sx:0,sy:0});
        this.meshes[i] = mesh = {columns, rows, points}; this.builds++;
      }
    }
    this.width = view.width; this.height = view.height;
    const u = view.unit * view.camera.zoom, waves = prepareOceanWaves(view.oceanEffects.waves);
    const world = this.world, displaced = this.displaced, source = this.source;
    const first = this.meshes[0];
    for (let row = 0; row <= rows; row++) {
      const y = first.points[row*(columns+1)].y;
      world.y = view.camera.y - (y - view.height*.53 - view.camera.offsetY)/u;
      for (let column = 0; column <= columns; column++) {
        const n = row*(columns+1)+column;
        world.x = view.camera.x + (first.points[n].x - view.width/2)/u;
        displaceOceanPoint(world, view.time, waves, displaced);
        for (let i = 0; i < frames.length; i++) {
          advectOceanPoint(displaced, view.oceanEffects.vortex, frames[i].age, source, this.field);
          const point = this.meshes[i].points[n];
          point.sx = view.width/2+(source.x-view.camera.x)*u;
          point.sy = view.height*.53+view.camera.offsetY-(source.y-view.camera.y)*u;
        }
      }
    }
    return this.meshes;
  }
  dispose() { this.grids.length=0;this.flatMeshes.length=0;this.meshes=this.grids;this.flatMesh=null; }
}

function triangle(ctx, image, vertices, bounds, scale) {
  const [p, q, r] = vertices, sx = point => (point.sx - bounds.x) * scale, sy = point => (point.sy - bounds.y) * scale;
  const px = sx(p), py = sy(p), qx = sx(q) - px, qy = sy(q) - py, rx = sx(r) - px, ry = sy(r) - py;
  const determinant = qx * ry - qy * rx;
  if (Math.abs(determinant) < 1e-10) return;
  const a = ((q.x - p.x) * ry - (r.x - p.x) * qy) / determinant;
  const c = ((r.x - p.x) * qx - (q.x - p.x) * rx) / determinant;
  const b = ((q.y - p.y) * ry - (r.y - p.y) * qy) / determinant;
  const d = ((r.y - p.y) * qx - (q.y - p.y) * rx) / determinant;
  ctx.save(); ctx.beginPath();
  const center = { x: (p.x + q.x + r.x) / 3, y: (p.y + q.y + r.y) / 3 };
  for (const [index, point] of vertices.entries()) {
    const dx = point.x - center.x, dy = point.y - center.y, length = Math.hypot(dx, dy);
    const x = point.x + dx / length * .45, y = point.y + dy / length * .45;
    if (index === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath(); ctx.clip(); ctx.transform(a, b, c, d, p.x - a * px - c * py, p.y - b * px - d * py);
  ctx.drawImage(image, 0, 0); ctx.restore();
}

export class OceanSurface {
  prewarm(water,viewport){this.accelerator??=new OceanMesh();return this.accelerator.prewarm(water,viewport);}
  paint(ctx, view, paintSource, resolution, water) {
    this.accelerator ??= new OceanMesh();
    const vortex = view.oceanEffects.vortex, center = vortex && project(vortex, view);
    const radius = vortex ? (vortex.radius + 2) * view.unit * view.camera.zoom : 0;
    const visibleVortex = center && center.x + radius >= 0 && center.y + radius >= 0 && center.x - radius <= view.width && center.y - radius <= view.height;
    const frames = visibleVortex ? oceanFlowFrames(view.time) : [{ age: 0, opacity: 1 }];
    this.geometry ??= new OceanGeometry();
    const meshes = this.geometry.update(view, frames, this.accelerator.ready);
    if (water && this.accelerator.ready) {
      water.prepareReflections(view);
      let wave=null;
      if(view.oceanEffects.waves.length){
        const frame=waveLightingFrame(view);
        if(this.accelerator.prepareWaveLighting?.(frame,water.noise))wave=this.accelerator.waveLighting;
        else{this.prepareWaves(view,water.noise);wave=this.waveMask;}
      }
      if (this.accelerator.paintMaterial(ctx, water, meshes, frames, view, wave)) {
        this.paintVortex(ctx, view); return;
      }
    }
    // Calm-water Canvas rendering needs no deformation triangles.
    if (water && !view.oceanEffects.waves.length && !view.oceanEffects.vortex) return false;
    let left = 0, top = 0, right = view.width, bottom = view.height;
    for (const mesh of meshes) for (const point of mesh.points) {
      left = Math.min(left, point.sx); top = Math.min(top, point.sy);
      right = Math.max(right, point.sx); bottom = Math.max(bottom, point.sy);
    }
    const bounds = { x: Math.floor(left) - 2, y: Math.floor(top) - 2,
      width: Math.ceil(right - left) + 4, height: Math.ceil(bottom - top) + 4 };
    const scale = Math.min(resolution, 1056 / bounds.width, 768 / bounds.height)*(view.waterResolutionScale??1);
    if (!this.canvas) { this.canvas = document.createElement('canvas'); this.ctx = pixelContext(this.canvas,{ alpha: false }); }
    const width = Math.ceil(bounds.width * scale / 32) * 32, height = Math.ceil(bounds.height * scale / 32) * 32;
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
    const u = view.unit * view.camera.zoom;
    const sourceView = { ...view, width, height, unit: view.unit * scale, camera: { ...view.camera,
      x: view.camera.x + (bounds.x + width / scale / 2 - view.width / 2) / u,
      y: view.camera.y - (bounds.y + height / scale * .53 - view.height * .53) / u,
      offsetY: view.camera.offsetY * scale } };
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    paintSource(this.ctx, sourceView);
    if (this.accelerator.ready) {
      this.accelerator.paint(ctx, this.canvas, meshes, frames, bounds, scale, view);
      this.paintVortex(ctx, view); return;
    }
    ctx.save(); ctx.imageSmoothingEnabled = true;
    for (const [index, mesh] of meshes.entries()) {
      ctx.globalAlpha = frames[index].opacity;
      if (ctx.globalAlpha === 0) continue;
      for (let row = 0; row < mesh.rows; row++) for (let column = 0; column < mesh.columns; column++) {
        const n = row * (mesh.columns + 1) + column;
        const p = mesh.points[n], q = mesh.points[n + 1], r = mesh.points[n + mesh.columns + 1], s = mesh.points[n + mesh.columns + 2];
        triangle(ctx, this.canvas, [p, q, s], bounds, scale); triangle(ctx, this.canvas, [p, s, r], bounds, scale);
      }
    }
    ctx.restore(); this.paintVortex(ctx, view);
  }
  prepareWaves(view, noise) {
    if (!view.oceanEffects.waves.length) return;
    const {view:maskView,key}=waveLightingFrame(view);
    if (!this.waveMask) { const canvas = document.createElement('canvas'); this.waveMask = { canvas, ctx: pixelContext(canvas) }; }
    const mask = this.waveMask;
    if (mask.key !== key || mask.noise !== noise) {
      if (mask.canvas.width !== maskView.width) mask.canvas.width = maskView.width;
      if (mask.canvas.height !== maskView.height) mask.canvas.height = maskView.height;
      if (mask.pixels?.length !== maskView.width * maskView.height * 4) mask.pixels = new Uint8ClampedArray(maskView.width * maskView.height * 4);
      renderWaveLighting(maskView, mask.pixels, noise);
      mask.ctx.putImageData(new ImageData(mask.pixels, maskView.width, maskView.height), 0, 0);
      mask.key = key; mask.noise = noise; mask.view = maskView;
    }
  }
  paintWaves(ctx, view, noise) {
    this.prepareWaves(view, noise);
    const mask = this.waveMask; if (!mask || !view.oceanEffects.waves.length) return;
    const u = view.unit * view.camera.zoom;
    const old = mask.view, scale = u / (old.unit * old.camera.zoom);
    const x = view.width / 2 + (old.camera.x - view.camera.x) * u - old.width / 2 * scale;
    const y = view.height * .53 + view.camera.offsetY + (view.camera.y - old.camera.y) * u - (old.height * .53 + old.camera.offsetY) * scale;
    ctx.save(); ctx.imageSmoothingEnabled = true; ctx.drawImage(mask.canvas, x, y, old.width * scale, old.height * scale); ctx.restore();
  }
  paintVortex(ctx, view) {
    const vortex = view.oceanEffects.vortex; if (!vortex) return;
    const center = project(vortex, view), u = view.unit * view.camera.zoom, radius = vortex.radius * u;
    if (center.x + radius < 0 || center.y + radius < 0 || center.x - radius > view.width || center.y - radius > view.height) return;
    ctx.save();
    const shade = ctx.createRadialGradient(center.x, center.y, 0, center.x, center.y, radius);
    shade.addColorStop(0, 'rgba(0,7,17,.94)'); shade.addColorStop(.07, 'rgba(0,15,25,.9)');
    shade.addColorStop(.2, 'rgba(1,29,43,.6)'); shade.addColorStop(.55, 'rgba(3,38,54,.2)'); shade.addColorStop(1, 'rgba(3,38,54,0)');
    ctx.fillStyle = shade; ctx.beginPath(); ctx.arc(center.x, center.y, radius, 0, Math.PI * 2); ctx.fill();
    // Broken spiral crests follow the same circulation and converge toward the eye.
    for (let arm = 0; arm < 7; arm++) {
      ctx.beginPath();
      for (let n = 0; n <= 90; n++) {
        const fraction = n / 90, r = vortex.core * .6 + fraction * vortex.radius * .81;
        const angle = arm * Math.PI * 2 / 7 + Math.log(r / vortex.core) * 2.6 + view.time * .18;
        const wobble = Math.sin(r * .15 + view.time * .9 + arm) * .4;
        const point = project({ x: vortex.x + Math.cos(angle) * (r + wobble), y: vortex.y + Math.sin(angle) * (r + wobble) }, view);
        if (n === 0) ctx.moveTo(point.x, point.y); else ctx.lineTo(point.x, point.y);
      }
      ctx.strokeStyle = arm % 2 ? 'rgba(136,220,223,.23)' : 'rgba(185,239,229,.36)';
      ctx.lineWidth = Math.max(.7, u * .18); ctx.stroke();
    }
    ctx.restore();
  }
  dispose() {
    this.accelerator?.dispose();
    this.geometry?.dispose();
    if (this.canvas) this.canvas.width = this.canvas.height = 0;
    if (this.waveMask) this.waveMask.canvas.width = this.waveMask.canvas.height = 0;
    this.canvas = this.ctx = this.waveMask = null;
  }
}
