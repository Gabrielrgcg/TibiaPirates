export const PLAYER_REFERENCE_HEIGHT = 2.2500000949949026;
export const GHOST_CREW = Object.freeze([
 {id:'captain-veyr',visualHeight:2.9254026395119306,name:'Captain Veyr',role:'helm',heightRatio:1.2,bones:50},
 {id:'rask',visualHeight:3.191070705652237,name:'Rask',role:'port',heightRatio:1.6,bones:24},
 {id:'brakka',visualHeight:3.844561278820038,name:'Brakka',role:'starboard',heightRatio:2,bones:27},
 {id:'nix',visualHeight:1.4638234749436378,name:'Nix',role:'rigger',heightRatio:1.6595033407211304/PLAYER_REFERENCE_HEIGHT,bones:28},
 {id:'sile',visualHeight:1.4009357336908579,name:'Sile',role:'engineer',heightRatio:2.299999952316284/PLAYER_REFERENCE_HEIGHT,bones:25}
].map(Object.freeze));
const byId=new Map(GHOST_CREW.map(e=>[e.id,e])),byRole=new Map(GHOST_CREW.map(e=>[e.role,e]));
export const enemyById=id=>byId.get(id)??null;
export const enemyForRole=role=>byRole.get(role)??null;
export const actorEnemy=actor=>actor?.bot===true?enemyById(actor.enemyType):null;
export function crewBody(actor) {
 const ratio=actorEnemy(actor)?.heightRatio??1;
 return {radius:.2*ratio,height:1.1*ratio,ratio};
}
