import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../../naval/vendor/three/three.module.min.js';
import {PerspectiveRenderer} from '../src/perspective-renderer.mjs';
import {RetainedShips} from '../src/retained-ships.mjs';
import {ShipWarsMatch,shipObjects,createCaravelBlueprint} from '../../naval/src/simulation.mjs';
import {compileShipSurfaces} from '../../naval/src/renderer.mjs';
import {componentByRole} from '../../naval/src/component-damage.mjs';
import {damageVariant,brokenRoles} from '../../naval/src/damage-visuals.mjs';
import {weaponModelAtPitch} from '../../naval/src/weapon-geometry.mjs';
import {surfaceTemplate} from '../src/perspective-geometry.mjs';
import models from '../../naval/assets/models.json' with {type:'json'};
import {applyShipLayout} from '../../naval/src/naval-core.mjs';
import {defaultLayout} from '../../naval/src/ship-classes.mjs';

function fixture(t){
 const world=new ShipWarsMatch({bots:false}),ship=world.ships[0],view=Object.create(PerspectiveRenderer.prototype),scene=new T.Scene(),material=new T.MeshBasicMaterial(),base=new T.BoxGeometry();
 Object.assign(view,{host:{painter:{models:compileShipSurfaces(models)},objectsFor:shipObjects,viewState:{anchors:[]}},scene,camera:new T.PerspectiveCamera(),templates:new Map(),blueprints:new Map(),queue:[],collecting:true,matrix:new T.Matrix4(),deckKind:()=> 'Cube',retainedShips:new RetainedShips(scene,material,()=>base)});
 view.camera.position.set(ship.x,2,-ship.y);
 t.after(()=>{view.retainedShips.dispose();base.dispose();material.dispose();});
 const draw=()=>{view.queue=[];view.collecting=true;view.retainedShips.begin([ship.id]);view.ship(ship,ship,1);view.retainedShips.end();};
 const piece=id=>createCaravelBlueprint(ship).find(p=>p.objectId===id&&view.host.painter.models.has(p.kind));
 const parts=id=>view.queue.find(q=>q.owner.object?.id===id)?.parts??[];
 const expected=id=>{const p=piece(id),source=view.host.painter.models.get(p.kind).model,roles=brokenRoles(ship,p),weapon=[...ship.cannons,...ship.harpoons].find(w=>w.id===id);return surfaceTemplate(weaponModelAtPitch(damageVariant(p.kind,roles)??source,p.kind,Math.round((weapon.pitch??0)*100)/100));};
 return {world,ship,view,draw,piece,parts,expected};
}
const records=parts=>parts.map(p=>({kind:p.kind,color:p.color,matrix:p.matrix.elements}));

test('returning to a previously hidden ship restores every static instance',t=>{
 const {view,ship,draw}=fixture(t),retained=view.retainedShips;
 const batches=()=>Array.from(retained.batches,([key,b])=>[key,b.mesh.count,b.owners.map(o=>o.pieceId)]);
 draw();const visible=batches();assert.ok(visible.length>0);
 for(const reason of ['underground','out of range']){
  if(reason==='underground'){
   retained.begin([ship.id]);retained.end();
  }else{
   view.camera.position.x+=1000;draw();view.camera.position.x-=1000;
  }
  assert.equal(retained.batches.size,0);
  draw();assert.deepEqual(batches(),visible,reason);
  const builds=retained.builds;draw();assert.equal(retained.builds,builds);assert.equal(retained.uploadBytes,0);
 }
});

for(const pitch of [0,.23])for(const [id,role]of [['port-0','cannon'],['starboard-0','cannon'],['harpoon-port','harpoon']])test(`cached ${id} reflects destruction and repair at unchanged pitch ${pitch}`,t=>{
 const f=fixture(t),weapon=[...f.ship.cannons,...f.ship.harpoons].find(w=>w.id===id);weapon.pitch=pitch;f.draw();const intact=f.parts(id),component=componentByRole(f.ship,id,role);assert.ok(component);assert.ok(intact.length>3);
 component.destroyed=true;component.hp=0;f.ship.damageRevision++;f.draw();assert.ok(f.parts(id).length<intact.length);assert.deepEqual(records(f.parts(id)),records(f.expected(id)));
 component.destroyed=false;component.hp=component.maxHp;f.ship.damageRevision++;f.draw();assert.deepEqual(records(f.parts(id)),records(intact));
});

test('same-slot refit replaces the cached model at an unchanged pitch',t=>{
 const f=fixture(t),layout=defaultLayout();applyShipLayout(f.ship,layout,1);
 f.ship.cannons.find(w=>w.id==='port-0').pitch=.23;f.draw();const small=f.parts('port-0');assert.ok(small.length>3);
 layout.fittings.find(p=>p.id==='port-0').model='cannon-large';applyShipLayout(f.ship,layout,2);
 f.ship.cannons.find(w=>w.id==='port-0').pitch=.23;f.draw();
 assert.notDeepEqual(records(f.parts('port-0')),records(small));
 assert.deepEqual(records(f.parts('port-0')),records(f.expected('port-0')));
});

test('HP-only changes and root motion reuse a dynamic template; pitch changes rebuild it',t=>{
 const f=fixture(t),weapon=f.ship.cannons.find(w=>w.id==='port-0');weapon.pitch=.21;f.draw();const first=f.parts('port-0'),component=componentByRole(f.ship,'port-0','cannon');
 component.hp--;f.ship.damageRevision++;f.ship.x+=2;f.ship.heading+=.1;f.draw();assert.equal(f.parts('port-0'),first);
 weapon.pitch=.42;f.draw();assert.notEqual(f.parts('port-0'),first);assert.deepEqual(records(f.parts('port-0')),records(f.expected('port-0')));
});
