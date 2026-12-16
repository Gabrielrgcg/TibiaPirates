import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {PROJECTS,ACTIVITIES,CONTRACTS,WORLD_EVENTS,MATERIAL_NAMES,simpleBoat,objectiveById} from './catalog.mjs';
import {starterBoat,editBoat,checkBoat,MAX_SHIPYARD_EDITS,SHIPYARD_COMMAND_FIELDS} from '../campaign-shipyard.mjs';
import {translatePosition,LEGACY_LANTERN_FRAME} from './coordinates.mjs';

const emptyMaterials=()=>Object.fromEntries(Object.keys(MATERIAL_NAMES).map(k=>[k,0]));
const fresh=()=>({version:2,revision:0,boatRevision:0,materials:emptyMaterials(),completed:[],projects:[],reputation:0,salvage:0,cargo:0,collections:[],recruits:[],ports:['rookgaard'],home:'rookgaard',location:'rookgaard',heroId:'adventurer',boat:null,activity:null,position:null,contracts:{},contract:null});
/** The world has its own database. No adapter can debit a website, Arcade or Fishing wallet. */
export class LanternStore{
 constructor(path=':memory:'){
  this.db=new DatabaseSync(path);this.db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS lantern_captains(identity TEXT PRIMARY KEY,data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS lantern_receipts(identity TEXT NOT NULL,receipt TEXT NOT NULL,result TEXT NOT NULL,PRIMARY KEY(identity,receipt));');
 }
 load(identity){
  if(typeof identity!=='string'||!identity||identity.length>160)throw Error('A verified captain identity is required.');
  const row=this.db.prepare('SELECT data FROM lantern_captains WHERE identity=?').get(identity);
  return row?{materials:emptyMaterials(),...JSON.parse(row.data)}:fresh();
 }
 mutate(identity,change){
  this.db.exec('BEGIN IMMEDIATE');
  try{const state=this.load(identity);change(state);state.revision++;
   this.db.prepare('INSERT INTO lantern_captains(identity,data) VALUES(?,?) ON CONFLICT(identity) DO UPDATE SET data=excluded.data').run(identity,JSON.stringify(state));
   this.db.exec('COMMIT');return state;
  }catch(error){this.db.exec('ROLLBACK');throw error;}
 }
 reframePosition(identity,frame){
  const state=this.load(identity);if(!state.position)return state;
  translatePosition(state.position,state.positionFrame??LEGACY_LANTERN_FRAME,frame);
  if(state.positionFrame&&['sourceX','sourceY','originX','originY'].every(k=>state.positionFrame[k]===frame[k]))return state;
  return this.mutate(identity,p=>{if(p.position)p.position=translatePosition(p.position,p.positionFrame??LEGACY_LANTERN_FRAME,frame);p.positionFrame={...frame};});
 }
 complete(identity,id){
  const o=objectiveById(id);if(!o)throw Error('Unknown objective.');
  if(this.load(identity).completed.includes(id))return this.load(identity);
  return this.mutate(identity,p=>{
   if(p.completed.includes(id))return;
   if(!o.needs.every(need=>p.completed.includes(need)))throw Error('Complete the prerequisite adventures first.');
   for(const [material,count]of Object.entries(o.cost??{})){if(p.materials[material]<count)throw Error('Gather enough '+material+' before building this project.');p.materials[material]-=count;}
   for(const [material,count]of Object.entries(o.materials??{}))p.materials[material]+=count;
   p.completed.push(id);p.reputation+=o.reputation;p.salvage+=2;
   this.db.prepare('INSERT OR IGNORE INTO lantern_receipts(identity,receipt,result) VALUES(?,?,?)').run(identity,'quest:'+id,JSON.stringify({reputation:o.reputation,salvage:2}));
   if(o.collection&&!p.collections.includes(o.collection))p.collections.push(o.collection);
   if(o.recruit)p.recruits.push({id:'ivo',heroId:'quartermaster',job:'sails'});
   p.projects=PROJECTS.filter(project=>p.completed.includes(project.end)).map(project=>project.id);
   if(id==='fit-harpoon'){
    p.boat??=simpleBoat(starterBoat(3));
   }
   if(id==='launch-trial')p.boat??=simpleBoat(starterBoat(3));
   if(id==='thais-arrival'){p.location=p.home='thais';if(!p.ports.includes('thais'))p.ports.push('thais');}
  });
 }
 discover(identity,city){return this.mutate(identity,p=>{if(!p.ports.includes(city))p.ports.push(city);p.location=p.home=city;});}
 recover(identity){return this.mutate(identity,p=>{p.cargo=0;p.contract=null;p.position=null;p.location=p.home;p.activity=null;});}
 reserve(identity,activity){
  if(!ACTIVITIES[activity])throw Error('Unknown activity.');
  const state=this.mutate(identity,p=>{
   if(p.activity)throw Error('An activity is already active; return to your harbor first.');
   const a=ACTIVITIES[activity];if(!p.ports.includes(a.city)||p.location!==a.city)throw Error('Discover and reach this activity’s harbor first.');
   p.activity={id:randomUUID(),activity,returnCity:a.city,startedAt:Date.now()};p.position=null;
  });return state.activity;
 }
 returnFromActivity(identity){return this.mutate(identity,p=>{if(p.activity){p.location=p.home=p.activity.returnCity;p.activity=null;p.position=null;}});}
 refit(identity,revision,operations){
  return this.mutate(identity,p=>{
   if((p.boatRevision??0)!==revision)throw Error('Your ship changed. Reopen the shipyard.');
   if(!p.boat||!Array.isArray(operations)||!operations.length||operations.length>MAX_SHIPYARD_EDITS)throw Error('Choose a bounded set of ship projects.');
   let boat=p.boat,cost=0;const ids=new Map();
   for(const op of operations){
    if(!op||typeof op!=='object'||op.action==='convert'||!Object.hasOwn(SHIPYARD_COMMAND_FIELDS,op.action)||Object.keys(op).some(key=>!['action',...SHIPYARD_COMMAND_FIELDS[op.action],...(op.action==='buy'?['draftId']:[])].includes(key)))throw Error('Unknown ship project.');
    const id='eq-'+randomUUID();if(op.draftId){if(op.action!=='buy'||!/^draft-[1-9]\d{0,3}$/.test(op.draftId)||ids.has(op.draftId))throw Error('Invalid equipment draft.');ids.set(op.draftId,id);}
    const result=editBoat(boat,{...op,itemId:ids.get(op.itemId)??op.itemId},id);boat=result.boat;cost+=result.cost;
   }
   const checked=checkBoat(boat,{unarmed:true});if(!checked.ready)throw Error(checked.reason??checked.error??'Keep the vessel seaworthy.');
   if(p.salvage<cost)throw Error('Not enough salvage.');p.boat=boat;p.salvage-=cost;p.boatRevision=(p.boatRevision??0)+1;
  });
 }
 acceptContract(identity,id,now=Date.now()){
  const contract=CONTRACTS.find(c=>c.id===id);if(!contract)throw Error('Unknown harbor contract.');
  return this.mutate(identity,p=>{
   if(p.contract)throw Error('Finish or abandon your current contract first.');
   if(p.location!==contract.city||!p.completed.includes('thais-arrival')||contract.requiresPort&&!p.ports.includes(contract.requiresPort))throw Error('Discover the required harbors before accepting this contract.');
   if(now-(p.contracts[id]??-Infinity)<300000)throw Error('This contract is resting. Try another expedition.');
   p.contract={id,receipt:randomUUID(),collected:false};
  });
 }
 contractVisit(identity,site,now=Date.now()){
  return this.mutate(identity,p=>{
   const active=p.contract,c=CONTRACTS.find(c=>c.id===active?.id);if(!active||!c)throw Error('No active contract.');
   if(!active.collected){if(site!==c.source)throw Error('Find the contract’s cargo first.');active.collected=true;p.cargo=1;return;}
   if(site!==c.destination)throw Error('Deliver the cargo to the named contact.');
   this.db.prepare('INSERT INTO lantern_receipts(identity,receipt,result) VALUES(?,?,?)').run(identity,'contract:'+active.receipt,JSON.stringify({salvage:c.reward,reputation:5}));
   p.salvage+=c.reward;p.reputation+=5;p.cargo=0;p.contracts[c.id]=now;p.contract=null;
  });
 }
 eventClaimed(identity,event,cycle){return Boolean(this.db.prepare('SELECT 1 FROM lantern_receipts WHERE identity=? AND receipt=?').get(identity,'event:'+event+':'+cycle));}
 claimEvent(identity,id,cycle){
  const event=WORLD_EVENTS.find(e=>e.id===id);if(!event||!Number.isSafeInteger(cycle)||cycle<0)throw Error('Unknown public event.');
  return this.mutate(identity,p=>{
   if(!p.completed.includes('thais-arrival'))throw Error('Finish your first mainland crossing before taking salvage contracts.');
   if(this.eventClaimed(identity,id,cycle))throw Error('You already recovered your share.');
   this.db.prepare('INSERT INTO lantern_receipts(identity,receipt,result) VALUES(?,?,?)').run(identity,'event:'+id+':'+cycle,JSON.stringify({salvage:event.reward}));p.salvage+=event.reward;p.reputation+=3;
  });
 }
 close(){this.db.close();}
}
