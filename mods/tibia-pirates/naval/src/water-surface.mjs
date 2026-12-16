import {pixelContext} from './pixel-canvas.mjs';
import { REFLECTIONS, renderReflectionMask } from './water-reflections.mjs';
import { WATER_PRESET } from './water-config.mjs';
import { OceanSurface } from './ocean-surface.mjs';
// Speeds and texture sizes are in the same metres/seconds as the simulation.
// Keep the current layer free of decorative drift: it is the visual flow cue.
export const WATER_LAYERS = WATER_PRESET.waterLayers;

/** Integrate authoritative velocity, independently of camera movement and wall time. */
export class WaterMotion {
  constructor() { this.time = null; this.current = { x: 0, y: 0 }; this.offset = { x: 0, y: 0 }; }
  advance(time, current) {
    if (!Number.isFinite(time)) return;
    const flow = { x: current?.x ?? 0, y: current?.y ?? 0 };
    if (this.time !== null && time >= this.time) {
      const dt = time - this.time;
      this.offset.x += (this.current.x + flow.x) * .5 * dt;
      this.offset.y += (this.current.y + flow.y) * .5 * dt;
    } else this.offset = { x: 0, y: 0 }; // Joining or restarting a match.
    this.time = time; this.current = flow;
  }
  displacement(layer) {
    return layer.velocity ? { x: layer.velocity.x * (this.time ?? 0), y: layer.velocity.y * (this.time ?? 0) } : this.offset;
  }
}

const smooth = value => { const t = Math.min(1, Math.max(0, value)); return t * t * (3 - 2 * t); };

function blueTexture(image, layer) {
  const tile = document.createElement('canvas'), w = tile.width = image.naturalWidth, h = tile.height = image.naturalHeight;
  const ctx = pixelContext(tile,{ willReadFrequently: true });
  ctx.drawImage(image, 0, 0);
  const source = ctx.getImageData(0, 0, w, h).data, pixels = ctx.createImageData(w, h);
  // Wrap-blend the edges once at load time. The supplied clouds/screen have
  // different opposing borders; repeating them directly leaves square seams.
  const value = (x, y) => {
    const i = (y * w + x) * 4;
    return (.2126 * source[i] + .7152 * source[i + 1] + .0722 * source[i + 2]) / 255;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const wx = smooth(Math.min(x, w - 1 - x) / (w * .16)), wy = smooth(Math.min(y, h - 1 - y) / (h * .16));
    const sx = (x + Math.floor(w / 2)) % w, sy = (y + Math.floor(h / 2)) % h;
    const luma = value(x, y) * wx * wy + value(sx, y) * (1 - wx) * wy
      + value(x, sy) * wx * (1 - wy) + value(sx, sy) * (1 - wx) * (1 - wy);
    const i = (y * w + x) * 4;
    for (let channel = 0; channel < 3; channel++) pixels.data[i + channel] = layer.dark[channel] + (layer.light[channel] - layer.dark[channel]) * luma;
    pixels.data[i + 3] = source[i + 3];
  }
  ctx.putImageData(pixels, 0, 0);
  return tile;
}

