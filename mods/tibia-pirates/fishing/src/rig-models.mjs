import {createCaravelBlueprint} from '../../naval/src/naval-core.mjs';
export function krakenBodyModel(kraken){
  const groups=new Set(kraken.scene.groups.filter(g=>!['Arms','Suckers','Feeding tentacles'].includes(g.name)).map(g=>g.id));
  return {...kraken,scene:{...kraken.scene,parts:kraken.scene.parts.filter(p=>groups.has(p.group))}};
}

/** Assemble the existing hull recipes at workshop scale; leave their source untouched. */
export function rigPreviewModels(tentacle,kraken,shipParts){
  const parts=[];
  for(const [index,piece] of createCaravelBlueprint().entries()){
    if(piece.kind==='deck'){
      parts.push({id:'deck:'+index,kind:'Cube',operation:'Add',visible:true,locked:false,x:piece.x*8,y:piece.y*8,z:piece.z*8+1,
        sx:8,sy:8,sz:3,rx:0,ry:0,rz:0,color:0xff527d99});
    }else if(piece.kind.startsWith('caravel-')&&shipParts[piece.kind]){
      const a=piece.rotation*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
      for(const p of shipParts[piece.kind].scene.parts)parts.push({...p,id:`hull:${index}:${p.id}`,group:undefined,
        x:piece.x*8+(p.x*c-p.y*s)/4,y:piece.y*8+(p.x*s+p.y*c)/4,z:piece.z*8+p.z/4,
        sx:p.sx/4,sy:p.sy/4,sz:p.sz/4,rz:p.rz+piece.rotation});
    }
  }
  return {'rig-arm':tentacle,'rig-body':krakenBodyModel(kraken),
    'rig-ship':{width:256,height:256,options:{...tentacle.options,x:128,y:128,scale:1},scene:{version:2,groups:[],mirrors:[],parts}}};
}
