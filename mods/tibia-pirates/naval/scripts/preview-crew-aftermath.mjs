import {createShipWarsServer} from '../server.mjs';
import {createFishingServer} from '../../fishing/server.mjs';
import {krakenReviewExpedition} from '../../fishing/scripts/preview-kraken-encounter.mjs';
import {speciesById} from '../src/marine-species.mjs';

// Separate loopback fixtures preserve any already-running games and persistent careers.
const battle=createShipWarsServer(),fishing=createFishingServer({dataPath:':memory:',development:true,experimentalCameras:true,expeditionFactory:options=>{
 const world=krakenReviewExpedition(options),ship=world.ships[0];
 for(const [i,id]of ['sea-tiger-shark','sea-great-white-shark','sea-hammerhead-shark'].entries()){
  const c=world.spawnCreature(speciesById(id));Object.assign(c,{x:ship.x+12+i*4,y:ship.y-10+i*10,z:-1,heading:Math.PI,courseHeading:Math.PI,nextCourseAt:120,vx:0,vy:0});
 }
 return world;
}});
try{
 const b=await battle.listen(Number(process.env.SHIP_WARS_PORT??0)),f=await fishing.listen(Number(process.env.FISHING_PORT??0));
 console.log('Updated Ship Wars: http://127.0.0.1:'+b.port+'/');
 console.log('Kraken + nearby predators: http://127.0.0.1:'+f.port+'/?encounter-review=1');
}catch(error){await Promise.allSettled([battle.close(),fishing.close()]);throw error;}
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>Promise.all([battle.close(),fishing.close()]).then(()=>process.exit()));
