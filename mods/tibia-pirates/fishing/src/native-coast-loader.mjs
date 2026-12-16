import {NativeCoastView} from './native-coast-view.mjs';import {StreamedCoastView} from './streamed-coast-view.mjs';
export function nativeCoastFor(host,raster){
 const stream=raster.stream===true;if(!host.nativeCoastView||(host.nativeCoastStream??false)!==stream){host.nativeCoastView?.dispose?.();host.nativeCoastView=stream?new StreamedCoastView():new NativeCoastView();host.nativeCoastStream=stream;}
 host.nativeCoastView.source(raster.url);return host.nativeCoastView;
}