/** Cached Canvas layers: no per-frame pixel processing or texture allocation. */
export class WaterSurface {
  constructor({ reflections = REFLECTIONS, useWorker = true,nativeWater=null } = {}) {
    this.motion = new WaterMotion(); this.layers = []; this.disposed = false; this.reflections = reflections;
    this.imagePromise = null; this.useWorker = useWorker;this.nativeWater=nativeWater;
    if(nativeWater){
      const noise=new Image();noise.src=new URL('../assets/water/noiseTexture.png',import.meta.url).href;
      this.imagePromise=noise.decode().then(()=>noise);this.ready=this.imagePromise;return;
    }
    this.ready = typeof Image === 'undefined' ? Promise.resolve() : Promise.all(WATER_LAYERS.map(async layer => {
      try {
        this.imagePromise ??= (async () => { const image = new Image(); image.src = new URL('../assets/water/noiseTexture.png', import.meta.url).href; await image.decode(); return image; })();
        const image = await this.imagePromise;
        if (this.disposed) return;
        if (!this.noise) {
          const source = document.createElement('canvas'); source.width = image.naturalWidth; source.height = image.naturalHeight;
          const context = pixelContext(source,{ willReadFrequently: true }); context.drawImage(image, 0, 0);
          const rgba = context.getImageData(0, 0, source.width, source.height).data, values = new Float32Array(source.width * source.height);
          for (let n = 0; n < values.length; n++) values[n] = (.2126 * rgba[n * 4] + .7152 * rgba[n * 4 + 1] + .0722 * rgba[n * 4 + 2]) / 255;
          this.noise = { width: source.width, height: source.height, values };
          if (this.useWorker && typeof Worker !== 'undefined') try {
            this.worker = new Worker(new URL('./water-worker.mjs', import.meta.url), { type: 'module' });
            this.worker.postMessage({ noise: this.noise });
            this.worker.onmessage = ({ data }) => { this.busy = false; if (!this.disposed) this.completedReflection={...data,view:this.pendingMaskView}; };
            this.worker.onerror = () => { this.worker?.terminate(); this.worker = null; this.busy = false; this.lastMask = null; };
          } catch { this.worker = null; }
        }
        const canvas = blueTexture(image, layer);
        // Detach the readback canvas from the repeated drawing path when the browser supports bitmaps.
        const tile = typeof createImageBitmap === 'function' ? await createImageBitmap(canvas).catch(() => canvas) : canvas;
        if (!this.disposed) this.layers.push({ ...layer, tile, patterns: new WeakMap() });
        else tile.close?.();
      } catch (error) { if (!this.disposed) console.warn(`Water texture ${layer.file} could not load`, error); }
    }));
  }
  prewarm(viewport){
    return this.prewarmPromise??=(async()=>{await this.ready;if(this.disposed||this.layers.length!==WATER_LAYERS.length)return false;this.ocean??=new OceanSurface();return this.ocean.prewarm(this,viewport);})();
  }
  dispose() { this.disposed = true; this.worker?.terminate(); this.worker = null; this.ocean?.dispose(); for (const layer of this.layers) layer.tile.close?.(); this.layers.length = 0; this.surface = this.mask = this.noise = this.recycle = this.completedReflection = null; }
  uploadReflection({ width, height, pixels, view }) {
    if (!this.mask) { const canvas = document.createElement('canvas'); this.mask = { canvas, ctx: pixelContext(canvas) }; }
    this.mask.view = view;
    this.mask.revision = (this.mask.revision ?? 0) + 1;
    if (this.mask.canvas.width !== width) this.mask.canvas.width = width; if (this.mask.canvas.height !== height) this.mask.canvas.height = height;
    this.mask.ctx.putImageData(new ImageData(pixels, width, height), 0, 0);
  }
  prepareReflections(view) {
    if(this.completedReflection){const result=this.completedReflection;this.completedReflection=null;if(result.key===this.lastMask)this.uploadReflection(result);this.recycle=result.pixels;}
    if (!this.noise || !this.reflections || this.reflections.enabled === false) return;
    const ratio = Math.min(this.reflections.resolution, this.reflections.maxWidth / view.width);
    const maskView = { ...view, width: Math.max(1, Math.round(view.width * ratio * 1.15)), height: Math.max(1, Math.round(view.height * ratio * 1.15)), unit: view.unit * ratio,
      camera: { ...view.camera, offsetY: view.camera.offsetY * ratio }, time: Math.floor(view.time * this.reflections.frequency) / this.reflections.frequency };
    const worldU = view.unit * view.camera.zoom, panX = Math.floor(view.camera.x / Math.max(.1, view.width / worldU * .08)), panY = Math.floor(view.camera.y / Math.max(.1, view.height / worldU * .08));
    const key = JSON.stringify([maskView.time, maskView.width, maskView.height, Math.round(view.camera.zoom * 100), panX, panY]); this.reflectionKey = key;
    if (key !== this.lastMask && !this.busy) {
      this.lastMask = key;
      const pixels = this.recycle?.length === maskView.width * maskView.height * 4 ? this.recycle : new Uint8ClampedArray(maskView.width * maskView.height * 4); this.recycle = null;
      if (this.worker) { this.busy = true; this.pendingMaskView = maskView; this.worker.postMessage({ key, view: maskView, pixels, settings: this.reflections }, [pixels.buffer]); }
      else { this.recycle = renderReflectionMask(this.noise, maskView, pixels, this.reflections); this.uploadReflection({ ...maskView, pixels: this.recycle, view: maskView }); }
    }
  }
  paintReflections(ctx, view) {
    this.prepareReflections(view);
    if (this.mask && this.reflections && this.reflections.enabled !== false) {
      const old = this.mask.view, scale = view.unit * view.camera.zoom / (old.unit * old.camera.zoom), u = view.unit * view.camera.zoom;
      const x = view.width / 2 + (old.camera.x - view.camera.x) * u - old.width / 2 * scale;
      const y = view.height * .53 + view.camera.offsetY + (view.camera.y - old.camera.y) * u - (old.height * .53 + old.camera.offsetY) * scale;
      ctx.save(); ctx.globalAlpha = this.reflections.opacity ?? 1; ctx.imageSmoothingEnabled = true; ctx.drawImage(this.mask.canvas, x, y, old.width * scale, old.height * scale); ctx.restore();
    }
  }
  paint(ctx, view, resolution = .5,pixelSize=1) {
    if (!view.width || !view.height) return;
    view={...view,waterPixelSize:pixelSize};resolution=Math.min(resolution,1/pixelSize);
    if ((view.oceanEffects && (view.oceanEffects.waves.length || view.oceanEffects.vortex)) || this.layers.length === WATER_LAYERS.length) {
      view = { ...view, oceanEffects: view.oceanEffects ?? { waves: [], vortex: null } };
      this.ocean ??= new OceanSurface();
      const painted = this.ocean.paint(ctx, view, (target, sourceView) => {
        this.draw(target, sourceView); this.paintReflections(target, sourceView); this.ocean.paintWaves(target, sourceView, this.noise);
      }, resolution, this);
      if (painted !== false) return;
    }
    if (!this.surface) {
      const canvas = document.createElement('canvas'); this.surface = { canvas, ctx: pixelContext(canvas,{ alpha: false }) };
    }
    const { canvas, ctx: buffer } = this.surface;
    const scale=resolution*(view.waterResolutionScale??1);
    const width = Math.max(1, Math.round(view.width * scale)), height = Math.max(1, Math.round(view.height * scale));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    buffer.setTransform(1, 0, 0, 1, 0, 0);
    this.draw(buffer, { ...view, width: view.width * scale, height: view.height * scale,
      unit: view.unit * scale, camera: { ...view.camera, offsetY: view.camera.offsetY * scale } });
    ctx.imageSmoothingEnabled = pixelSize===1; ctx.drawImage(canvas, 0, 0, view.width, view.height);
    this.paintReflections(ctx, view);
  }
  draw(ctx, { width, height, camera, unit, time, current, oceanEffects }) {
    this.motion.advance(time, current);
    ctx.fillStyle = oceanEffects?.palette?.base??WATER_PRESET.baseColor; ctx.fillRect(0, 0, width, height);
    const u = unit * camera.zoom;
    // Fixed compositing order even when image loads finish out of order.
    for (const config of WATER_LAYERS) {
      const layer = this.layers.find(value => value.id === config.id); if (!layer || layer.enabled === false) continue;
      let pattern = layer.patterns.get(ctx);
      if (!pattern) { pattern = ctx.createPattern(layer.tile, 'repeat'); if (!pattern) continue; layer.patterns.set(ctx, pattern); }
      const drift = this.motion.displacement(layer), rotation = layer.rotation ?? 0;
      const c = Math.cos(rotation), s = Math.sin(rotation);
      const sx = layer.metres * u * (layer.stretch?.x ?? 1) / layer.tile.width;
      const sy = layer.metres * u * (layer.stretch?.y ?? 1) / layer.tile.height;
      const ox = (layer.offset?.x ?? 0) * layer.tile.width, oy = (layer.offset?.y ?? 0) * layer.tile.height;
      // North is +world Y and -screen Y, just like ships and the current globe.
      // Transform the repeating pattern rather than the viewport, so rotated,
      // stretched tiles still fill every screen corner and keep their world phase.
      pattern.setTransform({ a: c * sx, b: s * sx, c: -s * sy, d: c * sy,
        e: width / 2 + (drift.x - camera.x) * u - c * sx * ox + s * sy * oy,
        f: height * .53 + camera.offsetY + (camera.y - drift.y) * u - s * sx * ox - c * sy * oy });
      ctx.save(); ctx.globalAlpha = layer.opacity; ctx.imageSmoothingEnabled = true;
      ctx.fillStyle = pattern; ctx.fillRect(0, 0, width, height); ctx.restore();
    }
    if (oceanEffects?.weather?.darkness > 0) {
      ctx.save(); ctx.globalAlpha = oceanEffects.weather.darkness; ctx.fillStyle = '#061524';
      ctx.fillRect(0, 0, width, height); ctx.restore();
    }
  }
}
