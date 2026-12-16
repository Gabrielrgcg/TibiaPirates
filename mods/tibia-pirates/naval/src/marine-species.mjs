/** Balance values are game units, not real animal measurements. IDs match the original editable recipes. */
/** @type {Array<[string,string,number,number,number,number,number,number,string,string]>} */
const rows = [
  ['ocean-sunfish','Ocean sunfish',180,90,2,8,180,2.2,'shallows','drift'],
  ['bluefin-tuna','Bluefin tuna',220,140,2.2,10,280,8,'shallows','run'],
  ['bottlenose-dolphin','Bottlenose dolphin',240,150,2.8,12,340,7.5,'shallows','zigzag'],
  ['swordfish','Swordfish',300,180,3.6,12,420,9,'open','charge'],
  ['manta-ray','Manta ray',340,180,4.2,18,380,4.5,'shallows','glide'],
  ['hammerhead-shark','Hammerhead shark',480,240,4,24,600,6.5,'open','circle'],
  ['giant-pacific-octopus','Giant Pacific octopus',500,260,5,28,700,3.5,'shallows','grip'],
  ['tiger-shark','Tiger shark',600,280,4.8,32,800,6,'open','bite'],
  ['narwhal','Narwhal',650,350,5.2,40,900,5,'deep','tusk'],
  ['great-white-shark','Great white shark',800,320,5.8,42,1050,7.5,'open','bite'],
  ['giant-squid','Giant squid',950,450,11,55,1300,6,'deep','jet'],
  ['orca','Orca',1050,450,7.5,70,1400,7,'open','ram'],
  ['whale-shark','Whale shark',1200,500,10,110,1400,3.8,'open','glide'],
  ['humpback-whale','Humpback whale',1700,600,13,140,1800,4.5,'deep','tail'],
  ['megalodon','Megalodon',2000,650,15,145,2400,6.5,'deep','bite'],
  ['sperm-whale','Sperm whale',2200,750,17,180,2400,4.8,'deep','dive'],
  ['blue-whale','Blue whale',2800,900,22,240,2800,4,'deep','tail'],
  ['moby-dick','Moby Dick',3500,1000,22,240,3200,5,'deep','breach'],
  ['kraken','Kraken',4200,1100,25,260,4000,5.5,'deep','kraken'],
  ['leviathan','Leviathan',5000,1200,28,300,4800,7,'deep','coil'],
];
const passive = new Set(['drift','run','zigzag','glide']);
// Explicit species tuning: maximum turn (degrees/s), angular acceleration
// (degrees/s²), tail/flipper cycles/s and lateral water resistance (1/s).
const swimming = [
  [32,60,.55,6], [60,120,2.2,9], [100,180,1.4,8], [48,100,1.8,10],
  [20,30,.6,4], [65,95,1.2,7], [85,110,.55,5], [52,85,1.1,7],
  [30,50,.8,6], [42,75,1.25,8], [38,60,.8,7], [48,80,.9,7],
  [16,25,.45,5], [18,28,.4,4.5], [28,45,.85,7], [14,22,.35,5],
  [10,16,.3,4], [22,36,.5,5], [35,55,.65,5], [40,65,.9,7],
];
export const SPECIES = Object.freeze(rows.map(([slug,name,maxHp,maxStamina,length,mass,maxForce,maxSpeed,habitat,behavior],i) => Object.freeze({
  id:'sea-'+slug,name,maxHp,maxStamina,length,mass,maxForce,maxSpeed,habitat,behavior,mythic:i>=17,
  acceleration:maxForce/mass,maxTurnRate:swimming[i][0]*Math.PI/180,turnAcceleration:swimming[i][1]*Math.PI/180,
  tailBeatHz:swimming[i][2],lateralResistance:swimming[i][3],
  cruiseFraction:['run','charge'].includes(behavior)?.45:behavior==='zigzag'?.4:.32,
  weaveAngle:(behavior==='zigzag'?22:behavior==='glide'?5:8)*Math.PI/180,
  weaveHz:behavior==='zigzag'?.28:behavior==='glide'?.07:.11,
  courseInterval:behavior==='zigzag'?5:behavior==='glide'?16:10,
  burstInterval:behavior==='jet'?5:['run','charge'].includes(behavior)?7:9,
  width:behavior==='glide'?length*.65:length*.24,
  resistance:.75+mass/300,staminaDrain:5+maxStamina/110,staminaRecovery:5+maxStamina/150,
  attack:passive.has(behavior)?null:Object.freeze({damage:Math.round(25+maxForce*.035),range:Math.min(17,4+length*.35),telegraph:1.8,cooldown:12+length*.2}),
})));
const speciesIndex = new Map(SPECIES.map(species => [species.id, species]));
export const speciesById = id => speciesIndex.get(id);
export const krakenBodyExposed=c=>c.speciesId!=='sea-kraken'||c.krakenRevealed===true;
