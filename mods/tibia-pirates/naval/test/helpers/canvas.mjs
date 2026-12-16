// Real projection/rasterization, with only the browser canvas operations stubbed.
export function installCanvas(t) {
  const originals = new Map(), stats = { canvases: 0, uploads: 0 };
  const noop = () => {};
  const context = new Proxy({
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
    createPattern: () => ({ setTransform: noop }), measureText: text => ({ width: text.length * 5 }),
    putImageData: () => { stats.uploads++; },
  }, { get: (target, key) => target[key] ?? noop });
  const makeCanvas = () => { stats.canvases++; return { width: 1280, height: 800, getContext: () => context, getBoundingClientRect: () => ({ width: 1280, height: 800 }) }; };
  for (const [key, value] of Object.entries({
    document: { createElement: makeCanvas }, devicePixelRatio: 1,
    ResizeObserver: class { observe() {} disconnect() {} },
    ImageData: class { constructor(data, width, height) { Object.assign(this, { data, width, height }); } },
  })) { originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key)); Object.defineProperty(globalThis, key, { configurable: true, writable: true, value }); }
  const restore = () => { for (const [key, descriptor] of originals) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; } };
  t?.after(restore);
  return { context, stats, makeCanvas, restore };
}
