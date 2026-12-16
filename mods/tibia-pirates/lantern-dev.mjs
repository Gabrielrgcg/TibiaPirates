import {createServer} from 'node:http';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

/** Old story databases remain archived; both local bookmarks now enter one persistent world. */
export function createLanternRedirect({worldPort=8787}={}){
 if(!Number.isSafeInteger(worldPort)||worldPort<1||worldPort>65535)throw Error('Invalid primary world port.');
 const server=createServer((req,res)=>{res.writeHead(302,{Location:`http://127.0.0.1:${worldPort}/`,'Cache-Control':'no-store'});res.end();});server.headersTimeout=5000;
 return {server,async listen(port=8788){await new Promise((ok,fail)=>{server.once('error',fail);server.listen(port,'127.0.0.1',ok);});return server.address();},async close(){server.closeAllConnections();if(server.listening)await new Promise(ok=>server.close(ok));}};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){const app=createLanternRedirect({worldPort:Number(process.env.PIRATES_WORLD_PORT??8787)}),address=await app.listen(Number(process.env.PIRATES_PORT??8788));console.log(`Lantern bookmark: http://127.0.0.1:${address.port}/ → primary Pirates world`);for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>void app.close().then(()=>process.exit()));}
