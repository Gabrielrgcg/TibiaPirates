export const MORTAR = Object.freeze({ damage:180, blastRadius:5, reload:12, range:70, traverse:Math.PI, restPitch:78*Math.PI/180, sourceScale:1.1/81 });
export const allWeapons = ship => [...(ship?.cannons??[]),...(ship?.harpoons??[]),...(ship?.mortars??[])];
export const weaponKind = (ship,weapon) => (ship.mortars??[]).includes(weapon)?'mortar':(ship.harpoons??[]).includes(weapon)?'harpoon':'cannon';
