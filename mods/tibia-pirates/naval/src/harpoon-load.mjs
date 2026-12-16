export const HARPOON_FORCE_LIMIT=90;
export const harpoonTension=(distance,length)=>Math.max(0,distance-length)*28;
