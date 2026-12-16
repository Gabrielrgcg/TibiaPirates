import {defaultLayout} from './ship-classes.mjs';
import operatingStands from '../assets/bounties/operating-stands.json' with {type:'json'};

export const SHIP_DESIGNS=Object.freeze([
  {length:7,beam:3,sail:'lateen-short',ornament:'lantern-ghost',description:'A low fishing sloop with a cyan bait lantern and narrow angler prow.'},
  {length:9,beam:3,sail:'sail-rune',ornament:'sea-horse',description:'A slender navigator’s cutter, compass rig and curled eel-like stern.'},
  {length:11,beam:5,sail:'sail-skull',ornament:'iron-ram',description:'A broad shark boarding brig with a heavy iron ram and battle rails.'},
  {length:11,beam:7,sail:'mast-short-open',ornament:'shield-rail',description:'A wide crab-shaped mortar barge with shell-like armored bulwarks.'},
  {length:13,beam:5,sail:'sail-kraken',ornament:'kraken',description:'A compact black octopus frigate with royal lanterns and a tentacled prow.'},
  {length:15,beam:7,sail:'sail-ghost',ornament:'pirate-skull',description:'A ghost flagship with three spectral masts and five cyan watch lights.'},
].map(Object.freeze));

function shapedHull(index){
  const d=SHIP_DESIGNS[index],hx=(d.length-1)/2,hy=(d.beam-1)/2,cells=new Set(),parts=[];
  for(let x=-hx;x<=hx;x++){
    const taper=index===3?Math.max(0,Math.abs(x)-hx+2):Math.max(0,x-hx+hy);
    const width=Math.max(1,hy-taper);
    for(let y=-width;y<=width;y++)cells.add(`${x},${y}`);
  }
  for(const key of cells){const [x,y]=key.split(',').map(Number);parts.push({kind:'deck',x,y,z:.85,rotation:0});
    for(const [dx,dy,rotation]of [[0,-1,0],[1,0,90],[0,1,180],[-1,0,270]])if(!cells.has(`${x+dx},${y+dy}`))parts.push({kind:'caravel-side',x:x+dx*.5,y:y+dy*.5,z:0,rotation});
  }
  return parts;
}
/** Server-owned hulls, independent of the unchanged player blueprint envelope. */
export function bountyHull(index){
  const design=SHIP_DESIGNS[index];if(!design)throw new RangeError('Unknown boss vessel.');
  const source=index===0?'wooden-boat':index<3?'caravel':'galleon',layout=defaultLayout(source);
  layout.classId='custom';layout.version=2;layout.structures=shapedHull(index);layout.oarX=0;
  const half=(design.length-1)/2,beam=(design.beam-1)/2;
  const widthAt=x=>Math.max(1,beam-(index===3?Math.max(0,Math.abs(Math.round(x))-half+2):Math.max(0,Math.round(x)-half+beam)));
  for(const f of layout.fittings){
    if(f.id==='helm'){f.x=-half+(index===0?1.2:index===1?1.4:2);f.y=0;}
    else if(f.id==='rudder'){f.x=-half-1.05;f.y=0;}
    else if(f.id.startsWith('anchor-')){f.x=-half+.1;f.y=(f.id.endsWith('port')?-1:1)*(widthAt(f.x)+.05);}
    else if(f.id.startsWith('port-')||f.id.startsWith('starboard-')){f.x=(Number(f.id.at(-1))-1)*design.length*.18;f.y=(f.id.startsWith('port-')?-1:1)*(widthAt(f.x)+(design.beam===3?.2:.15));}
    else if(f.id.startsWith('harpoon-')){f.x=half-.5;f.y=f.id.endsWith('port')?-.65:.65;}
    else if(f.id==='mortar'){f.x=-half+.1;f.y=0;}
    else if(f.id==='rigging-a'){f.x=index===5?-design.length*.24:-design.length*.2;f.y=0;}
    else if(f.id==='rigging'){f.x=index===5?0:Math.max(1,design.length*.1);f.y=0;}
  }
  layout.appearances={rigging:design.sail,'rigging-a':design.sail};
  if(index===0)layout.fittings=layout.fittings.filter(f=>f.id!=='rigging-a');
  if(index===5)layout.fittings.push({id:'rigging-c',model:'sail-ghost',x:design.length*.24,y:0,rotation:0});
  const lightX=half-.2;
  for(const [i,[x,y]]of [[-lightX,-widthAt(-lightX)-.55],[-lightX,widthAt(-lightX)+.55],[lightX,-widthAt(lightX)-.55],[lightX,widthAt(lightX)+.55],[half+.35,0]].entries()){
    layout.fittings.push({id:`watch-light-${i}`,model:index<4?'lantern-iron':'lantern-ghost',x,y,rotation:0});
  }
  layout.appearances.decoration=design.ornament;
  for(const fitting of layout.fittings){const stand=operatingStands[index][fitting.id];if(stand)fitting.stand={...stand};}
  return layout;
}
