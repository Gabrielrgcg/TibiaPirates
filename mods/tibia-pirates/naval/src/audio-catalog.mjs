import {WORLD_MIX} from './audio-recordings.mjs';
const cues={};
function group(bus,radius,volume,recipe,entries,options={}){
 for(const [id,description]of entries){cues[id]=Object.freeze({id,bus,radius,near:radius?Math.min(2,radius/4):0,volume,recipe,description,trigger:description,variants:3,priority:40,cooldown:100,loop:false,duration:.38,highpassHz:options.loop?(bus==='ambience'?180:120):0,...options});}
}
group('ui',0,.28,'ui',[
 ['ui.hover','Pointer enters an enabled control'],['ui.focus','Keyboard focus enters a control'],['ui.click','Activate an enabled button'],['ui.tab','Navigate a tab or menu'],['ui.toggle','Change a checkbox or select'],['ui.slider','Adjust a range control'],['ui.open','Open a dialog or panel'],['ui.close','Close a dialog or panel'],['ui.confirm','Confirm an action'],['ui.cancel','Cancel or return'],['ui.invalid','Rejected or unavailable action'],['ui.toast','Informational notification'],['ui.error','Failed request or error notification'],['ui.disconnect','Connection lost'],['ui.reconnect','Connection restored'],['ui.chart','Open or close the sea chart'],['ui.select','Preview a hero, creature or destination'],['ui.equip','Change equipment'],['ui.place','Place a ship fitting'],['ui.rotate','Rotate a fitting'],['ui.remove','Remove or store a fitting'],['ui.purchase','Purchase confirmed by host'],['ui.reward','Confirmed payout or reward'],['ui.unlock','New discovery or unlock'],['ui.record','New personal catch record'],['ui.queue','Enter or leave matchmaking'],['ui.match','Match found'],['ui.ready','Accept or lock selection'],['ui.decline','Decline readiness'],['ui.member','Another crew member becomes ready'],['ui.countdown','Countdown second'],['ui.board','Board the ship'],['ui.pause','Pause or resume an Arcade voyage']
],{priority:75,cooldown:90,duration:.17});
group('ui',0,.38,'stinger',[
 ['moment.departure','Confirmed voyage departure'],['moment.victory','Victorious match result'],['moment.defeat','Failed voyage or lost match'],['moment.results','Expedition or competition results'],['moment.bounty','Bounty sighted or engaged'],['moment.beacon','Reach a campaign beacon'],['moment.boss','Boss introduction or phase transition'],['moment.act','Clear a campaign act']
],{priority:85,cooldown:800,duration:1.15});
group('effects',12,.28,'wood',[
 ['crew.step','Foot contact on wooden deck'],['crew.run','Running foot contact on wooden deck'],['station.enter','Take control of a physical station'],['station.leave','Leave a physical station'],['helm.turn','Move the helm'],['repair.supply','Take repair supplies']
],{cooldown:220,duration:.2});
for(const [id,duration]of [['crew.step',.32],['crew.run',.256]])cues[id]=Object.freeze({...cues[id],duration});
group('effects',25,.34,'wood',[
 ['repair.hammer','Repair hammer makes confirmed contact'],['weapon.load','Weapon reload begins'],['weapon.ram','Reload progress passes halfway'],['weapon.ready','Weapon finishes loading'],['rigging.deploy','Sail deployment changes'],['rigging.fold','Sail folds'],['rigging.trim','Rigging trim changes'],['rigging.creak','Loaded rigging creaks'],['anchor.contact','Anchor reaches the seabed'],['anchor.replace','Replace a missing anchor'],['anchor.cut','Cut an anchor line'],['harpoon.extract','Finish extracting a harpoon']
],{cooldown:240});
group('effects',25,.3,'metal',[
 ['anchor.lower','Anchor windlass lowers its line'],['anchor.raise','Anchor windlass raises its line'],['winch.reel','Winch reels under load'],['winch.payout','Winch pays out cable'],['cable.chain','Chain strain under tension'],['cable.rope','Rope strain under tension']
],{loop:true,duration:1.2,cooldown:100});
group('effects',60,.38,'water',[
 ['oar.stroke','Oar blade enters water'],['water.small','Small object enters water'],['harpoon.fire','Harpoon launcher fires'],['harpoon.hook','Harpoon or tether attaches'],['harpoon.cut','Player cuts a harpoon line'],['cable.break','Cable snaps under load'],['impact.wood','Projectile strikes wooden structure'],['impact.metal','Projectile strikes metal equipment'],['impact.flesh','Projectile strikes a creature or crew'],['projectile.pass','Projectile passes close to the listener'],['catch.secure','Secure a creature in cargo or tow'],['catch.release','Release a secured creature'],['catch.lost','Lose a hooked or towed catch']
],{priority:60});
group('effects',100,.4,'water',[
 ['water.breach','Medium body breaches or dives'],['creature.struggle','Hooked creature makes a forceful burst'],['crew.overboard','Crew body enters water'],['crew.impact','Thrown crew body strikes an object'],['crew.recover','Crew member recovers from knockdown']
]);
group('effects',140,.42,'impact',[
 ['hull.collision','Ships or terrain collide'],['hull.scrape','Hull slides against terrain'],['hull.break','Structural component breaks'],['hull.breach','Deck tile opens into a breach'],['impact.explosion','Explosive projectile detonates']
],{priority:70,duration:.85});
group('effects',25,.22,'water',[['hull.flood','Open deck holes admit water']],{loop:true,duration:1.2});
group('effects',280,.42,'impact',[['hull.sink','Ship begins sinking']],{priority:90,duration:2});
group('ui',0,.34,'stinger',[
 ['crew.death','Local pirate dies'],['crew.respawn','Local pirate respawns'],['warning.predator','Predator or creature attack telegraph'],['warning.tension','Cable tension crosses 70 percent'],['warning.tension-critical','Cable tension crosses 90 percent'],['warning.timer','Expedition reaches its final minute'],['warning.empty','Local weapon is empty or unavailable']
],{priority:100,cooldown:1000,duration:.45});
group('effects',350,.38,'cannon',[['weapon.cannon','Cannon discharge at its muzzle']],{near:6,priority:90,duration:1.65,propagation:true,cooldown:25});
group('effects',450,.4,'cannon',[['weapon.mortar','Mortar discharge at its muzzle'],['weather.thunder','Storm thunder at a world position']],{near:6,priority:80,duration:2,propagation:true,cooldown:60});
group('creatures',100,.32,'water',[
 ['creature.swim','Water displacement from a nearby animal'],['creature.attack','Nonvocal animal attacks'],['creature.bite','Predator bite or consumption'],['creature.exhaust','Creature becomes exhausted'],['creature.dive','Creature crosses below the surface'],['whale.blow','Surfacing cetacean exhales'],['whale.tail','Large cetacean strikes water']
],{duration:.65,cooldown:500});
group('creatures',220,.32,'call',[
 ['call.humpback','Humpback rising harmonic song'],['call.sperm','Sperm whale dry low click train'],['call.blue','Blue whale slow deep rounded moan'],['call.moby','Moby Dick layered throaty mythic whale call'],['call.dolphin','Dolphin bright short whistle'],['call.orca','Orca nasal modulated call'],['call.narwhal','Narwhal delicate pulse and chirp'],['whale.breach','Large whale breaches and lands']
],{duration:2.1,cooldown:7000,underwater:true});
group('creatures',280,.38,'mythic',[
 ['kraken.emerge','Kraken encounter emerges from dark water'],['kraken.arm','Kraken arm sweeps or strikes'],['kraken.grip','Kraken grips a ship or pirate'],['kraken.release','A Kraken grip breaks or is rescued'],['kraken.throw','Kraken launches a carried pirate'],['kraken.impact','Kraken attack impacts a target'],['kraken.skip','Thrown pirate skips across water'],['leviathan.call','Leviathan supernatural resonant call'],['leviathan.coil','Leviathan coils before attacking'],['leviathan.breach','Leviathan leaves the sea'],['leviathan.land','Leviathan lands in the sea'],['leviathan.dive','Leviathan dives beneath the ship'],['nature.call','Nature Call ability activates']
],{priority:80,duration:1.25,cooldown:500});
group('ambience',0,.2,'ambience',[
 ['ambient.ocean','Continuous open sea bed'],['ambient.wind','Weather-dependent wind bed'],['ambient.rain','Storm rain bed'],['ambient.port','Quiet harbor and port bed']
],{loop:true,duration:3,priority:5,cooldown:0});
group('ambience',60,.18,'ambience',[['ambient.wake','Ship-speed-dependent hull wash'],['ambient.sail','Wind-filled sail flapping']],{loop:true,duration:2,priority:10,cooldown:0});
cues['whale.breach']=Object.freeze({...cues['whale.breach'],recipe:'water',underwater:false,duration:1.4});
for(const [id,volume]of [['ambient.ocean',.08],['ambient.wind',.1],['ambient.wake',.1],['ambient.sail',.08]])cues[id]=Object.freeze({...cues[id],volume});
group('effects',12,.24,'water',[['crew.bubbles','Living pirate struggles below the water surface']],{loop:true,priority:65});
group('effects',140,.26,'wood',[['hull.strain','Opposing loaded harpoons strain the hull']],{cooldown:2800,priority:65});
group('ambience',60,.1,'ambience',[['ambient.slow-wake','Water wash while sailing slowly']],{loop:true,priority:10,cooldown:0});
group('effects',25,.14,'metal',[['weapon.rotate','Physical artillery traverse/elevation movement']],{loop:true,priority:35,cooldown:0});
group('effects',140,.38,'metal',[['impact.metal-break','Confirmed destruction of metal equipment']],{priority:70,cooldown:400});
group('creatures',220,.24,'mythic',[['leviathan.pain','Leviathan reacts to substantial confirmed damage']],{priority:70});
group('creatures',280,.36,'mythic',[['leviathan.death','Confirmed Leviathan death']],{priority:85});
// Preserve the original timing and spatial mix with fully synthesized sounds.
for(const [id,settings] of Object.entries(WORLD_MIX)){
 cues[id]=Object.freeze({...cues[id],...settings});
}
export const CUES=Object.freeze(cues);
export const EVENT_CUES=Object.freeze({
 cannon:'weapon.cannon',mortar:'weapon.mortar',hero:'ui.equip',anchor:'anchor.lower',
 'player-death':'crew.death','player-respawn':'crew.respawn',reload:'weapon.ready',respawn:'crew.respawn','handheld-attack':'weapon.cannon','rpg-hit':'impact.flesh',
 harpoon:'harpoon.fire',tether:'harpoon.hook','harpoon-line-broken':'cable.break',sunk:'hull.sink',victory:'moment.victory',
 collision:'hull.collision','terrain-collision':'hull.collision','component-break':'hull.break','deck-breach':'hull.breach',
 'harpoon-removed':'harpoon.extract','predator-body-bite':'creature.bite','predator-body-consumed':'creature.bite',
 'predator-warning':'warning.predator','marine-killed':'impact.flesh','nature-call':'nature.call',
 'boss-defeat-sinking':'hull.sink','bounty-engaged':'moment.bounty','boss-defeated':'moment.victory',
 'bounty-cleared':'moment.act','beacon-reached':'moment.beacon','bounty-sighted':'moment.bounty',
 departure:'moment.departure',hooked:'harpoon.hook','cable-broken':'cable.break','catch-lost':'catch.lost',
 'rig-warning':'ui.invalid','line-cleated':'harpoon.hook','creature-surge-warning':'warning.predator','return-warning':'warning.timer',
 'stern-net-broken':'cable.break','stern-net-trapped':'harpoon.hook',
 'hero-jump':'crew.step','hero-land':'crew.step','capture-failed':'cable.break','bullet-rain-warning':'warning.predator',
 'attack-warning':'warning.predator',secured:'catch.secure','voyage-ended':'moment.results','catch-released':'catch.release',
 'kraken-player-thrown':'kraken.throw','kraken-player-impact':'crew.impact','kraken-water-skip':'kraken.skip',
 'abyss-warning':'warning.predator','kraken-emerged':'kraken.emerge','kraken-grab':'kraken.grip',
 'kraken-grab-warning':'warning.predator','tentacles-rise':'kraken.emerge','tentacle-warning':'kraken.arm',
 'tentacle-impact':'kraken.impact','leviathan-warning':'leviathan.coil','leviathan-impact':'leviathan.land',
 'leviathan-body-hit':'impact.flesh'
});
export const EFFECT_CUES=Object.freeze({muzzle:null,explosion:'impact.explosion',impact:'impact.wood',splash:'water.small',sink:null});
const species=['ocean-sunfish','bluefin-tuna','bottlenose-dolphin','swordfish','manta-ray','hammerhead-shark','giant-pacific-octopus','tiger-shark','narwhal','great-white-shark','giant-squid','orca','whale-shark','humpback-whale','megalodon','sperm-whale','blue-whale','moby-dick','kraken','leviathan'];
const calls={'bottlenose-dolphin':'dolphin',orca:'orca',narwhal:'narwhal','humpback-whale':'humpback','sperm-whale':'sperm','blue-whale':'blue','moby-dick':'moby'};
export const CREATURE_AUDIO=Object.freeze(Object.fromEntries(species.map(id=>['sea-'+id,Object.freeze({
 call:calls[id]?'call.'+calls[id]:id==='leviathan'?'leviathan.call':null,
 swim:'creature.swim',attack:id==='kraken'?'kraken.arm':id==='leviathan'?'leviathan.coil':id==='moby-dick'?'whale.breach':['blue-whale','humpback-whale'].includes(id)?'whale.tail':'creature.attack',
 surface:calls[id]?'whale.blow':id==='kraken'?'kraken.emerge':id==='leviathan'?'leviathan.breach':'water.breach',
 breach:calls[id]?'whale.breach':'water.breach',dive:id==='leviathan'?'leviathan.dive':'creature.dive',impact:'impact.flesh'
})])));

// Explicit semantic overrides; otherwise enabled controls receive ui.click and disabled controls stay silent.
export const CONTROL_CUES=Object.freeze({
 chart:'ui.chart',close:'ui.close',cancel:'ui.cancel',exit:'ui.cancel',back:'ui.cancel',
 ready:'ui.ready',accept:'ui.ready',decline:'ui.decline',lock:'ui.ready',hero:'ui.select',
 select:'ui.select',destination:'ui.select',rotate:'ui.rotate',store:'ui.remove',remove:'ui.remove',
 place:'ui.place',equip:'ui.equip',pause:'ui.pause',resume:'ui.pause',queue:'ui.queue',
 // Purchases/rewards play their success sounds only after the authoritative response.
 buy:'ui.click',purchase:'ui.click',depart:'ui.click',sail:'ui.click'
});
