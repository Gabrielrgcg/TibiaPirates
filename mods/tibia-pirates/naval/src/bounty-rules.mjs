/** Shared public encounter definitions. Only the server may settle a bounty. */
export const BOUNTY_ART=new URL('../assets/bounties',import.meta.url).href.replace(/\/$/,'');
export const DIFFICULTIES=Object.freeze({
  story:Object.freeze({label:'Story',health:.75,reload:.8}),
  standard:Object.freeze({label:'Standard',health:1,reload:1}),
  nightmare:Object.freeze({label:'Nightmare',health:1.5,reload:1.25}),
});
const act=(id,title,name,ship,villains,hull,hp,dps,hazard,achievement,description)=>Object.freeze({id,title,name,ship,villains:Object.freeze(villains),hull,hp,dps,hazard,achievement,description});
export const BOUNTY_ACTS=Object.freeze([
  act('nix','Deadlight Shoals','Nix','The Hungry Lantern',['nix'],450,180,9,1,'Lights Out','Follow the false lights through the shoals. Silence the lone angler lookout aboard his fishing sloop.'),
  act('sile','The Drowned Compass','Sile','The Crooked Meridian',['sile'],700,260,10,2,'True North','Recover the drowned bearing. The moray navigator waits alone aboard his long, narrow cutter.'),
  act('rask','The Broken Keel','Rask','The Jawbreaker',['rask'],1000,440,12,3,'Jaws Unbound','Cross the wreck trail. A shark boarding brute guards his scarred boarding brig without another soul aboard.'),
  act('brakka','The Rust Bastion','Brakka','The Iron Carapace',['brakka'],1550,620,13,4,'Cracked Shell','Pass the rust-red channel. The crab gunner mans the mortar of his armored siege barge alone.'),
  act('captain-veyr','The Captain’s Wake','Captain Veyr','The Blackwater Crown',['captain-veyr'],1900,700,15,5,'Crown of the Deep','Trace the captain’s seal. Veyr commands his encrusted flagship alone for this final duel.'),
  act('ghost-crew','The Last Watch','The Ghost Crew','The Mourning Leviathan',['captain-veyr','rask','brakka','nix','sile'],4800,2200,40,7,'No More Ghosts','Break the final seal. All five villains return together aboard a three-masted ghost flagship.'),
]);

/** Threat valuation v1: durability + sustained gun pressure + coordinated crew + sea exposure.
 * dps is the theoretical occupied-gun output adjusted for a solo boss changing stations.
 * The same health/reload values below configure the authoritative combat simulation. */
export function encounterQuote(index,difficulty='standard'){
  const a=BOUNTY_ACTS[index],d=Object.hasOwn(DIFFICULTIES,difficulty)?DIFFICULTIES[difficulty]:null;
  if(!Number.isInteger(index)||!a||!d)throw new RangeError('Unknown act or difficulty.');
  const hullHp=Math.round(a.hull*d.health),crewHp=Math.round(a.hp*d.health),reloadRate=d.reload;
  const breakdown={hull:hullHp*.08,crew:crewHp*.45,gunPressure:a.dps*reloadRate*14,coordination:a.villains.length*75,sea:a.hazard*45};
  const risk=Math.round(Object.values(breakdown).reduce((sum,n)=>sum+n,0));
  return {version:1,actId:a.id,difficulty,hullHp,crewHp,reloadRate,risk,gold:Math.ceil(risk*12/50)*50,breakdown};
}
