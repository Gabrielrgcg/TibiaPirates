import { ShipWarsRenderer, loadShipModels } from './renderer.mjs';
import { publicShipLayout } from './public-ships.mjs';
import { fittingItem, layoutFittings } from './ship-classes.mjs';
import { createCaravelBlueprint, localToWorld } from './naval-core.mjs';

/** The preparation preview uses exactly the public match's normalized layout. */
export async function mountPublicShipPreview({element,mode,crewSize,cosmetics={}}){
  const canvas=document.createElement('canvas');canvas.setAttribute('aria-label',`${crewSize}-person ${mode==='fishing'?'fishing':'combat'} ship preview`);canvas.style.cssText='width:100%;height:240px;display:block';element.append(canvas);
  const base=publicShipLayout(mode,crewSize),appearances={};
  for(const f of base.fittings){const offer=cosmetics[fittingItem(f.model)?.kind];if(offer)appearances[f.id]=typeof offer==='string'?offer:offer.model;}
  if(cosmetics.decoration)appearances.decoration=typeof cosmetics.decoration==='string'?cosmetics.decoration:cosmetics.decoration.model;
  const layout=publicShipLayout(mode,crewSize,appearances),heading=-.45;
  const ship={id:'preview',team:'azure',classId:layout.classId,layout,fittings:layoutFittings(layout),hardwareRevision:0,heading,x:0,y:0,sails:[],cannons:[],harpoons:[],visualScale:1,visualSink:0,visualOpacity:1};
  let renderer,frame,disposed=false;
  const handle={dispose(){disposed=true;cancelAnimationFrame(frame);renderer?.dispose();canvas.remove();}};
  try{
    renderer=new ShipWarsRenderer(canvas,await loadShipModels(),{outfitPainter:{draw(){}}});
    const parts=createCaravelBlueprint(ship);renderer.blueprint=parts;
    function draw(now){if(disposed)return;renderer.camera={x:-.5,y:.5,zoom:Math.min(renderer.width/(22*32),renderer.height/(12*32),1.1),offsetY:18};
      const ctx=renderer.ctx,u=renderer.unit*renderer.camera.zoom;ctx.setTransform(renderer.dpr,0,0,renderer.dpr,0,0);renderer.painter.viewport={ctx,width:renderer.width,height:renderer.height};renderer.water.paint(ctx,{width:renderer.width,height:renderer.height,camera:renderer.camera,unit:renderer.unit,time:now/1000,current:{x:.03,y:.01}});
      const depth=p=>{const w=localToWorld(ship,p);return renderer.project(w.x,w.y).y;};
      for(const p of [...parts.filter(p=>p.kind==='deck'&&p.z<1).sort((a,b)=>depth(a)-depth(b)),...parts.filter(p=>p.kind!=='deck'||p.z>1).sort((a,b)=>depth(a)-depth(b))]){
        if(p.kind==='deck')renderer.drawDeck(ship,p,1);else{const w=localToWorld(ship,p),screen=renderer.project(w.x,w.y,p.z);renderer.painter.draw(ctx,p.kind,heading*180/Math.PI+p.rotation,screen.x,screen.y,u/32,1,`public-preview:${p.kind}:${p.x}:${p.y}`);}
      }
      renderer.painter.flush();frame=requestAnimationFrame(draw);
    }frame=requestAnimationFrame(draw);return handle;
  }catch(e){handle.dispose();throw e;}
}
