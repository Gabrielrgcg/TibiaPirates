import {createShipWarsServer} from '../naval/server.mjs';
import {BountyCampaign} from '../naval/src/bounty-campaign.mjs';

const reply=(res,status,error)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({error}));};
/** Each character has one private simulation; identities come exclusively from the TFS lease. */
export function createArcadeHost({authority,ledger,slots=1,now=Date.now}){
  if(!Number.isInteger(slots)||slots<1||slots>4)throw Error('Arcade capacity must be between one and four voyages.');
  const active=new Map();
  async function handle(req,res,url){
    const route=/^\/arcade\/([1-9][0-9]*)\/api\/([a-z-]+)$/.exec(url.pathname);
    if(!route)return false;
    const [,id,action]=route,token=req.headers.authorization?.replace(/^Bearer /,'');
    let entry=active.get(id);
    if(action==='session'){
      const character=await authority.authorizeArcade(token);
      if(!character||String(character.id)!==id){reply(res,403,'Enter Solo Arcade through Tibia Pirates.');return true;}
      entry=active.get(id);
      if(entry&&entry.ticket!==token){
        active.delete(id);await entry.game.close();entry=active.get(id);
      }
      if(!entry){
        if(active.size>=slots){reply(res,503,'All Arcade voyages are occupied. Try again shortly.');return true;}
        const game=createShipWarsServer({snapshotRate:15,allowRestart:false,resumeCampaign:true,
          resolveCardUnlocks:async request=>{const approved=await authority.authorizeArcade(request.headers.authorization?.replace(/^Bearer /,''));return approved?await authority.cardUnlocks?.(approved.id)??[]:[];},
          matchFactory:()=>new BountyCampaign({store:ledger}),
          authenticate:async request=>{
            const approved=await authority.authorizeArcade(request.headers.authorization?.replace(/^Bearer /,''));
            return approved&&String(approved.id)===id?{playerId:id,name:approved.name,character:approved}:null;
          }});
        entry={game,ticket:token,seen:now()};active.set(id,entry);
      }
    }
    if(!entry||!await authority.authorizeArcade(entry.ticket)){reply(res,403,'Your Arcade reservation expired. Return to Tibia Pirates.');return true;}
    entry.seen=now();req.url='/api/'+action+url.search;
    entry.game.server.emit('request',req,res);return true;
  }
  async function discard(id,entry){
    if(active.get(id)!==entry)return;
    active.delete(id);await entry.game.close();
  }
  async function tick(){
    for(const [id,entry]of active){
      if(!await authority.authorizeArcade(entry.ticket)||(!entry.game.connected&&now()-entry.seen>60000)){
        await discard(id,entry);
      }else if(entry.game.connected&&!await authority.touchArcade(entry.ticket)){
        await discard(id,entry);
      }
    }
  }
  return {handle,tick,active,async close(){for(const entry of active.values())await entry.game.close();active.clear();}};
}
