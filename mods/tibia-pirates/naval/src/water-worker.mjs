import { renderReflectionMask } from './water-reflections.mjs';
let noise;
globalThis.onmessage = ({ data }) => {
  if (data.noise) { noise = data.noise; return; }
  const pixels = renderReflectionMask(noise, data.view, data.pixels, data.settings);
  globalThis.postMessage({ key: data.key, width: data.view.width, height: data.view.height, pixels }, [pixels.buffer]);
};
