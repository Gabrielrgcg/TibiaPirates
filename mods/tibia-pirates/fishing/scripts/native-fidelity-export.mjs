import {validateFidelityExtras} from '../src/native-fidelity-extra.mjs';
import {readFileSync as read,writeFileSync as write,existsSync,mkdirSync,renameSync,statfsSync,unlinkSync} from 'node:fs';
import {resolve} from 'node:path';import {createHash} from 'node:crypto';
import {encodePng} from '../../../../tools/otbm-slice/src/png.ts';
import {packNativeSprites} from '../src/native-atlas.mjs';
import {validateStreamManifest} from '../src/native-stream.mjs';
import {validateFidelityRows} from '../src/native-fidelity.mjs';

/** Add native phases/capped visual offsets while proving existing command identities and art unchanged. */
export async function publishNativeFidelity(output,manifest,packed,spr,waterCommands=[]){
 for(const name of ['chunks','sectors'])if(JSON.stringify(manifest[name])!==JSON.stringify(packed[name]))throw Error('Installed native '+name+' changed; fidelity upgrade refused.');
 for(const [name,parts]of [['sectors.bin',packed.parts],['floors.bin',packed.floorParts],['door-sectors.bin',packed.doorParts]])if(!read(resolve(output,name)).equals(Buffer.concat(parts)))throw Error('Installed '+name+' changed; fidelity upgrade refused.');
 const original=read(resolve(output,'manifest.json'));if(JSON.stringify(JSON.parse(original))!==JSON.stringify(manifest))throw Error('Manifest changed during native fidelity compilation.');
 const ids=new Set([...packed.fidelityParts.flatMap(rows=>rows.flatMap(r=>r[2])),...(packed.emptyCommands??[]).flatMap(c=>c.animation??[]),...waterCommands.flatMap(c=>c.animation??[c.sprite])]);await spr.load([...ids]);const sprites=new Map([...ids].map(id=>[id,spr.get(id)??new Uint8ClampedArray(4096)]));while(sprites.size<32)sprites.set(-sprites.size-1,new Uint8ClampedArray(4096));const atlas=packNativeSprites(sprites,4096);
 const refs=new Map(),chunks=new Map(manifest.chunks.map(r=>[r[0]+':'+r[1],r])),sectorAt=new Map(),virtual=new Map(),extras=manifest.sectors.map(()=>[]);
 for(const [x,y,sector,start,count]of manifest.chunks){sectorAt.set(Math.floor(x/1024)+':'+Math.floor(y/1024),sector);const group=packed.groups?.get(x/256+':'+y/256);for(let n=0;n<(group?.commands.length??0);n++){const c=group.commands[n],o=c.drawOrder;if(o)refs.set([c.floor,o.x,o.y,o.stack].join(':'),[sector,start+n]);}}
 for(const c of packed.emptyCommands??[])for(let x=Math.floor(c.x/256);x<=Math.floor((c.x+31)/256);x++)for(let y=Math.floor(c.y/256);y<=Math.floor((c.y+31)/256);y++){
  const cx=x*256,cy=y*256,key=cx+':'+cy,o=c.drawOrder,sector=chunks.get(key)?.[2]??sectorAt.get(Math.floor(cx/1024)+':'+Math.floor(cy/1024))??0;
  if(!chunks.has(key)){if(!virtual.has(key))virtual.set(key,[cx,cy,sector,[]]);const floors=virtual.get(key)[3];if(!floors.includes(c.floor))floors.push(c.floor);}
  extras[sector].push({chunk:[cx,cy],point:[Math.trunc(c.x-cx),Math.trunc(c.y-cy)],floor:c.floor,order:[o.x,o.y,o.rank,o.stack,c.fidelityPiece],shift:c.elevationShift??0,frames:c.animation.map(id=>atlas.indices.get(id)),...(c.redraw?{redraw:c.redraw}:{}),...(refs.has([c.floor,o.x,o.y,o.stack].join(':'))?{mask:refs.get([c.floor,o.x,o.y,o.stack].join(':'))}:{})});
 }
 for(const rows of extras)validateFidelityExtras(rows,{...manifest,fidelity:{sprites:sprites.size}});
 const parts=packed.fidelityParts.map((rows,i)=>Buffer.from(JSON.stringify({rows:validateFidelityRows(rows.map(([index,shift,frames,redraw,piece])=>[index,shift,frames.map(id=>atlas.indices.get(id)),redraw??null,piece??0]),manifest.sectors[i][1]/6,sprites.size),extras:extras[i]})));
 const water={width:manifest.water.width,height:manifest.water.height,frames:Array.from({length:Math.max(1,...waterCommands.map(c=>c.animation?.length??1))},(_,phase)=>waterCommands.map(c=>[c.x,c.y,atlas.indices.get(c.animation?.[phase%c.animation.length]??c.sprite)]))};
 const binary=Buffer.concat(parts),png=encodePng(atlas.width,atlas.height,atlas.pixels,{alpha:true,adaptive:true}),revision=createHash('sha256').update(binary).update(png).update(JSON.stringify(water)).digest('hex');let at=0;
 const fidelity={codec:2,virtualChunks:[...virtual.values()],filename:'fidelity.bin',atlas:'fidelity-atlas.png',revision,bytes:binary.length,width:atlas.width,height:atlas.height,sprites:sprites.size,water,sectors:parts.map(p=>{const row=[at,p.length];at+=p.length;return row;})};
 const next={...manifest,nativeFloorScale:manifest.nativeFloorScale??.875,nativeSourceElevationCap:manifest.nativeSourceElevationCap??null,nativeElevationCap:24,fidelity};validateStreamManifest(next);
 if(manifest.atlas.width*manifest.atlas.height*4+atlas.pixels.length>64*1048576)throw Error('Combined native atlases exceed their budget.');
 if(JSON.stringify(manifest)===JSON.stringify(next)){return {unchanged:true,fidelity};}
 if(statfsSync(output).bavail*statfsSync(output).bsize-binary.length-png.length<3*1024**3)throw Error('Native fidelity requires the 3 GiB disk reserve.');
 if(!read(resolve(output,'manifest.json')).equals(original))throw Error('Manifest changed before native fidelity publication.');
 const backup=resolve(output,'backups','p45-fidelity-'+Date.now());mkdirSync(backup,{recursive:true});write(resolve(backup,'manifest.json'),original);
 const files=[['fidelity.bin',binary],['fidelity-atlas.png',png],['manifest.json',Buffer.from(JSON.stringify(next))]];
 const previous=new Map(files.map(([name])=>[name,existsSync(resolve(output,name))?read(resolve(output,name)):null]));for(const [name,bytes]of previous)if(bytes&&name!=='manifest.json')write(resolve(backup,name),bytes);
 try{for(const [name,bytes]of files){write(resolve(output,name+'.tmp'),bytes);renameSync(resolve(output,name+'.tmp'),resolve(output,name));}}
 catch(error){for(const [name,bytes]of previous)if(bytes)write(resolve(output,name),bytes);else if(existsSync(resolve(output,name)))unlinkSync(resolve(output,name));throw error;}
 const result={fidelityOnly:true,backup,fidelity,nativeFloorScale:next.nativeFloorScale,additionalPieces:extras.reduce((n,r)=>n+r.length,0),virtualChunks:virtual.size,legacyStackCorrections:packed.fidelityParts.reduce((n,rows)=>n+rows.filter(r=>r[1]>0).length,0),nativeAtlasRevision:manifest.atlas.revision,preserved:['atlas.png','sectors.bin','floors.bin','door-sectors.bin','profile.json','world-catalogue.json']};write(resolve(backup,'report.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({...result,fidelity:{...fidelity,sectors:fidelity.sectors.length}}));return result;
}
