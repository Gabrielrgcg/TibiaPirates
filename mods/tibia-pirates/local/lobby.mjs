import {readFile} from 'node:fs/promises';
const pages=new Map([['/','index.html'],['/world/','world.html'],['/world','world.html'],['/versus','versus.html'],['/style.css','style.css'],['/island.mjs','island.mjs'],['/versus.mjs','versus.mjs'],['/world.mjs','world.mjs']]);
const types={html:'text/html',css:'text/css',mjs:'text/javascript'};
export async function createLocalLobby(){
 return async(req,res,url)=>{
  const file=pages.get(url.pathname);
  if(!file)return false;
  if(!['HEAD','GET'].includes(req.method)){res.writeHead(405);res.end();return true;}
  const bytes=await readFile(new URL('../../../web/'+file,import.meta.url));
  res.writeHead(200,{'Content-Type':types[file.split('.').pop()]+'; charset=utf-8','Cache-Control':'no-store'});
  res.end(req.method==='HEAD'?undefined:bytes);return true;
 };
}
