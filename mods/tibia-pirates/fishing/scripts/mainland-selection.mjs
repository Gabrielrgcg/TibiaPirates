import {readFileSync} from 'node:fs';import {resolve,sep} from 'node:path';

export function mainlandDirectory(directory){
 const output=resolve(directory),root=resolve(process.env.TW_PRIVATE_ASSET_ROOT??'assets/map')+sep,key=s=>process.platform==='win32'?s.toLowerCase():s;if(!key(output).startsWith(key(root)))throw Error('Generated mainland assets must stay under ignored assets/map.');return output;
}

/** Build-time coverage only: runtime physics loads sectors, never the source masks. */
export function mainlandSelection(directory){
 directory=mainlandDirectory(directory);
 const inventory=JSON.parse(readFileSync(resolve(directory,'inventory.json'))),surface=readFileSync(resolve(directory,'land.bin'));
 if(inventory.version!==2||inventory.sourceBounds.z2!==15||inventory.floorMask!=='floor-mask.bin')throw Error('Rebuild the Rookgaard/mainland inventory for floors 0–15.');
 const floors=readFileSync(resolve(directory,inventory.floorMask)),b=inventory.sourceBounds,w=inventory.width;
 if(surface.length!==w*inventory.height||floors.length!==surface.length*2)throw Error('Invalid world selection masks.');
 const index=t=>t.x>=b.x1&&t.x<=b.x2&&t.y>=b.y1&&t.y<=b.y2?(t.y-b.y1)*w+t.x-b.x1:-1;
 return {inventory,surface,member(t){const i=index(t);return i>=0&&t.z>=0&&t.z<=15&&Boolean(floors.readUInt16LE(i*2)&(1<<t.z));},onSurface(t){const i=index(t);return i>=0&&Boolean(surface[i]);}};
}

/** Two surface-water cells retain the native bank and its submerged continuation. */
export function mainlandTerrainTiles(tiles,selection,names,reach=2){
 const chosen=new Set(),shore=new Set(),key=t=>t.x+':'+t.y;
 for(const t of tiles)if(selection.member(t)){chosen.add(t);if(t.z===7)for(let x=-Math.ceil(reach);x<=Math.ceil(reach);x++)for(let y=-Math.ceil(reach);y<=Math.ceil(reach);y++)shore.add((t.x+x)+':'+(t.y+y));}
 return tiles.filter(t=>chosen.has(t)||t.z===7&&shore.has(key(t))&&t.items.some(i=>/^(shallow water|water|sea|ocean)$/.test(names.get(i.id)?.name??'')));
}
