import {randomBytes} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
import {loadMainland} from '../../naval/mainland.mjs';
import {expForLevel} from '../balance.mjs';

const directory=resolve(process.env.PIRATES_YARD_DIRECTORY??resolve(import.meta.dirname,'../../../../build/pirates-weapon-yard'));
const port=Number(process.env.PIRATES_YARD_PORT??8796);
const weapons=[2427,11323,2414,2425,2426,3964,2391,2377,2384,2392,2516,2512,2455,2456,2190];
await mkdir(directory,{recursive:true});
const app=await createPiratesDev({directory,mainland:loadMainland({enabled:true}),worldEnabled:true});
try{
 const {world,accounts,store}=app.world;
 const floor=7,height=world.atlas.floorHeight(floor);
 const ground=(x,y)=>{
  const point={x,y,z:height,floor},surface=world.land.support(point);
  if(surface?.floor!==floor)return null;
  point.z=surface.z;
  return world.land.clearance(point)&&!world.protected(null,point)?point:null;
 };
 // Choose an open patch of the private mainland near the Rookgaard review street.
 let dummy,spawn;
 for(let radius=0;radius<=18&&!dummy;radius++){
  for(let dx=-radius;dx<=radius&&!dummy;dx++)for(let dy=-radius;dy<=radius&&!dummy;dy++){
   if(Math.max(Math.abs(dx),Math.abs(dy))!==radius)continue;
   const x=215.5+dx,y=369.5+dy,center=ground(x,y);
   if(!center||world.content.npcs.some(n=>Math.hypot(n.point.x-x,n.point.y-y)<4))continue;
   let open=true;
   for(let i=-2;i<=2&&open;i++)for(let j=-2;j<=2&&open;j++){
    const tile=ground(x+i,y+j);open=!!tile&&Math.abs(tile.z-center.z)<.08;
   }
   if(open){dummy=center;spawn=ground(x,y-1);}
  }
 }
 if(!dummy)throw Error('No open practice yard near Rookgaard.');
 const type='training dummy',target={...dummy,type,id:'yard:dummy',respawn:1};
 world.species.set(type,{id:type,name:'Training Dummy',description:'the training dummy',trainingDummy:true,lookItem:store.catalogue.get(5787).art,
  hp:1000,hostile:true,armor:0,defense:0,experience:0,loot:[],attacks:[],defenses:[]});
 world.spawnIndex.clear();
 world.spawnIndex.set([Math.floor(dummy.x/32),Math.floor(dummy.y/32),floor].join(':'),[target]);

 const file=resolve(directory,'yard-login.json');
 let login;
 try{login=JSON.parse(await readFile(file,'utf8'));}catch(error){
  if(error.code!=='ENOENT')throw error;
  login={account:'sparring',password:randomBytes(12).toString('base64url')};
  await writeFile(file,JSON.stringify(login),{mode:0o600,flag:'wx'});
 }
 if(!accounts.db.prepare('SELECT id FROM accounts WHERE name=?').get(login.account))await accounts.create(login);
 const session=await accounts.login(login);
 const owner=accounts.authenticate(session.token).subject;accounts.logout(session.token);
 const name='Yard Captain';
 let character=store.listCharacters(owner).find(c=>c.name===name);
 if(!character)character=store.createCharacter(owner,{name,sex:'male'});
 if(!character.yardEquipped)store.change(owner,character.id,c=>{
  Object.assign(c,{level:80,experience:expForLevel(80),capacity:5000,hp:1000,maxHp:1000,mana:1000,maxMana:1000,position:spawn});
  for(const skill of Object.values(c.skills))skill.level=60;
  const bag=c.items.find(i=>i.slot==='backpack');c.items=c.items.filter(i=>i===bag||i.slot==='armor');
  const [halberd]=store.addItem(c,2381);halberd.slot='right';
  for(const id of weapons)store.addItem(c,id,1,bag.uid);
  for(const [id,count] of [[2389,10],[2544,100],[2543,100]])store.addItem(c,id,count,bag.uid);
  c.yardEquipped=true;
 });
 const address=await app.listen(port,'127.0.0.1');
 console.log(`Weapon yard: http://127.0.0.1:${address.port}/ · ${name} · dummy at ${dummy.x}, ${dummy.y}, floor ${floor}. Login saved in ${file}`);
 for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>void app.close());
}catch(error){await app.close();throw error;}
