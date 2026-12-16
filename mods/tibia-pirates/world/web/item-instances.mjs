const native=item=>item.id?.startsWith('map:');
const samePoint=(a,b)=>a&&b&&a.x===b.x&&a.y===b.y&&a.z===b.z;
/** Transport defaults preserve the rich interaction DTO without repeating stable identities. */
export function compactWorldItems(items){return items.map(item=>{const out={...item};if(native(item)){if(item.uid===item.id+'/item')delete out.uid;if(item.nativeSource===item.id)delete out.nativeSource;if(samePoint(item.sourcePoint,item.position))delete out.sourcePoint;}if(item.revision===0)delete out.revision;if(item.renderStatic===(native(item)&&(item.revision??0)===0))delete out.renderStatic;return out;});}
export function expandWorldItems(items=[]){return items.map(item=>{const map=native(item),revision=item.revision??0;return {...item,revision,renderStatic:item.renderStatic??(map&&revision===0),...(map?{uid:item.uid??(item.count>0?item.id+'/item':undefined),nativeSource:item.nativeSource??item.id,sourcePoint:item.sourcePoint??item.position}:{})};});}
