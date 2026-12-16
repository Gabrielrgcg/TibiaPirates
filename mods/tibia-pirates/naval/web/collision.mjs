import { ShipWarsMatch } from '../src/simulation.mjs';
import { ShipWarsRenderer } from '../src/renderer.mjs';
import { defaultLayout } from '../src/ship-classes.mjs';
import { emptyBlueprint, rectangularHull } from '../src/blueprint.mjs';
import { hullGeometry } from '../src/ship-collision.mjs';
import { transformPolygon } from '../src/convex-geometry.mjs';
import { loadHeroAppearances } from '../src/hero-appearance.mjs';

const q = s => document.querySelector(s), models = await fetch('../assets/models.json').then(r => r.json());
const renderer = new ShipWarsRenderer(q('#ocean'), models, { outfitPainter: await loadHeroAppearances() });
let match, player, paused = true, last = performance.now(), carry = 0, totals;
function reset() {
  const classId = q('#ship').value, layout = classId === 'custom' ? { ...emptyBlueprint(), structures: rectangularHull(11, 5), fittings: defaultLayout().fittings } : defaultLayout(classId);
  match = new ShipWarsMatch({ bots: false, oceanEffects: { waves: [], vortex: null }, shipLoadouts: { azure: layout, coral: layout } });
  player = match.join('collision-preview', { team: 'azure' });
  // Remove environmental loads in this isolated inspection, retaining the real
  // authoritative movement, contacts, damage and sinking implementation.
  match.environment.sample = () => ({ wind: {x:0,y:0}, current: {x:0,y:0}, ambientCurrent: {x:0,y:0} });
  const [a,b] = match.ships, speed = Number(q('#speed').value), kind = q('#scenario').value, geometry = hullGeometry(a), vertices = geometry.polygons.flat();
  const front = Math.max(...vertices.map(p => p.x)), rear = -Math.min(...vertices.map(p => p.x)), beam = Math.max(...vertices.map(p => Math.abs(p.y)));
  for(const ship of match.ships){ ship.throttle=0;ship.sails.forEach(s=>s.deployment=0);Object.assign(ship,{heading:0,vx:0,vy:0,turnRate:0}); }
  Object.assign(a,{x:150,y:150});Object.assign(b,{x:150+front+beam+1.4,y:150,heading:Math.PI/2});a.vx=speed;
  if(kind==='side'||kind==='drift'){Object.assign(b,{x:150,y:150+beam*2+1.4,heading:0});a.vx=0;a.vy=kind==='side'?speed:0;}
  if(kind==='stern'){a.vx=-speed;b.x=150-rear-beam-1.4;}
  if(kind==='head'){Object.assign(b,{x:150+front*2+1.4,heading:Math.PI,vx:-speed/2});a.vx=speed/2;}
  if(kind==='drift'){a.vx=b.vx=speed;a.vy=b.vy=1;}
  paused=true;carry=0;totals={energy:0,damageA:0,damageB:0,bowA:false,bowB:false,lastId:0};renderer.snapshots.reset();renderer.cameraReady=false;renderer.focusFleet=true;
  renderer.pan={x:innerWidth>800?-4.8:-4,y:0};renderer.zoom=.85;
  renderer.update(match.snapshot(),player.id);q('#launch').textContent='RELEASE SHIPS';q('#energy').textContent='Awaiting impact';
  q('#damage-a').textContent=q('#damage-b').textContent='—';q('#speed-label').textContent=speed+' m/s';
  q('#status').textContent=kind==='bow'?'A pointed bow receives 30% less collision damage.':kind==='drift'?'Shared motion loses no collision energy.':'Each hull receives half the damage from lost energy.';
}
q('#ship').onchange=q('#scenario').onchange=q('#speed').oninput=reset;q('#reset').onclick=reset;
q('#launch').onclick=()=>{paused=!paused;q('#launch').textContent=paused?'RESUME':'PAUSE';};
reset();
function frame(now){
  const dt=Math.min(.1,(now-last)/1000);last=now;
  if(!paused){carry+=dt;while(carry>=1/30){match.step(1/30);carry-=1/30;}renderer.update(match.snapshot(),player.id,now);}
  renderer.frame(now,dt);
  if(q('#outline').checked){const ctx=renderer.ctx;ctx.save();ctx.lineWidth=1.3;ctx.setLineDash([4,4]);
    for(const ship of renderer.viewShips??[]){ctx.strokeStyle=ship.team==='azure'?'#9aead4':'#ffc098';
      for(const polygon of hullGeometry(ship).polygons){const points=transformPolygon(polygon,ship).map(p=>renderer.project(p.x,p.y,.86));ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();ctx.stroke();}}
    ctx.restore();}
  for(const hit of match.events.filter(e=>e.type==='collision'&&e.id>totals.lastId)){
    totals.energy+=hit.energyLost;totals.damageA+=hit.damageA;totals.damageB+=hit.damageB;totals.bowA||=hit.bowA;totals.bowB||=hit.bowB;totals.lastId=hit.id;
    q('#energy').textContent=totals.energy.toFixed(1)+' energy units';q('#damage-a').textContent=totals.damageA.toFixed(2)+' HP'+(totals.bowA?' · bow protection applied':'');q('#damage-b').textContent=totals.damageB.toFixed(2)+' HP'+(totals.bowB?' · bow protection applied':'');q('#status').textContent='Impact resolved. Both hulls remain separate.';
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);addEventListener('pagehide',()=>renderer.dispose(),{once:true});
