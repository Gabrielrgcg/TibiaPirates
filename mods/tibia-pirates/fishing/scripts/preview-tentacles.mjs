import {createFishingServer} from '../server.mjs';
const app=createFishingServer({dataPath:':memory:'});
try{
  const address=await app.listen(Number(process.env.FISHING_PORT??0),'127.0.0.1');
  console.log(`Kraken Tentacle Studio: http://127.0.0.1:${address.port}/tentacles.html`);
}catch(error){await app.close();throw error;}
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>app.close().then(()=>process.exit()));
