import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';
import {createFishingServer} from '../server.mjs';import {FishingExpedition} from '../src/simulation.mjs';import {speciesById} from '../src/catalog.mjs';import {KrakenEncounters} from '../src/kraken-encounter.mjs';
export function leviathanReviewExpedition(options={}){
 const world=new FishingExpedition({...options,seed:42,pathLeviathan:true}),s=world.ships[0],c=world.creatures.find(c=>c.serpentine)??world.spawnCreature(speciesById('sea-leviathan'));
 Object.assign(c,{x:s.x+22,y:s.y,heading:Math.PI,courseHeading:Math.PI,nextCourseAt:120,vx:0,vy:0,z:-4,vz:0});world.creatures=[c];world.krakens=new KrakenEncounters();world.leviathans.clear();world.leviathans.add(c,0);
 world.environment.sample=()=>({wind:{x:0,y:0},current:{x:0,y:0}});return world;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const app=createFishingServer({dataPath:':memory:',development:true,expeditionFactory:leviathanReviewExpedition});const address=await app.listen(Number(process.env.FISHING_PORT??0),'127.0.0.1');console.log(`Leviathan review: http://127.0.0.1:${address.port}/?encounter-review=1`);for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>app.close().then(()=>process.exit()));
}
