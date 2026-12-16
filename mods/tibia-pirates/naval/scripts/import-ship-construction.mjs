/** Import Gabriel's original native Surface Creator kit; never modifies its source library. */
import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {cosmeticCatalog} from '../src/cosmetics.mjs';
import {convexHull} from '../src/convex-geometry.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),source=process.argv[2];
if(!source)throw Error('Usage: node import-ship-construction.mjs <approved native kit directory>');
const pack=resolve(source),out=join(root,'assets/ship-construction'),hash=b=>createHash('sha256').update(b).digest('hex');
const read=async p=>JSON.parse(await readFile(p,'utf8'));
const manifest=await read(join(pack,'manifest.json')),validation=await read(join(pack,'validation.json'));
if(manifest.models.length!==33||validation.frames!==792||validation.minBorder<8)throw Error('The complete validated native kit is required.');
await mkdir(join(out,'sources'),{recursive:true});
for(const name of ['manifest.json','provenance.json','validation.json'])await copyFile(join(pack,name),join(out,'authoring-'+name));
const models={},fractures={},profiles={},provenance={version:1,author:'Gabriel',license:'MIT',sourcePack:'ship-construction-p45-2026-11-10',sourceManifest:hash(await readFile(join(pack,'manifest.json'))),files:{}};
function bounds(parts){
 const min={x:Infinity,y:Infinity,z:Infinity},max={x:-Infinity,y:-Infinity,z:-Infinity};
 for(const p of parts)if(p.operation!=='Subtract'){
  const [a,b,c]=[p.rx,p.ry,p.rz].map(v=>v*Math.PI/180),cx=Math.cos(a),sx=Math.sin(a),cy=Math.cos(b),sy=Math.sin(b),cz=Math.cos(c),sz=Math.sin(c);
  for(const X of [-p.sx/2,p.sx/2])for(const Y of [-p.sy/2,p.sy/2])for(const Z of [-p.sz/2,p.sz/2]){
   const x=X,y=Y*cx-Z*sx,z=Y*sx+Z*cx,xx=x*cy+z*sy,zz=-x*sy+z*cy;
   const q={x:(p.x+xx*cz-y*sz)/32,y:(p.y+xx*sz+y*cz)/32,z:(p.z+zz)/32};
   for(const k of ['x','y','z']){min[k]=Math.min(min[k],q[k]);max[k]=Math.max(max[k],q[k]);}
  }
 }
 return {box:{left:min.x,right:max.x,bottom:min.y,top:max.y},minZ:min.z,maxZ:max.z};
}
for(const item of manifest.models){
 const bytes=await readFile(join(pack,item.recipe)),definition=JSON.parse(bytes),id='construction-'+item.id;
 if(item.id.startsWith('hull-')){
  const points=[];
  for(const p of definition.scene.parts)if(p.operation!=='Subtract'&&!['shutter','hinges','seams'].includes(p.group)){
   const [a,b,c]=[p.rx,p.ry,p.rz].map(v=>v*Math.PI/180);
   for(const X of [-p.sx/2,p.sx/2])for(const Y of [-p.sy/2,p.sy/2])for(const Z of [-p.sz/2,p.sz/2]){
    const y=Y*Math.cos(a)-Z*Math.sin(a),z=Y*Math.sin(a)+Z*Math.cos(a),x=X*Math.cos(b)+z*Math.sin(b);
    points.push({x:(p.x+x*Math.cos(c)-y*Math.sin(c))/32,y:(p.y+x*Math.sin(c)+y*Math.cos(c))/32});
   }
  }profiles[id]=convexHull(points);
 }
 const model={width:item.width,height:item.height,scene:definition.scene,options:definition.options};models[id]=model;
 for(const [from,to]of [[item.recipe,`sources/${item.id}.json`],[item.model,`sources/${item.id}.aseprite`],[`sprites/${item.id}.png`,`${item.id}.png`]]){
  await copyFile(join(pack,from),join(out,to));provenance.files[to]=hash(await readFile(join(out,to)));
 }
 const damaged=structuredClone(model),roles=new Map(),sail=/^(lateen|square)-/.test(item.id);
 damaged.scene.parts.forEach((p,index)=>{
  const role=sail?(['cloth','ties'].includes(p.group)?'sail':p.group==='rigging'?'rigging':'mast'):item.id.startsWith('rudder')?'rudder':'hull';
  p.group=role;if(!roles.has(role))roles.set(role,[]);roles.get(role).push(index);
 });
 damaged.scene.groups=[...roles.keys()].map(id=>({id,name:id,pivot:{x:0,y:0,z:0}}));
 const regions=[],fragments=[];
 for(const [role,indices]of roles){
  const solids=indices.filter(i=>damaged.scene.parts[i].operation!=='Subtract').map(i=>bounds([damaged.scene.parts[i]]));
  regions.push({role,parent:sail&&role!=='mast'?'mast':null,maxHp:role==='hull'||role==='mast'?270:role==='rudder'?180:90,parts:indices,...bounds(indices.map(i=>damaged.scene.parts[i])),solids});
  for(let i=0;i<indices.length;i+=Math.max(1,Math.ceil(indices.length/4))){
   const parts=indices.slice(i,i+Math.max(1,Math.ceil(indices.length/4))),b=bounds(parts.map(i=>damaged.scene.parts[i]));
   fragments.push({id:`${role}-${i}`,role,parts,pivot:{x:(b.box.left+b.box.right)*16,y:(b.box.bottom+b.box.top)*16,z:(b.minZ+b.maxZ)*16},material:role==='sail'?'cloth':role==='rigging'?'fiber':role==='rudder'?'metal':'wood'});
  }
 }
 fractures[id]={sourceSha256:hash(bytes),model:damaged,regions,fragments};
}
await writeFile(join(out,'models.json'),JSON.stringify(models));await writeFile(join(out,'fractures.json'),JSON.stringify(fractures));
await writeFile(join(out,'hull-profiles.json'),JSON.stringify(profiles));
await copyFile(join(pack,'LICENSE'),join(out,'LICENSE'));
await writeFile(join(out,'provenance.json'),JSON.stringify(provenance,null,2)+'\n');
const catalogFile=join(root,'assets/catalog.json'),catalog=await read(catalogFile),added=[];
for(const item of manifest.models){
 const id='construction-'+item.id;
 if(!/^(lateen|square)-(caravel|large)-open$/.test(item.id)&&item.id!=='rudder-large')continue;
 const rig=item.id!=='rudder-large',factor=item.sizeFactor??1;
 added.push({id,name:item.name,category:rig?'Sails':'Anchors & Rudder',model:id,preview:`ship-construction/${item.id}.png`,kind:rig?'rigging':'rudder',mount:rig?'mast':'stern',footprint:rig?[.16*Math.sqrt(factor),.16*Math.sqrt(factor)]:[.28,.28],limit:rig?2:1,price:rig?2500:0,included:!rig,
  ...(rig?{foldedModel:id.replace(/-open$/,'-folded'),sailArea:4*factor**2,tier:factor}:{})});
}
catalog.items=catalog.items.filter(i=>!added.some(n=>n.id===i.id));catalog.items.push(...added);
for(const height of ['short','tall']){const item=catalog.items.find(i=>i.id==='lateen-'+height);item.foldedModel=`construction-lateen-${height}-folded`;}
await writeFile(catalogFile,JSON.stringify(catalog,null,2)+'\n');
await writeFile(join(root,'../../../server/data-overlay/pirates/cosmetics.json'),JSON.stringify(cosmeticCatalog(catalog),null,2)+'\n');
console.log(`Imported ${Object.keys(models).length} original models with native sources, bounded damage regions and matching folded sails.`);
