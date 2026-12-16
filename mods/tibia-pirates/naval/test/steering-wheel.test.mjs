import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileSurfaceModel, renderSurfaceModel } from '../src/surface-compat.mjs';
import { fractureRecipes } from '../src/component-damage.mjs';
import { damageVariant } from '../src/damage-visuals.mjs';
import { pickRecipe } from '../src/aim-picking.mjs';
import { footprint } from '../src/deck-collision.mjs';
import { defaultLayout, NAVAL_CATALOG } from '../src/ship-classes.mjs';
import { ShipWarsMatch, shipObjects } from '../src/simulation.mjs';
import { walkable } from '../src/navigation.mjs';

const wheel = JSON.parse(readFileSync(new URL('../assets/models.json', import.meta.url)))['boat-steering-wheel'];
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} != ${expected}`);

test('wheel renders at the approved 65% scale and damaged remnants retain that scale', () => {
  assert.equal(wheel.options.scale, .65);
  const region = fractureRecipes['boat-steering-wheel'].regions.find(r => r.role === 'helm');
  near(region.maxZ, 1.928125 * .65);
  assert.equal(damageVariant('boat-steering-wheel', ['helm']).options.scale, .65);
  const raster = model => {
    const image = renderSurfaceModel(compileSurfaceModel(model), 0);
    const points = [];
    for (let i = 0; i < image.pixels.length; i += 4) if (image.pixels[i + 3]) points.push({ x: i / 4 % image.width, y: Math.floor(i / 4 / image.width) });
    return { width: Math.max(...points.map(p => p.x)) - Math.min(...points.map(p => p.x)), height: Math.max(...points.map(p => p.y)) - Math.min(...points.map(p => p.y)) };
  };
  const resized = raster(wheel), original = raster({ ...wheel, options: { ...wheel.options, scale: 1 } });
  for (const axis of ['width', 'height']) assert.ok(Math.abs(resized[axis] - original[axis] * .65) < 3, axis);
});

test('wheel picking follows the reduced visible geometry instead of the former tall wheel', () => {
  const ship = { x: 0, y: 0, heading: 0 }, piece = { x: 0, y: 0, z: 0 };
  const pick = z => pickRecipe({ origin: { x: 0, y: -2, z }, direction: { x: 0, y: 1, z: 0 } }, ship, piece, wheel, wheel.scene.parts, 0);
  assert.equal(pick(1.65), null, 'empty space above the resized wheel is not clickable');
  assert.ok(pick(38 / 32 * .65) > 0, 'the resized hub remains clickable');
});

test('wheel bases match the smaller model in default collision, saved layouts and the server catalog', () => {
  const expected = [.27 * .65, .22 * .65];
  const base = footprint({ kind: 'helm', x: 0, y: 0 }); near(base.hx, expected[0]); near(base.hy, expected[1]);
  const server = JSON.parse(readFileSync(new URL('../assets/catalog.json', import.meta.url)));
  for (const catalog of [NAVAL_CATALOG, server]) catalog.items.find(i => i.id === 'boat-steering-wheel').footprint.forEach((size, axis) => near(size, expected[axis]));
  for (const cls of NAVAL_CATALOG.classes) {
    const match = new ShipWarsMatch({ bots: false, shipLoadouts: { azure: { layout: defaultLayout(cls.id), revision: 1 } } });
    const actor = match.join('captain', { team: 'azure' }), ship = match.ships[0], helm = shipObjects(ship).find(o => o.id === 'helm');
    const shape = footprint(helm); near(shape.hx, expected[0]); near(shape.hy, expected[1]);
    assert.ok(walkable(helm.stand, shipObjects(ship), ship), cls.id + ' operating position stays accessible');
    actor.local = { ...helm.stand }; actor.z = helm.z;
    assert.equal(match.interact('captain', 'helm'), true, cls.id + ' helm remains operable');
    assert.equal(actor.stationId, 'helm');
  }
});
