/** Inverse of the classic Canvas pattern matrix; reflection masks use map-Y directly. */
export function waterLayerTransform(layer, drift = { x: 0, y: 0 }, reflection = false) {
  const c = Math.cos(layer.rotation ?? 0), s = Math.sin(layer.rotation ?? 0);
  const mx = layer.metres * (layer.stretch?.x ?? 1), my = layer.metres * (layer.stretch?.y ?? 1);
  const xx = c / mx, xy = (reflection ? s : -s) / mx, yx = -s / my, yy = (reflection ? c : -c) / my;
  return { xx, xy, yx, yy, ox: (layer.offset?.x ?? 0) - xx * drift.x - xy * drift.y, oy: (layer.offset?.y ?? 0) - yx * drift.x - yy * drift.y };
}

export const layerUv = (point, t) => ({ x: point.x * t.xx + point.y * t.xy + t.ox, y: point.x * t.yx + point.y * t.yy + t.oy });
