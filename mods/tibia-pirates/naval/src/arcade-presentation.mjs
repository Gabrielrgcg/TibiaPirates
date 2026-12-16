import {localToWorld} from './simulation.mjs';
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));

export function bossCinematic(campaign,onSkip){
  const root=document.createElement('section');root.className='arcade-cinematic';root.setAttribute('role','dialog');root.setAttribute('aria-label','Boss ship encounter cutscene');
  root.innerHTML='<div class="cinema-top"><span>HOSTILE SAILS AHEAD</span><button>Skip introduction →</button></div><div class="cinema-bottom"><small></small><h1></h1><p></p></div><img class="cinema-vessel" alt="">';
  root.querySelector('button').onclick=onSkip;
  root.querySelector('small').textContent=`ACT ${campaign.index+1} · ${campaign.act.name.toUpperCase()}`;
  root.querySelector('h1').textContent=campaign.act.ship;
  root.querySelector('p').textContent=campaign.index===5?'The last five souls of a drowned empire. One final watch.':campaign.act.description;
  const art=root.querySelector('img');art.src=new URL('../assets/arcade/ships/'+campaign.act.id+'.webp',import.meta.url).href;art.alt=campaign.act.ship;
  return root;
}

/** Moves the existing game camera over the actual enemy hull; illustrations complement the flyby. */
export function cinematicCamera(handle,state){
  const c=state.campaign,r=handle.renderer,boss=state.ships[1],own=state.ships[0],actor=state.crew.find(a=>a.id===handle.session.seatId);
  const player=localToWorld(own,actor.local),p=clamp(c.cutscene.elapsed/c.cutscene.duration,0,1);
  const shot=p<.3?p/.3:p<.65?1:1-(p-.65)*.12;
  const x=player.x+(boss.x-player.x)*shot,y=player.y+(boss.y-player.y)*shot;
  r.cinematicTarget={x,y};r.pan.x=r.pan.y=0;r.cinematicZoom=p>.3&&p<.65?1.15:.85;
}

/** The intro owns the camera only while its authoritative campaign phase is active. */
export class BossIntroDirector{
  update(handle,state){
    const r=handle.renderer;
    if(state.campaign?.phase!=='cinematic'){this.stop(r);return;}
    if(!this.entry){
      this.entry={mode:r.cameraController?.preferred??'p45',zoom:r.zoom};
      r.setCameraMode('p45');r.followPlayer();r.zoom=this.entry.zoom;
    }
    cinematicCamera(handle,state);
  }
  stop(renderer){
    if(!this.entry)return;
    const {mode,zoom}=this.entry;this.entry=null;
    renderer.followPlayer();renderer.zoom=zoom;renderer.setCameraMode(mode);
  }
}

export function waypointScreen(handle,state){
  const target=state.campaign.waypoint,r=handle.renderer;
  const own=state.ships.find(s=>s.team===handle.session.team)??state.ships[0],y=clamp(own.y,0,state.map.height);
  const point=r.perspectiveActive?r.perspective.project({x:target.x,y,z:.4}):r.project(target.x,y,.4);
  if(!point||!Number.isFinite(point.x)||!Number.isFinite(point.y))return null;
  return {x:clamp(point.x,112,r.width-112),y:clamp(point.y,155,r.height-165)};
}

/** P45 and its navigation chart show the same north-to-south crossing gates. */
export function checkpointLines(handle,state){
  const r=handle.renderer;if(r.perspectiveActive||state.campaign.phase!=='approach')return [];
  return state.campaign.route.slice(1).map((gate,i)=>({
    start:r.project(gate.x,0,.04),end:r.project(gate.x,state.map.height,.04),
    current:i+1===state.campaign.checkpoint,passed:i+1<state.campaign.checkpoint,
  }));
}

export function bossDefeatCinematic(campaign){
 const root=document.createElement('section');root.className='arcade-cinematic arcade-boss-defeat';root.setAttribute('role','status');root.setAttribute('aria-label','Boss defeat cutscene');
 root.innerHTML='<div class="cinema-top"><span>BOSS DEFEATED</span></div><div class="cinema-bottom"><small data-defeat-stage>THE FINAL MOMENTS</small><h1></h1></div>';
 root.querySelector('h1').textContent=campaign.act.ship;return root;
}
