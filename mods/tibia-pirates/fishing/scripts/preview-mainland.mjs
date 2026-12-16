import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createForcePreview} from './preview-force-prototype.mjs';
import {mainlandAssets} from './mainland-assets.mjs';
import {mainlandJump} from './mainland-jump.mjs';
import {FishingExpedition} from '../src/simulation.mjs';
import {validateCoastalMap} from '../src/coastal-map.mjs';
import {loadMainland} from '../../naval/mainland.mjs';

export function createMainlandPreview({directory=resolve('assets/map/mainland'),dataPath=':memory:'}={}){
 const mainland=loadMainland({enabled:true,directory}),profile=mainland.profile,cities=JSON.parse(readFileSync(resolve(directory,'waypoints.json'))),serveAssets=mainland.serve;
 const app=createForcePreview({dataPath,cookieName:'deepwater_mainland_test',expeditionFactory:options=>new FishingExpedition({...options,seed:860,coastalMap:profile}),developmentAction:(room,session,body)=>mainlandJump(room,session,body,cities)});
 const original=app.server.listeners('request')[0];app.server.removeAllListeners('request');
 app.server.on('request',async(req,res)=>{
  if(req.url==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end('<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Tibia mainland · Fishing test</title><style>html,body,#game{margin:0;width:100%;height:100%;overflow:hidden;background:#092b38}</style><div id=game></div><script type=module src=/mainland-preview.mjs></script></html>');}
  if(req.url==='/mainland-preview.mjs'){res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'});return res.end(`
import {mountFishing} from '/modules/fishing/src/client.mjs';
window.game=await mountFishing({element:document.querySelector('#game'),onExit:()=>location.reload()});
const cities=${JSON.stringify(cities)},panel=document.createElement('aside');
panel.style.cssText='position:fixed;left:12px;top:78px;z-index:300;background:#102d35ee;color:#f2ddb0;border:1px solid #9e8849;border-radius:6px;padding:9px;font:12px system-ui;max-width:330px';
panel.innerHTML='<b>ROOKGAARD + MAINLAND · floors 0–15</b><div style="display:flex;gap:5px;margin-top:7px"><select aria-label="Mainland city" data-mainland-city></select><button data-mainland-view>View city</button><button data-mainland-follow>Follow boat</button></div><div style="margin-top:6px"><button data-mainland-jump>Move boat offshore</button> <small data-mainland-note>Cast off to sail or jump.</small></div>';
const select=panel.querySelector('select'),note=panel.querySelector('[data-mainland-note]');for(const c of cities){const o=document.createElement('option');o.value=c.id;o.textContent=c.name;select.append(o);}select.value='thais';
panel.querySelector('[data-mainland-view]').onclick=()=>{const c=cities.find(c=>c.id===select.value),r=game.renderer;void r.setCameraMode('p45');r.followPlayer();r.cinematicTarget={...c.view};r.cameraReady=false;note.textContent='Viewing '+c.name+'; boat keeps sailing.';};
panel.querySelector('[data-mainland-follow]').onclick=()=>{game.renderer.followPlayer();note.textContent='Following your boat.';};
panel.querySelector('[data-mainland-jump]').onclick=async()=>{const button=panel.querySelector('[data-mainland-jump]');button.disabled=true;try{const data=await game.transport.command('development',{action:'mainland-jump',cityId:select.value});if(data?.error)throw Error(data.error);game.renderer.walker.cancelRoute();game.renderer.followPlayer();note.textContent='Boat moved to '+select.selectedOptions[0].textContent+' offshore.';}catch(error){note.textContent=error.message;}finally{button.disabled=false;}};
document.body.append(panel);
`);}
  if(await serveAssets(req,res))return;return original(req,res);
 });return app;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const app=createMainlandPreview({dataPath:process.env.FISHING_MAINLAND_SAVE??resolve('build/mainland-preview/career.sqlite')});
 await app.listen(Number(process.env.FISHING_MAINLAND_PORT??8806),'127.0.0.1');console.log('Tibia mainland Fishing test: http://127.0.0.1:'+app.server.address().port+'/');
 for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>void app.close().then(()=>process.exit()));
}
