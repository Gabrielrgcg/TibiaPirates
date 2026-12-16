import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {modelEditorLibraryId} from '../../local/model-editor-assemblies.mjs';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

function assemblyPieces(model){
 const assembly=model.spriteAssembly;
 return [...(assembly?.members??[]),...(assembly?.equivalentLayouts??[]).flat()];
}

/** Partition the current whole-object geometry at its original sprite-piece boundaries. */
export function assemblyScenerySource(master,item,selected){
 const matches=(selected?[selected]:assemblyPieces(master)).filter(m=>m.itemId===item.id),member=matches[0],image=master.originalSprite?.image,anchor=master.spriteModel?.anchor;
 if(matches.some(m=>['x','y','width','height'].some(key=>m[key]!==member[key])))throw Error('Ambiguous clipping bounds for native piece '+item.id);
 if(master.spriteAssembly?.version!==1||!member||!image||!anchor||member.width!==item.image?.width||member.height!==item.image?.height||![member.x,member.y,member.width,member.height].every(Number.isInteger)||member.x<0||member.y<0||member.x+member.width>image.width||member.y+member.height>image.height)throw Error('Joined model has incompatible native piece '+item.id);
 const clip={anchor:structuredClone(anchor)};if(member.x)clip.uMin=member.x;if(member.y)clip.vMin=member.y;if(member.x+member.width<image.width)clip.uMax=member.x+member.width;if(member.y+member.height<image.height)clip.vMax=member.y+member.height;
 return {model:structuredClone(master),source:{...structuredClone(item),nativeOrigin:{x:(item.nativeOrigin?.x??0)-member.x,y:(item.nativeOrigin?.y??0)-member.y},sharedClip:clip}};
}

/** A repeated tile selects an authored clip only inside a complete native layout. */
export function matchAssemblyPlacements(masters,items,placements){
 const sources=new Map(items.map(item=>[item.id,item])),selected=new Map();
 const relevant=new Set(masters.flatMap(master=>master.layouts.flat().map(member=>member.itemId)));
 const cells=new Map(),byId=new Map(),cell=(id,x,y,z,elevation)=>[id,x,y,z,elevation].join(':');
 for(const p of placements){
  if(!relevant.has(p.id))continue;
  const key=cell(p.id,p.x,p.y,p.z,p.elevation);
  if(!cells.has(key))cells.set(key,[]);
  cells.get(key).push(p);
  if(!byId.has(p.id))byId.set(p.id,[]);
  byId.get(p.id).push(p);
 }
 for(const master of masters)for(const layout of master.layouts){
  if(!layout.length||layout.some(m=>!sources.has(m.itemId)))continue;
  const offsets=layout.map(m=>{
   const origin=sources.get(m.itemId).nativeOrigin;
   return [(m.x-(origin?.x??0))/32,(m.y-(origin?.y??0))/32];
  });
  for(const anchor of byId.get(layout[0].itemId)??[]){
   const matches=layout.map((m,i)=>cells.get(cell(m.itemId,anchor.x+offsets[i][0]-offsets[0][0],anchor.y+offsets[i][1]-offsets[0][1],anchor.z,anchor.elevation)));
   if(matches.some(rows=>!rows))continue;
   for(const [i,rows] of matches.entries()){
    const member=layout[i],key=[master.id,member.x,member.y].join(':');
    if(rows.length!==1||(selected.has(rows[0])&&selected.get(rows[0]).key!==key))throw Error('Overlapping saved assembly layouts at '+[anchor.x,anchor.y,anchor.z].join(','));
    selected.set(rows[0],{key,master:master.id,member});
   }
  }
 }
 return selected;
}

export async function sceneryLibraryReader({config,reader,items=[],placements=[]}){
 const before=config?await readFile(config):null,settings=before?JSON.parse(before):{library:[]},entries=new Map(settings.library.map(e=>[e.id,e])),files=new Map();
 async function load(entry){
  if(files.has(entry.model))return files.get(entry.model);
  const bytes=await readFile(entry.model),model=JSON.parse(bytes);
  if(entry.assemblyMembers){
   const ids=[...new Set(assemblyPieces(model).map(m=>m.id))].sort();
   if(JSON.stringify(ids)!==JSON.stringify([...entry.assemblyMembers].sort()))throw Error('Joined model members differ from its registered native pieces: '+entry.id);
  }
  const data={model,sha256:hash(bytes)};files.set(entry.model,data);return data;
 }
 const owners=new Map(),contextual=new Set(),masters=[];
 for(const entry of settings.library.filter(e=>e.assemblyMembers&&e.model&&!e.runtime))for(const name of entry.assemblyMembers){
  if(!entry.collection||entries.get(name)?.collection!==entry.collection)continue;
  if(!owners.has(name))owners.set(name,[]);
  owners.get(name).push(entry);
 }
 for(const group of owners.values())if(group.length>1)for(const entry of group)contextual.add(entry);
 const native=new Set();
 for(const entry of contextual){
  const {model}=await load(entry),assembly=model.spriteAssembly;
  masters.push({id:entry.id,layouts:[assembly.members,...assembly.equivalentLayouts??[]]});
  for(const name of entry.assemblyMembers)native.add(name);
 }
 const selected=matchAssemblyPlacements(masters,items,placements);
 return {selected,async read(item,variant){
  const name='world-item-'+item.id,id=variant?.master??(native.has(name)?name:modelEditorLibraryId(settings,'scenery:'+item.id));
  const entry=entries.get(id);if(!entry?.model||(!entry.assemblyMembers&&(entry.sharedOriginal||entry.sharedMaster)))return reader.read(item);
  const data=await load(entry);
  if(!entry.assemblyMembers&&data.model.spriteModel?.itemId!==undefined&&data.model.spriteModel.itemId!==item.id)throw Error('Connected model identity differs from its native item: '+id);
  return {...(entry.assemblyMembers?assemblyScenerySource(data.model,item,variant?.member):{model:structuredClone(data.model),source:item}),sha256:data.sha256,master:id};
 },async verify(){await reader.verify();if(config&&!(await readFile(config)).equals(before))throw Error('ModelEditor settings changed during export.');for(const [file,data]of files)if(hash(await readFile(file))!==data.sha256)throw Error('Saved model changed during export: '+file);}};
}
