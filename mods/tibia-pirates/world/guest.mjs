import {mkdir} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {resolve} from 'node:path';
import {WorldStore} from './store.mjs';
import {ItemCatalogue} from './items.mjs';
import {createClassicRules} from './classic.mjs';
import {PersistentWorld} from './simulation.mjs';
import {createWorldService} from './server.mjs';
import {createIsland} from './island.mjs';
import {worldPortal} from './portal.mjs';
import {loadWorldAtlas} from './atlas.mjs';

export async function createGuestWorld(directory,atlasDirectory){
 if(atlasDirectory)await import('./scripts/prepare-classic-skin.mjs');
 const atlas=atlasDirectory?loadWorldAtlas(atlasDirectory):createIsland();
 await mkdir(directory,{recursive:true});
 const store=new WorldStore(resolve(directory,atlasDirectory?'mainland.sqlite':'saltwind.sqlite'),{catalogue:new ItemCatalogue(atlas.data.items)});
 const classic=await createClassicRules();
 const world=new PersistentWorld({store,atlas,classic});
 const service=createWorldService({world,local:true,guestAccess:true,ticketSecret:randomBytes(48).toString('hex')});
 const serveSkin=worldPortal(directory);
 const portal=async(req,res,url)=>Boolean(atlasDirectory&&url.pathname.startsWith('/world/ui/skin/'))&&serveSkin(req,res,url);
 return {...service,store,atlas,portal,async close(){await service.close();store.close();classic.close();}};
}
