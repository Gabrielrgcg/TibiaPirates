// Loopback presentation review, separate from account services and real matchmaking.
import http from 'node:http';import fs from 'node:fs/promises';import path from 'node:path';import {createRequire} from 'node:module';
import {createPiratesGateway} from './server.mjs';
const root=path.resolve(import.meta.dirname,'../../..'),out=path.resolve(process.env.PIRATES_PREVIEW_OUT??'build/pirates-preview'),require=createRequire(path.join(root,'lobby/package.json'));
await require('esbuild').build({entryPoints:[path.join(root,'lobby/harness/pirates.tsx')],bundle:true,format:'esm',target:'es2022',jsxFactory:'h',jsxFragment:'Fragment',jsx:'automatic',jsxImportSource:'preact',outdir:out,loader:{'.webp':'file','.png':'file','.jpg':'file','.woff2':'file','.svg':'file','.mp3':'file'}});
const publicAssets=createPiratesGateway({store:{}});const mime={'.js':'text/javascript','.css':'text/css','.webp':'image/webp','.png':'image/png','.woff2':'font/woff2','.svg':'image/svg+xml','.mp3':'audio/mpeg'};
const server=http.createServer(async(req,res)=>{try{
 const url=new URL(req.url,'http://localhost');
 if(url.pathname.startsWith('/pirates/modules/')){req.url=req.url.slice('/pirates'.length);return publicAssets.server.emit('request',req,res);}
 if(url.pathname==='/'){res.setHeader('Content-Type','text/html');return res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tibia Pirates presentation review</title><link rel="stylesheet" href="/pirates.css"><style>body{margin:0;background:#080d15}.pirates-preview-ribbon{font:12px sans-serif;letter-spacing:.1em;padding:10px 20px;background:#1d2731;color:#d4bc89}.pirates-preview-ribbon a{color:inherit}</style></head><body><div id="tw-lobby"></div><script type="module" src="/pirates.js"></script></body></html>');}
 const file=path.resolve(out,'.'+decodeURIComponent(url.pathname));if(!file.startsWith(out+path.sep)||!mime[path.extname(file)]){res.writeHead(404);return res.end();}
 res.setHeader('Content-Type',mime[path.extname(file)]);res.end(await fs.readFile(file));
}catch(e){res.writeHead(500);res.end(e.message);}});
server.listen(Number(process.env.PIRATES_PREVIEW_PORT??8876),'127.0.0.1',()=>console.log('Tibia Pirates presentation review: http://127.0.0.1:'+server.address().port));
for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>{server.closeAllConnections();server.close();void publicAssets.close().then(()=>process.exit());});
