import test from 'node:test';
import assert from 'node:assert/strict';
import {ShipWarsRenderer} from '../src/renderer.mjs';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {installCanvas} from './helpers/canvas.mjs';

test('classic aligned framing keeps 19 by 13 square tiles and centers the selected deck position',t=>{
 const browser=installCanvas(t),world=new ShipWarsMatch({bots:false}),actor=world.join('classic-frame');
 const canvas=browser.makeCanvas(),view=new ShipWarsRenderer(canvas,{},{useWorker:false,p45Columns:19});
 t.after(()=>view.dispose());
 view.cameraController={mode:'aligned'};
 let frame;view.renderAlternate=f=>{frame=f;return true;};
 view.update(world.snapshot(),actor.id);
 for(const tile of [36,64]){
  canvas.getBoundingClientRect=()=>({width:19*tile,height:13*tile});view.resize();
  view.frame(view.received+1000);
  assert.equal(frame.u,tile);
  const p=frame.playerWorld,screen=view.project(p.x,p.y,p.z);
  assert(Math.abs(screen.x-view.width/2)<.001&&Math.abs(screen.y-view.height/2)<.001);
 }
});

test('a doubled P45 scale shows one quarter of the area while the pixel map keeps independent coverage', t => {
 const browser=installCanvas(t),world=new ShipWarsMatch({bots:false}),actor=world.join('zoom-review');
 for(const [width,height] of [[1280,800],[3440,1440]]){
  const views=[1,2].map(p45Scale=>{
   const canvas=browser.makeCanvas();canvas.getBoundingClientRect=()=>({width,height});
   const view=new ShipWarsRenderer(canvas,{},{useWorker:false,outfitPainter:{draw(){}},p45Scale});
   t.after(()=>view.dispose());view.update(world.snapshot(),actor.id);return view;
  });
  const settle=()=>{for(let i=0;i<50;i++)for(const view of views)view.frame(view.received+1000+i*34,1/30);};
  settle();
  const area=view=>view.width*view.height/(view.unit*view.camera.zoom)**2;
  assert.ok(Math.abs(area(views[1])/area(views[0])-.25)<.00001,'quarter-area normal view at '+width);
  const cameras=views.map(view=>({...view.camera}));
  views.forEach(view=>view.overview=true);settle();
  assert.deepEqual(views.map(view=>view.camera),cameras,'map cannot change gameplay cameras');
  assert.deepEqual(views[0].chartView,views[1].chartView,'pixel map coverage ignores gameplay scale');
  for(const view of views){const bounds=view.chartView;assert.ok(bounds.left>=0&&bounds.top>=0);assert.ok(bounds.left+bounds.mapWidth*bounds.scale<=view.width);assert.ok(bounds.top+bounds.mapHeight*bounds.scale<=view.height);}
  views.forEach(view=>view.overview=false);settle();
  assert.ok(Math.abs(area(views[1])/area(views[0])-.25)<.00001,'zoom restored after chart at '+width);
 }
});
