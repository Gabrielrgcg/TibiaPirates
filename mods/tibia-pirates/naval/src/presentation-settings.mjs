import {WaterResolution} from './water-resolution.mjs';
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
export const QUALITY = Object.freeze({
  low: Object.freeze({ pixelRatio: .75, waterSegments: 40, deckLines: false, splashDetail:.5, bloodSegments:8 }),
  balanced: Object.freeze({ pixelRatio: 1.25, waterSegments: 64, deckLines: true, splashDetail:.75, bloodSegments:12 }),
  high: Object.freeze({ pixelRatio: 1.5, waterSegments: 80, deckLines: true, splashDetail:1, bloodSegments:16 }),
});
export const PRESENTATION_DEFAULTS = Object.freeze({ quality: 'high', fov: 70, sensitivity: 1, invertY: false, cinematic: true, adaptive: false, adaptiveWater:false,edgeScroll:true,waterPixelSize:1 });

/** Cosmetic budgets only: view distance, physics, targets and gameplay cues are invariant. */
export class PresentationSettings {
  constructor(value = {}) { this.value = { ...PRESENTATION_DEFAULTS };this.water=new WaterResolution(); this.scale = 1; this.pressure = 0; this.update(value); }
  update(patch) {
    const next = { ...this.value };
    if (patch.quality !== undefined) {
      if (!Object.hasOwn(QUALITY, patch.quality)) throw new RangeError('Unknown presentation quality.');
      next.quality = patch.quality;
    }
    for (const [key,min,max] of [['fov',50,100],['sensitivity',.25,3]]) if (Number.isFinite(patch[key])) next[key] = clamp(patch[key],min,max);
    if(Number.isFinite(patch.waterPixelSize))next.waterPixelSize=Math.round(clamp(patch.waterPixelSize,1,4));
    for (const key of ['invertY','cinematic','adaptive','adaptiveWater','edgeScroll','worldLighting']) if (typeof patch[key] === 'boolean') next[key] = patch[key];
    this.value = next; this.scale = 1; this.pressure = 0;this.water.reset();
    return this.value;
  }
  get budget() { return QUALITY[this.value.quality]; }
  pixelRatio(deviceRatio = 1) { return Math.min(deviceRatio,this.budget.pixelRatio) * this.scale; }
  observe(milliseconds, dt,{waterActive=true,waterVisible=true,workMilliseconds=milliseconds}={}) {
    if(this.value.adaptiveWater&&this.value.waterPixelSize===1&&waterVisible)this.water.observe(milliseconds,dt,{active:waterActive,workMilliseconds});
    if (!this.value.adaptive || !Number.isFinite(milliseconds) || dt <= 0 || dt > .1) return;
    if (milliseconds > 28) this.pressure = Math.max(0,this.pressure) + dt;
    else if (milliseconds < 18) this.pressure = Math.min(0,this.pressure) - dt;
    else this.pressure = 0;
    if (this.pressure > 2) { this.scale = Math.max(.6,this.scale-.1); this.pressure=0; }
    if (this.pressure < -8) { this.scale = Math.min(1,this.scale+.05); this.pressure=0; }
  }
}
