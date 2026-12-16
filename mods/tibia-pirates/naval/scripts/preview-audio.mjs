import {createShipWarsServer} from '../server.mjs';
const app=createShipWarsServer({entryPage:'/web/audio.html',matchOptions:{bots:false}});
const address=await app.listen(Number(process.env.PIRATES_AUDIO_PORT??8815),'127.0.0.1');
console.log(`Pirates audio workshop: http://127.0.0.1:${address.port}/`);
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,async()=>{await app.close();process.exit(0);});
