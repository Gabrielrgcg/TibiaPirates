export function expForLevel(level){return Math.floor((level**3-6*level**2+17*level-12)/6)*100;}
export const STARTER_RECIPE=Object.freeze({'world:timber':10,'world:fitting':4,'world:sailcloth':6,2120:4,2689:2,'world:chart':1});
export const HARBOR_LESSONS=Object.freeze([['boarded','Board your vessel'],['helm','Use the helm'],['sails','Handle the sail'],['anchor','Raise or lower the anchor'],['repair','Repair with timber'],['buoy','Sail into the bay'],['returned','Return and stop at the yard']].map(Object.freeze));
