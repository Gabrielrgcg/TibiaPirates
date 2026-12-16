/** Stable structural IDs shared by damage, snapshots and physical barriers. */
export const pieceDamageId = p => p.objectId ?? (p.kind==='rudder'?'rudder':`${p.kind}:${p.x}:${p.y}:${p.z??0}:${p.rotation??0}`);
