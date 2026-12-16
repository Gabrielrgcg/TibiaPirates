import {createFishingServer} from '../server.mjs';
import {FishingExpedition} from '../src/simulation.mjs';
import {speciesById} from '../src/catalog.mjs';
import {KrakenEncounters} from '../src/kraken-encounter.mjs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
/** A private, calm-water encounter fixture; all combat still uses ordinary inputs and server physics. */
export function krakenReviewExpedition(options={}){
 const match=new FishingExpedition({...options,seed:42,linkedKraken:true});
 const c=match.creatures.find(c=>c.speciesId==='sea-kraken')??match.spawnCreature(speciesById('sea-kraken'));
 const ship=match.ships[0];Object.assign(c,{x:ship.x+16,y:ship.y,heading:Math.PI,courseHeading:Math.PI,nextCourseAt:120,vx:0,vy:0});
 match.creatures=[c];match.krakens=new KrakenEncounters({linked:true});match.krakens.add(c);
 match.environment.sample=()=>({wind:{x:0,y:0},current:{x:0,y:0}});
 return match;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
const app=createFishingServer({dataPath:':memory:',development:true,experimentalCameras:true,expeditionFactory:krakenReviewExpedition});
const address=await app.listen(Number(process.env.FISHING_PORT??0),'127.0.0.1');
console.log(`Kraken encounter review: http://127.0.0.1:${address.port}/?encounter-review=1`);
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>app.close().then(()=>process.exit()));
}
