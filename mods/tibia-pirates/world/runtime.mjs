import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomBytes} from 'node:crypto';
import {loadWorldAtlas} from './atlas.mjs';
import {WorldStore} from './store.mjs';
import {ItemCatalogue} from './items.mjs';
import {LocalAccounts} from './accounts.mjs';
import {PersistentWorld} from './simulation.mjs';
import {createClassicRules} from './classic.mjs';
import {createWorldService} from './server.mjs';
import {buildWorldPortal,worldPortal} from './portal.mjs';

export async function createWorldRuntime({directory,atlasDirectory,standalone=false,local=false,ticketSecret,gameEntry,legacyProof,allowedOrigin}={}){
 if(!directory)throw Error('A separate world data directory is required.');await mkdir(directory,{recursive:true});
 if(local){if(!standalone)await import('./scripts/prepare-classic-skin.mjs');const file=resolve(directory,'local-secret');try{ticketSecret=await readFile(file,'utf8');}catch(error){if(error.code!=='ENOENT')throw error;ticketSecret=randomBytes(48).toString('hex');await writeFile(file,ticketSecret,{mode:0o600,flag:'wx'});}}
 let atlas=loadWorldAtlas(atlasDirectory);
 if(local&&!atlas.data.combatRevision){
  const {upgradeCombatCatalogue}=await import('./scripts/local-combat-items.mjs');
  atlas={...atlas,data:await upgradeCombatCatalogue(atlas.data)};
 }
 const items=atlas.data.items;
 const store=new WorldStore(resolve(directory,'world.sqlite'),{catalogue:new ItemCatalogue(items)}),classic=await createClassicRules(),accounts=local?new LocalAccounts(resolve(directory,'accounts.sqlite'),{secret:ticketSecret}):null;
 const world=new PersistentWorld({store,atlas,classic}),service=createWorldService({world,accounts,browserSessions:standalone,ticketSecret,local,gameEntry,legacyProof,allowedOrigin}),ui=local?resolve(directory,'ui'):resolve(import.meta.dirname,'.generated/ui');if(local&&!standalone)await buildWorldPortal(ui);
 const portal=standalone?null:worldPortal(ui);return {...service,store,accounts,atlas,portal,async close(){await service.close();accounts?.close();classic.close();store.close();}};
}
