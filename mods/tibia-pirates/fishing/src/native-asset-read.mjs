import {readWorldAsset} from './world-asset-read.mjs';

export function readNativeAsset(fetchImpl,url,options,consume,config={}){
 return readWorldAsset(fetchImpl,url,options,consume,{...config,transientStatuses:[408,429,500,502,503,504]});
}
export const recoverableNativeError=error=>Boolean(error&&(error instanceof TypeError||error.name==='TransientAssetError'||recoverableNativeError(error.cause)));
