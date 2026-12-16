// Story coordinates predate the combined mainland export. Persist checkpoints with
// their source frame so padding and coverage can change without moving captains.
export const STORY_FRAME=Object.freeze({sourceX:32166,sourceY:31571,originX:64,originY:926});
export const LEGACY_LANTERN_FRAME=Object.freeze({...STORY_FRAME,sourceX:31956});
function validateFrame(frame){
 if(!frame||!['sourceX','sourceY','originX','originY'].every(k=>Number.isSafeInteger(frame[k])&&Math.abs(frame[k])<1000000))throw Error('Invalid Lantern coordinate frame.');
 return frame;
}
export function mapFrame(layout){return validateFrame({sourceX:layout?.sourceBounds?.x1,sourceY:layout?.sourceBounds?.y1,originX:layout?.origin?.x,originY:layout?.origin?.y});}
export function translatePosition(point,from,to){
 validateFrame(from);validateFrame(to);
 if(!point||!['x','y'].every(k=>Number.isFinite(point[k]))||point.z!==undefined&&!Number.isFinite(point.z))throw Error('Invalid Lantern checkpoint.');
 return {...point,x:point.x+from.sourceX-to.sourceX+to.originX-from.originX,y:point.y+to.originY-from.originY+to.sourceY-from.sourceY};
}
