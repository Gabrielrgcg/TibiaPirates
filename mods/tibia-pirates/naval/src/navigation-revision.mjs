import {deckCells} from './deck-index.mjs';
import {shipBarriers} from './ship-barriers.mjs';
const revisions=new WeakMap();
export function navigationRevision(ship,objects){
 const cells=deckCells(ship),barriers=shipBarriers(ship),deck=ship?.deckRevision??0;
 const holes=(ship?.deckHoles??[]).map(h=>`${h.x}:${h.y}:${h.z}`).join('|');
 let value=revisions.get(objects);
 const layout=ship?.layout,hardware=ship?.hardwareRevision;
 if(!value||value.cells!==cells||value.barriers!==barriers||value.deck!==deck||value.holes!==holes||value.layout!==layout||value.hardware!==hardware){value={cells,barriers,deck,holes,layout,hardware};revisions.set(objects,value);}
 return value;
}
