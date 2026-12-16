const rgba = (r, g, b) => (0xff000000 | b << 16 | g << 8 | r) >>> 0;
const options = { camera: 'Tibia oblique', axis: 'Z', x: 128, y: 160, rx: 0, ry: 0, rz: 0, scale: 1, shade: 36, outline: true, frameCount: 1 };
function recipe(parts, name) {
  return { width: 256, height: 256, options: { ...options, resultName: name }, scene: { version: 2, parts,
    mirrors: [], groups: [...new Set(parts.map(p => p.group))].map(id => ({ id, name: id, pivot: { x: 0, y: 0, z: 0 } })) } };
}
const part = (kind, name, group, x, y, z, sx, sy, sz, color, ry = 0) => ({ kind, name, group, x, y, z, sx, sy, sz, color, rx: 0, ry, rz: 0 });
export function piercingCannonModel() {
  const oak = rgba(139, 88, 44), edge = rgba(188, 130, 65), iron = rgba(52, 66, 69), black = rgba(27, 33, 35), brass = rgba(195, 150, 65), parts = [];
  const add = (...args) => parts.push({ id: `piercing-${parts.length}`, ...part(...args) });
  for (const y of [-7, 7]) {
    add('Cube', 'Oak carriage cheek', 'carriage', -2, y, 7, 22, 3, 11, oak);
    add('Cube', 'Carriage upper edge', 'carriage', -2, y, 13, 24, 3.5, 2, edge);
    for (const x of [-10, 6]) add('Cylinder', 'Iron carriage wheel', 'wheels', x, y * 1.4, 4, 8, 8, 3, black, 90);
  }
  add('Cube', 'Oak carriage bed', 'carriage', -2, 0, 5, 24, 15, 4, oak);
  add('Cube', 'Axle', 'wheels', -10, 0, 4, 3, 23, 3, iron);
  add('Cylinder', 'Long iron piercing barrel', 'barrel', 8, 0, 17, 7, 7, 45, iron, 90);
  add('Sphere', 'Closed breech', 'barrel', -15, 0, 17, 9, 8, 8, iron);
  for (const x of [-9, 18, 28]) add('Cylinder', 'Reinforced muzzle ring', 'barrel', x, 0, 17, 9, 9, 2.5, iron, 90);
  add('Cylinder', 'Brass piercing identification band', 'barrel', 4, 0, 17, 8, 8, 3, brass, 90);
  add('Cylinder', 'Dark muzzle bore', 'barrel', 30.6, 0, 17, 5.5, 5.5, .3, black, 90);
  add('Cube', 'Brass barrel sight', 'barrel', 23, 0, 22, 4, 2, 2, brass);
  add('Cube', 'Trunnion', 'barrel', -2, 0, 16, 5, 20, 4, iron);
  return recipe(parts, 'Piercing Ball Cannon');
}
export function repairChestModel() {
  const oak = rgba(128,88,48), iron = rgba(49,57,53), gold = rgba(214,172,94);
  return recipe([part('Cube','Supply chest','chest',0,0,7,24,17,14,oak), part('Cube','Lid','chest',0,0,15,25,18,3,rgba(161,119,65)),
    ...[-7,7].map(x=>part('Cube','Iron band','chest',x,0,8,2,18,17,iron)), part('Cube','Lock','chest',0,-9,11,4,2,5,gold)], 'Repair chest');
}
