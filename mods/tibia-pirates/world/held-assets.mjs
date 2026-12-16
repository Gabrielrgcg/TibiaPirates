import {readFile} from 'node:fs/promises';
const base=new URL('../../../assets/client/860/held-items/',import.meta.url);

export async function serveHeldAsset(req,res,path,directory=base){
 const match=/^\/world\/held-items\/(index\.json|[1-9]\d*-[0-9a-f]{16}\.json\.gz)$/.exec(path);
 if(!match||!['GET','HEAD'].includes(req.method))return false;
 try{
  const bytes=await readFile(new URL(match[1],directory)),compressed=match[1]!=='index.json';
  res.writeHead(200,{'Content-Type':'application/json','Cache-Control':compressed?'private, max-age=31536000, immutable':'private, no-cache',...(compressed?{'Content-Encoding':'gzip'}:{})});
  res.end(req.method==='HEAD'?undefined:bytes);
 }catch(error){if(error.code!=='ENOENT')throw error;res.writeHead(404);res.end();}
 return true;
}
