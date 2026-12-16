// Naval balance values are our own. Looktypes reference the existing 8.60 dat/spr at runtime.
export const PIRATE_HEROES = Object.freeze([
  { id: 'cutthroat', name: 'Pirate Cutthroat', role: 'Bruiser', looktype: 96, hp: 140, speed: .8, reloadTime: .8, repairSpeed: 1, rowForce: 1.3, knockback: .65,
    trait: 'Heavy hands', description: 'Slow and sturdy. Loads heavy ammunition faster, rows harder and resists blast knockback.' },
  { id: 'corsair', name: 'Pirate Corsair', role: 'Sea captain', looktype: 98, hp: 100, speed: 1, reloadTime: 1, repairSpeed: 1, rowForce: 1, knockback: .85,
    trait: 'Sea legs', description: 'Strong and steady at normal speed. Takes 15% less blast knockback, with no penalty to station work.' },
  { id: 'buccaneer', name: 'Pirate Buccaneer', role: 'Gunner', looktype: 97, hp: 90, speed: 1.1, reloadTime: .7, repairSpeed: 1, rowForce: .9, knockback: 1.05,
    trait: 'Quick hands', description: 'A nimble ammunition specialist. Reloads fastest, but has less health and rowing strength.' },
  { id: 'marauder', name: 'Pirate Marauder', role: 'Deck runner', looktype: 93, hp: 85, speed: 1.25, reloadTime: 1.1, repairSpeed: 1, rowForce: .85, knockback: 1.15,
    trait: 'Light-footed', description: 'The fastest pirate between stations. Lightly built, with lower health and slower heavy reloads.' },
  { id: 'quartermaster', name: 'Pirate Quartermaster', role: 'Shipwright', looktype: 195, hp: 95, speed: 1.05, reloadTime: 1, repairSpeed: 1.5, rowForce: .9, knockback: 1.1,
    trait: 'Expert repairs', description: 'Skeletal shipwright. Repairs hull and fittings 50% faster at the same supply cost per HP. Light frame, weaker rowing.' },
].map(Object.freeze));

export const GHOST_PROFILES = Object.freeze([
  {id:'captain-veyr',name:'Captain Veyr',base:'corsair'},
  {id:'rask',name:'Rask',base:'buccaneer'},
  {id:'brakka',name:'Brakka',base:'cutthroat'},
  {id:'nix',name:'Nix',base:'marauder'},
  {id:'sile',name:'Sile',base:'quartermaster'},
].map(Object.freeze));
export const STANDARD_PLAYER=Object.freeze({...PIRATE_HEROES.find(h=>h.id==='corsair'),id:'adventurer',name:'Adventurer',role:'Explorer',looktype:134,trait:'Ready for adventure',description:'A versatile captain with balanced sailing and repair skills.'});
export const HEROES=Object.freeze([STANDARD_PLAYER,...PIRATE_HEROES,...GHOST_PROFILES.map(ghost=>Object.freeze({
  ...PIRATE_HEROES.find(hero=>hero.id===ghost.base),id:ghost.id,name:ghost.name,appearance:ghost.id,
}))]);

export const DEFAULT_HERO_ID = 'adventurer';
export const validHeroId = id => HEROES.some(hero => hero.id === id);
export const heroById = id => HEROES.find(hero => hero.id === id) ?? HEROES.find(hero => hero.id === DEFAULT_HERO_ID);
export const heroForRole = role => ({ helm: 'corsair', port: 'buccaneer', starboard: 'cutthroat', rigger: 'marauder', engineer: 'quartermaster' })[role] ?? DEFAULT_HERO_ID;
