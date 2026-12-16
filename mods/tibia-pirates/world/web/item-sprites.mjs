import {LAND_GROUND_HEIGHT} from '../../naval/src/land-surfaces.mjs';

/** Native sprites anchor their bottom-right tile; installed raster spacing can differ from physical storeys. */
export function itemSpritePose(item,image,types,nativeFloorScale=1.75/2,nativeElevationCap=Infinity){
 const type=types?.get(item.art),size=image??(type?{width:type.width*32,height:type.height*32}:null);if(!size)return null;const physical=item.point??item.position,point=item.source?{...physical,z:LAND_GROUND_HEIGHT+Math.round((7-item.source.floor)*32*nativeFloorScale)/16+Math.min(item.visualElevation??0,nativeElevationCap/16)}:physical;
 return {point,width:size.width,height:size.height,x:size.width-16+(type?.displacement?.[0]??0),y:size.height-16+(type?.displacement?.[1]??0)};
}
