import test from 'node:test';
import assert from 'node:assert/strict';
import { publicShipLayout } from '../src/public-ships.mjs';
import { ShipWarsMatch, createCaravelBlueprint } from '../src/simulation.mjs';
import { defaultLayout, fittingItem } from '../src/ship-classes.mjs';
test('presets equip piercing port cannons and explosive starboard cannons; cosmetics cannot disguise them',()=>{
  const layout=publicShipLayout('ship-wars',1,{'port-0':'cannon-large'});
  assert.equal(layout.fittings.find(f=>f.id==='port-0').model,'cannon-piercing');
  assert.equal(layout.appearances['port-0'],undefined);
  const match=new ShipWarsMatch({bots:false,shipLoadouts:{azure:layout}}),ship=match.ships[0];
  assert.equal(ship.cannons.find(c=>c.id==='port-0').shotType,'piercing');
  assert.equal(ship.cannons.find(c=>c.id==='starboard-0').shotType,'explosive');
  assert.equal(createCaravelBlueprint(ship).find(p=>p.objectId==='port-0').kind,'cannon-piercing');
});
test('every preset size fixes its sides and obsolete selections cannot change ammunition',()=>{
  for(let size=1;size<=5;size++){
    const layout=publicShipLayout('ship-wars',size,{}, {'port-0':'explosive','starboard-0':'piercing'});
    for(const f of layout.fittings.filter(f=>fittingItem(f.model)?.kind==='cannon'))assert.equal(f.model,f.id.startsWith('port-')?'cannon-piercing':'cannon-small');
    assert.ok(publicShipLayout('fishing',size).fittings.every(f=>fittingItem(f.model)?.kind!=='cannon'));
  }
});
test('both weapon types require a 2500-gold Shipyard purchase and saved models determine ammunition',()=>{
  for(const id of ['cannon-small','cannon-piercing']){assert.equal(fittingItem(id).included,false);assert.equal(fittingItem(id).price,2500);}
  const game=new ShipWarsMatch({bots:false,shipLoadouts:{azure:defaultLayout('caravel')}});
  assert.ok(game.ships[0].cannons.every(c=>c.shotType==='explosive'));
});
