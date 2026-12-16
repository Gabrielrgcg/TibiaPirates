export function modelEditorLibraryId(settings,key){
 const match=/^(?:scenery|wall|tile):([1-9][0-9]{0,4})$/.exec(key??'');if(!match||Number(match[1])>65535)throw Error('Select a native world model to open in ModelEditor.');
 const id='world-item-'+match[1],entry=settings?.library?.find(e=>e.id===id),joined=entry?.collection?settings.library.filter(e=>e.collection===entry.collection&&!e.runtime&&e.assemblyMembers?.includes(id)):[];
 if(joined.length>1)throw Error('This piece belongs to multiple joined models. Choose its master in ModelEditor.');
 const target=joined[0]?.id??id;if(!/^[a-zA-Z0-9_-]{1,100}$/.test(target))throw Error('Invalid joined model library ID.');return target;
}

/** Native canvases include overhangs, so adjacent tiles are not adjacent canvases. */
export function drawWellAssemblyLayout(items){
 const members=[{id:1368,x:0,y:0},{id:1369,x:32,y:0}].map(p=>{const source=items.find(i=>i.id===p.id);if(!source||![source.nativeOrigin?.x,source.nativeOrigin?.y,source.image?.width,source.image?.height].every(Number.isInteger))throw Error('Missing native draw well reference '+p.id);return {...p,source};}),left=Math.min(...members.map(m=>m.x+m.source.nativeOrigin.x)),top=Math.min(...members.map(m=>m.y+m.source.nativeOrigin.y));
 return {groups:[{id:'world-well-1368',name:'Draw well · 1368 + 1369',members:members.map(m=>({id:'world-item-'+m.id,x:m.x+m.source.nativeOrigin.x-left,y:m.y+m.source.nativeOrigin.y-top}))}]};
}
