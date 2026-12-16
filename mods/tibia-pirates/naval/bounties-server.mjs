import {randomBytes,randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {createShipWarsServer} from './server.mjs';
import {BountyCampaign} from './src/bounty-campaign.mjs';
import {BountyStore} from './src/bounty-store.mjs';

/** Explicitly opt-in host. Account deployments must supply their verified identity resolver.
 * The bundled guest launcher binds loopback and persists a server-issued opaque cookie. */
export function createBountyCampaignServer({enabled=process.env.TW_PIRATES_ARCADE==='on',store=null,authenticate=null,...options}={}){
  if(!enabled)throw Error('Ghost bounties are disabled. Set TW_PIRATES_ARCADE=on to opt in.');
  store??=new BountyStore();
  const identify=authenticate??((req,_,res)=>{
    const cookie=/\btw_bounty=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie??'')?.[1];
    let identity=store.guest(cookie);
    if(!identity){
      const token=randomBytes(32).toString('hex');identity=store.addGuest(token,'guest:'+randomUUID());
      res.setHeader('Set-Cookie',`tw_bounty=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000${req.socket.encrypted?'; Secure':''}`);
    }
    return {playerId:identity,name:'Bounty Hunter',character:null};
  });
  return createShipWarsServer({snapshotRate:15,...options,authenticate:identify,allowRestart:false,entryPage:'/web/bounties.html',matchFactory:()=>new BountyCampaign({store})});
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const store=new BountyStore(resolve(process.env.BOUNTY_DB??'build/ghost-bounties.sqlite'));
  const app=createBountyCampaignServer({store});
  const address=await app.listen(Number(process.env.SHIP_WARS_PORT??8788),'127.0.0.1');
  console.log(`Ghost bounties: http://127.0.0.1:${address.port}/`);
  for(const signal of ['SIGINT','SIGTERM'])process.on(signal,async()=>{await app.close();store.close();process.exit(0);});
}
