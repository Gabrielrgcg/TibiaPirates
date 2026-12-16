import {readFile} from 'node:fs/promises';
const pages=new Map([['/','index.html'],['/world/','world.html'],['/world','world.html'],['/versus','versus.html'],['/style.css','style.css'],['/island.mjs','island.mjs'],['/versus.mjs','versus.mjs'],['/world.mjs','world.mjs'],['/account.mjs','account.mjs'],['/roster.mjs','roster.mjs']]);
const types={html:'text/html',css:'text/css',mjs:'text/javascript'};
export async function createLocalLobby({privateWorld=false}={}){
 return async(req,res,url,view)=>{
  const file=view??pages.get(url.pathname);
  if(!file)return false;
  if(!['HEAD','GET'].includes(req.method)){res.writeHead(405);res.end();return true;}
  let bytes=await readFile(new URL('../../../web/'+file,import.meta.url));
  if(file==='index.html'){
   const fields=privateWorld?{
    mode:'data-mainland',
    world:'Explore Rookgaard and the mainland with a persistent character, from the surface to the deepest caves.',
    account:'<b id="captain"></b> · <button class="link" id="logout">Log out</button>',
    script:'<script type="module" src="/account.mjs"></script>'
   }:{
    mode:'data-standalone',world:'Explore Saltwind Cay, hunt shore rats and trade your finds with the islanders.',
    account:'Local play · Progress saved on this computer',script:''
   };
   bytes=bytes.toString().replace(/{{(\w+)}}/g,(_,key)=>fields[key]);
  }
  res.writeHead(200,{'Content-Type':types[file.split('.').pop()]+'; charset=utf-8','Cache-Control':'no-store'});
  res.end(req.method==='HEAD'?undefined:bytes);return true;
 };
}
