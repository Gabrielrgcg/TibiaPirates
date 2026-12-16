import {navalOutlineRaster} from './naval-outline.mjs';
import { compileShipSurfaces } from './ship-surfaces.mjs';
import {renderSurfacePose} from './surface-pose.mjs';
import {SurfaceGeometryCache} from './surface-geometry-cache.mjs';
import {encodeSurfaceHeights} from './water-material.mjs';
import {sampledSurface} from './surface-sampling.mjs';
import {clipSurfaceHeight} from './surface-height-clip.mjs';
import {rasterBatch} from './raster-batch.mjs';

let geometry;
const rasters = new Map();
// Only one batch is in flight. The renderer replaces queued work with the
// currently visible angles instead of accumulating frames behind the player.
globalThis.onmessage = ({ data }) => {
  if (data.models) { geometry = new SurfaceGeometryCache(compileShipSurfaces(data.models)); globalThis.postMessage({ ready: true }); return; }
  const {images,deferred} = rasterBatch(data.jobs,job => {
    const rasterStart=performance.now();
    const compiled = sampledSurface(geometry.get(job.kind,job),job.sampling);
    const raster = renderSurfacePose(compiled, job.angle, rasters.get(job.kind),job.pose);
    rasters.set(job.kind, raster);
    const outlined=job.contours?navalOutlineRaster(raster,compiled):null;
    const surface=job.water?{...(outlined?.surface??{heights:encodeSurfaceHeights(compiled,raster),...compiled.model.options}),rasterDensity:job.sampling?.density??1}:undefined;
    const clipped=clipSurfaceHeight(job.water&&outlined?outlined:raster,compiled,job.minHeight,!job.water?outlined?.contour:null);
    return { ...job,surface,...clipped, geometryBuilds:geometry.builds,geometryHits:geometry.hits,rasterMs:performance.now()-rasterStart, width: raster.width, height: raster.height, pixels: clipped.pixels.slice() };
  });
  globalThis.postMessage({ images,deferred }, images.flatMap(image => [image.pixels.buffer,...(image.contour?[image.contour.buffer]:[]),...(image.surface?[image.surface.heights.pixels.buffer]:[])]));
  // Visible pixels leave first. Static warmup never allocates a raster or delays this batch's delivery.
  geometry.prewarm(data.prewarm??[],{limit:2,milliseconds:2});
};
