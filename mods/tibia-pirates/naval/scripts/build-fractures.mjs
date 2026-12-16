import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { piercingCannonModel, repairChestModel } from '../src/authored-models.mjs';
import { rotateWreckPoint } from '../src/sinking.mjs';

export const materialOf = p => /cloth|sail panel|sail hem|canvas|flag cloth/i.test(p.name) ? 'cloth' : /rope|lashing|rigging|brace|rode/i.test(p.name) ? 'fiber'
  : /oak|wood|ash|plank|strake|timber|carriage cheek|carriage bed/i.test(p.name) ? 'wood'
  : /iron|brass|steel|barrel|muzzle|breech|cannon|chain|rivet|bolt|band|bell|anchor|fluke|stock|pin|axle|wheel|lantern|cage|forged|shank/i.test(p.name) ? 'metal' : 'wood';
const hull = key => /^(boat|caravel)-(side|corner|diagonal|bow|stern|slope|shoulder)/.test(key);
const sail = key => /^(mast-|lateen-|sail-)/.test(key);
function roleOf(key, p) {
  const name = p.name.toLowerCase();
  if (hull(key)) return 'hull';
  if (key === 'lookout-mast') return /ladder/.test(name) ? 'ladder' : /nest|balustrade|lantern|cage|candle|roof/.test(name) ? 'platform' : 'support';
  if (sail(key)) return /sail|cloth|hem|clew/.test(name) ? 'sail' : /rope|lashing|rigging|brace/.test(name) ? 'rigging' : 'mast';
  if (key.startsWith('oar-')) return /rowlock/.test(name) ? 'rowlock' : 'oar';
  if (key.startsWith('anchor-')) return /mount|bed|cheek/.test(name) ? 'mount' : /rode to/.test(name) ? 'anchor-cable' : /windlass|drum|crank/.test(name) ? 'windlass' : 'anchor-body';
  if (key.startsWith('cannon-')) return 'cannon';
  if (key.startsWith('harpoon-')) return 'harpoon';
  return ({ rudder: 'rudder', 'boat-steering-wheel': 'helm', 'repair-chest': 'repair' })[key] ?? 'decoration';
}
const health = role => ['mast','support','hull'].includes(role) ? 270 : ['sail','rigging','ladder','oar','anchor-cable','decoration'].includes(role) ? 90 : 180;
const radians = Math.PI / 180;
const turn = (p, o) => rotateWreckPoint(p, { roll: (o.rx??0)*radians, pitch: (o.ry??0)*radians, yaw: (o.rz??0)*radians });
function split(p, axis, fraction, suffix) {
  const dim = 's'+axis, length = p[dim], offset = (fraction - 1) * length / 2;
  const delta = turn({ x: axis==='x'?offset:0, y: axis==='y'?offset:0, z: axis==='z'?offset:0 }, p);
  return { ...p, name: p.name + suffix, [dim]: length*fraction, x:p.x+delta.x, y:p.y+delta.y, z:p.z+delta.z };
}
export function fractureModel(key, source) {
  const parts = [], roles = new Map();
  for (const original of source.scene.parts) {
    const role = roleOf(key, original), material = materialOf(original);
    let pieces = [original];
    const shaft = ['mast','support'].includes(role) && /^(oak )?mast$|^mast$|shaft/i.test(original.name);
    const oarShaft = role==='oar' && /shaft/i.test(original.name) && original.kind==='Cylinder';
    if (oarShaft) {
      const cut=Math.max(.1,Math.min(.9,(6-original.x+original.sz/2)/original.sz));
      pieces=[split(original,'z',cut,' inboard remnant'),split(original,'z',1-cut,' outboard break')];
      const delta=turn({x:0,y:0,z:original.sz*cut},original);pieces[1].x+=delta.x;pieces[1].y+=delta.y;pieces[1].z+=delta.z;
    } else if (shaft && original.kind === 'Cube' && original.sz > 12) {
      pieces = [split(original,'z',.45,' stump'), split({...original,rz:original.rz??0,rx:original.rx??0,ry:original.ry??0},'z',.55,' upper')];
      // The upper half is measured from the opposite end of the same primitive.
      const delta = turn({x:0,y:0,z:original.sz*.45}, original);
      pieces[1].x += delta.x; pieces[1].y += delta.y; pieces[1].z += delta.z;
    } else if (original.kind === 'Cube' && material === 'wood' && Math.max(original.sx, original.sy) > 12) {
      const axis = original.sx >= original.sy ? 'x' : 'y', dim='s'+axis;
      const stagger=Math.abs(Math.round(original.z+original.y))%3,first=.28+stagger*.04,second=.64+stagger*.04;
      pieces=[];let previous=0;
      for(const [n,end]of [first,second,1].entries()){
        const p=split(original,axis,end-previous,` staggered cut ${n+1}`);
        const delta=turn({x:axis==='x'?original[dim]*previous:0,y:axis==='y'?original[dim]*previous:0,z:0},original);
        p.x+=delta.x;p.y+=delta.y;p.z+=delta.z;pieces.push(p);previous=end;
      }
    }
    for (const [n,p] of pieces.entries()) {
      const remnant = (shaft||oarShaft) && n===0 || /mounting foot|deck mounting bed|inboard deck lip|windlass oak bed|rowlock foot|pedestal|carriage bed|carriage base|inboard remnant|hand grip|grip cap/i.test(p.name);
      const index=parts.length; parts.push({...p,id:`cut-${index}`,group:role,material,remnant});
      if(!roles.has(role))roles.set(role,[]);roles.get(role).push(index);
    }
  }
  const regions = [], fragments=[];
  for(const [role,indices] of roles){
    const points=[];let minZ=Infinity,maxZ=-Infinity;
    for(const i of indices){const p=parts[i];for(const x of [-1,1])for(const y of [-1,1])for(const z of [-1,1]){
      let q=turn({x:x*p.sx/2,y:y*p.sy/2,z:z*p.sz/2},p);q=turn({x:q.x+p.x,y:q.y+p.y,z:q.z+p.z},source.options);
      const scale=source.options.scale/32;points.push({x:q.x*scale,y:q.y*scale});minZ=Math.min(minZ,q.z*scale);maxZ=Math.max(maxZ,q.z*scale);
    }}
    const box={left:Math.min(...points.map(p=>p.x)),right:Math.max(...points.map(p=>p.x)),bottom:Math.min(...points.map(p=>p.y)),top:Math.max(...points.map(p=>p.y))};
    const parent=role==='sail'||role==='rigging'?'mast':role==='platform'||role==='ladder'?'support':role==='oar'?'rowlock':['anchor-body','anchor-cable','windlass'].includes(role)?'mount':null;
    regions.push({role,maxHp:health(role),parent,box,minZ,maxZ,parts:indices});
    const detachable=indices.filter(i=>!parts[i].remnant), buckets=new Map();
    for(const i of detachable){const p=parts[i], bucket=role==='support'||role==='mast'?0:Math.min(3,Math.max(0,Math.floor((p.x-(box.left*32/source.options.scale))/(Math.max(1,(box.right-box.left)*32/source.options.scale))*3)));
      const tag=p.group==='cannon'?(/barrel|breech|muzzle|sight|trunnion/i.test(p.name)?'barrel':/wheel|axle/i.test(p.name)?'wheels':p.y<0?'port-cheek':'starboard-cheek'):String(bucket);
      if(!buckets.has(tag))buckets.set(tag,[]);buckets.get(tag).push(i);
    }
    for(const [tag,chunk]of buckets){const pivot={x:0,y:0,z:0};for(const i of chunk)for(const axis of ['x','y','z'])pivot[axis]+=parts[i][axis]/chunk.length;
      fragments.push({id:`${role}-${tag}`,role,parts:chunk,pivot,material:parts[chunk[0]].material});}
  }
  return {sourceSha256:createHash('sha256').update(JSON.stringify(source)).digest('hex'),model:{...source,scene:{version:2,parts,mirrors:[],groups:[...roles.keys()].map(id=>({id,name:id,pivot:{x:0,y:0,z:0}}))}},regions,fragments};
}
export async function buildFractures(check=false){
  const base=JSON.parse(await readFile(new URL('../assets/models.json',import.meta.url),'utf8'));
  const oars=JSON.parse(await readFile(new URL('../assets/oars/models.json',import.meta.url),'utf8'));
  const extra={'cannon-piercing':piercingCannonModel(),'repair-chest':repairChestModel()};
  const recipes={...base,...oars,...extra};
  for(const [key,m]of Object.entries(oars))recipes[key+'-lock']={...m,scene:{...m.scene,parts:m.scene.parts.filter(p=>p.group==='rowlock')}};
  for(const material of ['rope','chain']){const m=base['anchor-'+material];recipes['anchor-'+material+'-windlass']={...m,scene:{...m.scene,parts:m.scene.parts.filter(p=>/^(Windlass|Rode drum|Hand crank|Crank grip)/.test(p.name))}};}
  const entries=Object.fromEntries(Object.entries(recipes).map(([key,model])=>[key,fractureModel(key,model)]));
  const root=new URL('../assets/damage/',import.meta.url);if(!check)await mkdir(root,{recursive:true});
  for(const [name,value]of Object.entries({'models.json':extra,'fractures.json':{version:1,deckDestructible:false,models:entries}})){
    const data=JSON.stringify(value)+'\n',path=new URL(name,root);
    if(check){if(await readFile(path,'utf8')!==data)throw Error(`${name} is stale`);}else await writeFile(path,data);
  }
  console.log(`${Object.keys(entries).length} prepared fracture recipes; decks excluded.`);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await buildFractures(process.argv.includes('--check'));
