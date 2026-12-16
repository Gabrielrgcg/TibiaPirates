/** Retry only interrupted, idempotent asset reads. Validation errors remain fatal. */
export async function readWorldAsset(fetchImpl,url,options,consume,{pause=ms=>new Promise(resolve=>setTimeout(resolve,ms)),transientStatuses=[]}={}){
 for(let attempt=1;attempt<=3;attempt++){
  options.signal?.throwIfAborted();
  try{const response=await fetchImpl(url,options);if(transientStatuses.includes(response.status)){const error=Error('Temporary asset response: '+response.status);error.name='TransientAssetError';throw error;}return await consume(response);}
  catch(error){
   if(options.signal?.aborted||!(error instanceof TypeError)&&error.name!=='TransientAssetError')throw error;
   if(attempt===3)throw Error('Could not load '+url.split('?')[0]+' after 3 attempts.',{cause:error});
   await pause(attempt*150);
  }
 }
}
