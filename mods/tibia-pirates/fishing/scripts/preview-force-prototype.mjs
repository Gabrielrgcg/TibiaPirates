import {createFishingServer} from '../server.mjs';
import {FishingExpedition} from '../src/simulation.mjs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

export function createForcePreview({dataPath=':memory:',cookieName='deepwater_force_preview',expeditionFactory=options=>new FishingExpedition({...options,seed:860}),developmentAction}={}){
 if(!/^[a-z_]{1,48}$/.test(cookieName))throw Error('Invalid private preview cookie.');
 const cookiePattern=new RegExp('(?:^|;\\s*)'+cookieName+'=([a-f0-9-]+)');
 const app=createFishingServer({dataPath,development:true,experimentalCameras:true,forcePrototype:true,expeditionFactory,developmentAction});
 const original=app.server.listeners('request')[0];app.server.removeAllListeners('request');
 app.server.on('request',(req,res)=>{
  const cookie=cookiePattern.exec(req.headers.cookie??'');req.headers.cookie=cookie?'deepwater_guest='+cookie[1]:'';
  const setHeader=res.setHeader.bind(res);res.setHeader=(name,value)=>setHeader(name,name.toLowerCase()==='set-cookie'&&typeof value==='string'?value.replace('deepwater_guest=',cookieName+'='):value);
  if(req.url==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end('<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Deepwater force prototype</title><style>html,body,#game{margin:0;width:100%;height:100%;overflow:hidden;background:#092b38}</style><div id=game></div><script type=module src=/force-preview.mjs></script></html>');}
  if(req.url==='/force-preview.mjs'){res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'});return res.end("import {mountFishing} from '/modules/fishing/src/client.mjs';window.game=await mountFishing({element:document.querySelector('#game'),onExit:()=>location.reload()});");}
  return original(req,res);
 });return app;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const app=createForcePreview({dataPath:process.env.FISHING_FORCE_SAVE??resolve('build/force-prototype-preview/career.sqlite')});
 await app.listen(Number(process.env.FISHING_FORCE_PORT??8804),'127.0.0.1');console.log('Deepwater force prototype: http://127.0.0.1:'+(app.server.address().port)+'/');
 for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>void app.close().then(()=>process.exit()));
}
