/** Shared CPU/GPU sampling grid and 12 Hz cadence, including the camera overscan. */
export function waveLightingFrame(view){
 const ratio=Math.min(.25,112/view.width,84/view.height);
 const sample={...view,width:Math.ceil(view.width*ratio*1.14),height:Math.ceil(view.height*ratio*1.14),unit:view.unit*ratio,time:Math.floor(view.time*12)/12,camera:{...view.camera,offsetY:view.camera.offsetY*ratio}};
 const u=view.unit*view.camera.zoom,panX=Math.floor(view.camera.x/Math.max(.1,view.width/u*.06)),panY=Math.floor(view.camera.y/Math.max(.1,view.height/u*.06)),weather=view.oceanEffects.weather;
 const signature=weather&&view.oceanEffects.seaState?[view.oceanEffects.seaState,weather.next,Math.round((weather.blend??0)*16)]:[view.oceanEffects.waves,weather?.foam];
 return {view:sample,key:JSON.stringify([sample.time,sample.width,sample.height,Math.round(view.camera.zoom*100),panX,panY,signature])};
}

/** Combined surface normals and sparse crest foam, in the same world space as vessel heave. */
export function renderWaveLighting(view, pixels, noise) {
  const { width, height, camera, unit, time, oceanEffects } = view, u = unit * camera.zoom;
  pixels ??= new Uint8ClampedArray(width * height * 4);
  const waves = oceanEffects.waves.filter(wave => wave.wavelength * u >= 4).map(wave => {
    const k = Math.PI * 2 / wave.wavelength;
    return { amplitude: wave.amplitude, x: Math.cos(wave.direction) * k, y: Math.sin(wave.direction) * k, phase: -k * wave.speed * time };
  });
  if (!waves.length) { pixels.fill(0); return pixels; }
  const amplitude = waves.reduce((sum, wave) => sum + wave.amplitude, 0), foam = oceanEffects.weather?.foam ?? 1;
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i += 4) {
    const wx = camera.x + (x - width / 2) / u, wy = camera.y - (y - height * .53 - camera.offsetY) / u;
    let heightAt = 0, nx = 0, ny = 0;
    for (const wave of waves) {
      const phase = wx * wave.x + wy * wave.y + wave.phase, slope = wave.amplitude * Math.cos(phase);
      heightAt += wave.amplitude * Math.sin(phase); nx += wave.x * slope; ny += wave.y * slope;
    }
    let grain = 1;
    if (noise) {
      const px = ((Math.floor(wx * 6) % noise.width) + noise.width) % noise.width;
      const py = ((Math.floor(wy * 6) % noise.height) + noise.height) % noise.height;
      grain = Math.max(0, noise.values[py * noise.width + px] - .45) * 3;
    }
    const crest = amplitude ? Math.max(0, heightAt / amplitude - .45) * grain * foam * .3 : 0;
    const lighting = (-nx * .5 + ny * .8) * .55 + crest, bright = lighting >= 0;
    pixels[i] = bright ? 185 : 1; pixels[i + 1] = bright ? 235 : 16; pixels[i + 2] = bright ? 232 : 30;
    pixels[i + 3] = Math.min(.35, Math.abs(lighting)) * 255;
  }
  return pixels;
}
