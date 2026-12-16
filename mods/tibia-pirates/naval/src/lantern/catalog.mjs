/** Original stories placed on the private native world map. */
export const MATERIAL_NAMES=Object.freeze({wood:'Timber',iron:'Iron fittings',cloth:'Sailcloth',rope:'Rope',food:'Provisions'});
export const BOAT_MATERIALS=Object.freeze({wood:10,iron:4,cloth:6,rope:4,food:2});
export function simpleBoat(boat){return {...boat,items:boat.items.filter(i=>!['cannon','mortar','harpoon'].includes(i.kind))};}
export const PROJECTS=Object.freeze([
 {id:'hull',title:'Make the hull float',end:'hull-3'},
 {id:'spine',title:'Give it a spine',end:'fit-iron'},
 {id:'sail',title:'Raise the sail',end:'raise-sail'},
 {id:'chart',title:'Find a safe passage',end:'chart'},
 {id:'crossing',title:'Prepare the crossing',end:'launch-trial'},
]);
export const ACTIVITIES=Object.freeze({
 arcade:{city:'thais',npc:'elian',name:'The Last Watch',crew:'Solo',reward:'Existing campaign gold, medals and hero unlocks',risk:'Campaign defeat rules apply; world cargo is stored safely.',path:'/solo'},
 pvp:{city:'carlin',npc:'ysra',name:'Naval PvP',crew:'Equal human crews of 1–5',reward:'Match history; no world currency',risk:'Standardized ships and match loadouts. Your exploration ship stays safe.',path:'/?activity=pvp'},
 fishing:{city:'venore',npc:'pell',name:'Deepwater Fishing',crew:'Solo or cooperative crew of 1–5; public competitions available',reward:'Existing fishing coins and personal marine cards',risk:'Sinking loses the unfinished voyage catch; world cargo stays safe.',path:'/deepwater'},
});
export const CONTRACTS=Object.freeze([
 {id:'lost-cargo',city:'thais',title:'Identify and recover the lost cargo',source:'thais-clue',destination:'elian',reward:80},
 {id:'northern-dispatch',city:'thais',title:'Carry a sealed dispatch to Carlin',source:'elian',destination:'ysra',requiresPort:'carlin',reward:180},
 {id:'missing-patrol',city:'carlin',title:'Recover the patrol’s logbook',source:'carlin-clue',destination:'ysra',reward:80},
 {id:'salt-road',city:'carlin',title:'Deliver preserved provisions to Venore',source:'ysra',destination:'pell',requiresPort:'venore',reward:220},
 {id:'merchant-seal',city:'venore',title:'Recover a merchant’s marked crate',source:'venore-clue',destination:'pell',reward:80},
 {id:'migration-notes',city:'abdendriel',title:'Collect the warden’s migration notes',source:'abdendriel-clue',destination:'seris',reward:80},
 {id:'beacon-parts',city:'kazordoon',title:'Recover the scattered beacon components',source:'kazordoon-clue',destination:'borrin',reward:80},
 {id:'drifting-sailor',city:'thais',title:'Rescue the sailor beyond Rookgaard',source:'distress',destination:'elian',sea:true,reward:160},
]);
export const WORLD_EVENTS=Object.freeze([
 {id:'floating-salvage',title:'Recover the floating salvage',site:'crossing-light',reward:35},
 {id:'drifting-cargo',title:'Recover a drifting cargo chest',site:'distress',reward:45},
 {id:'lost-watch',title:'Investigate the lightless wreckage',site:'ghost-signal',reward:55},
]);
export const CITIES=Object.freeze([
 {id:'rookgaard',name:'Rookgaard',npc:'mara',person:'Mara Reed',role:'Shipwright',greeting:'Gather timber, iron fittings, sailcloth and rope around Rookgaard. We can build a small sailing boat here on the shore.'},
 {id:'thais',name:'Thais',npc:'elian',person:'Keeper Elian',role:'Lighthouse keeper',greeting:'Three ships came home with nobody aboard. Their lanterns were still warm. Will you help me follow their light?',point:{x:197.5,y:306.5,z:1.205},berth:{x:154.5,y:286.5,heading:Math.PI}},
 {id:'carlin',name:'Carlin',npc:'ysra',person:'Commodore Ysra',role:'Fleet registrar',greeting:'A distress bell rang from a wreck that sank forty years ago. Our patrol did not return.',point:{x:258.5,y:714.5,z:1.205},berth:{x:322.14,y:650.86,heading:Math.PI}},
 {id:'venore',name:'Venore',npc:'pell',person:'Netmaster Pell',role:'Angler and salvage broker',greeting:'Somebody is buying cargo from dead ships. Follow the crates, captain. The merchants will not talk to me.',point:{x:855.5,y:420.5,z:1.205},berth:{x:855.5,y:510.5,heading:0}},
 {id:'abdendriel',name:"Ab’Dendriel",npc:'seris',person:'Warden Seris',role:'Marine warden',greeting:'The shoals have fled the coast. Something beneath the water is singing through our beacons.',point:{x:630.5,y:862.5,z:1.205},berth:{x:666.5,y:862.5,heading:Math.PI}},
 {id:'kazordoon',name:'Kazordoon',npc:'borrin',person:'Engineer Borrin',role:'Beacon engineer',greeting:'This lens was never meant to make light. It collects it. Bring me the other fragments before the last beacon goes dark.',point:{x:547.5,y:571.5,z:1.205},berth:null},
]);
const objective=(id,title,site,needs=[],extra={})=>({id,title,site,needs,seconds:3,reputation:5,chapter:'rookgaard',...extra});
export const OBJECTIVES=Object.freeze([
 objective('mara','Speak to Mara Reed','mara',[],{seconds:0,text:'A hull, a mast, a chart. The island has everything we need; we only have to find it.'}),
 objective('beach-planks','Gather 8 timber from the shore salvage','wreck',['mara'],{materials:{wood:8},text:'Eight sound planks go into your boat supplies.'}),
 objective('hull-1','Build the bow · 3 timber','hull-bow',['beach-planks'],{kind:'repair',cost:{wood:3}}),
 objective('hull-2','Build the middle · 3 timber','hull-middle',['hull-1'],{kind:'repair',cost:{wood:3}}),
 objective('hull-3','Build the stern · 2 timber','hull-stern',['hull-2'],{kind:'repair',cost:{wood:2},text:'The small hull is ready for its fittings.'}),
 objective('iron-cache','Gather 4 iron fittings from the abandoned crate','cave-cache',['hull-3'],{materials:{iron:4}}),
 objective('fit-iron','Fit the keel braces · 4 iron','mara',['iron-cache'],{kind:'repair',cost:{iron:4}}),
 objective('sail-bundle','Gather 6 sailcloth at the Academy','tower',['fit-iron'],{materials:{cloth:6}}),
 objective('hoist','Gather 4 rope at the village supply bundle','hoist',['sail-bundle'],{materials:{rope:4}}),
 objective('raise-sail','Rig the sail · 6 cloth, 4 rope','mara',['hoist'],{cost:{cloth:6,rope:4},text:'A simple sail for a simple boat. Mainland lies beyond the island.'}),
 objective('shore-mark','Read the southern shoreline marker','shore-mark',['raise-sail']),
 objective('north-mark','Read the northern shoreline marker','north-mark',['shore-mark']),
 objective('lookout','Find the old lookout’s bearing','lookout',['north-mark']),
 objective('chart','Reconstruct the safe-passage chart','mara',['lookout'],{text:'Follow the three lights. If one goes dark, trust the shore, not the bell.'}),
 objective('provisions','Catch 2 provisions from the shore','fishing-spot',['chart'],{kind:'fish',seconds:5,materials:{food:2}}),
 objective('harpoon','Gather 2 timber for the oars','wreck',['provisions'],{materials:{wood:2}}),
 objective('fit-harpoon','Finish the boat · 2 timber, 2 provisions','mara',['harpoon'],{kind:'repair',cost:{wood:2,food:2}}),
 objective('trial-buoy','Sail around the bay marker','trial-buoy',['fit-harpoon'],{kind:'sail',radius:14,seconds:0}),
 objective('launch-trial','Bring the ship home to Mara','rook-dock',['trial-buoy'],{kind:'dock',radius:14,seconds:0,text:'She is seaworthy. Thais lies beyond the eastern light.'}),
 objective('crossing-light','Pass the outer crossing light','crossing-light',['launch-trial'],{chapter:'crossing',kind:'sail',radius:18,seconds:0}),
 objective('crossing-repair','Repair the storm-damaged fitting','crossing-repair',['crossing-light'],{chapter:'crossing',kind:'ship-repair',seconds:0}),
 objective('thais-arrival','Register your ship in Thais','elian',['crossing-repair'],{chapter:'crossing',seconds:0,text:'Welcome to the mainland, captain. That lantern of yours… where did you find it?'}),
 objective('journal','Read the sealed cellar journal','cellar',['mara'],{chapter:'side',collection:'captains-journal',text:'A page is missing. Only the words Lantern Road remain beneath the tear.'}),
 objective('keepsake','Recover the stranded sailor’s keepsake','keepsake',['mara'],{chapter:'side'}),
 objective('recruit','Recruit Ivo, the stranded sailor','ivo',['keepsake'],{chapter:'side',recruit:true,text:'Ivo joins as your sailmaster. He will help trim the sail and keep the vessel running.'}),
 objective('brass-lantern','Recover the brass lantern','lantern',['mara'],{chapter:'side',collection:'brass-lantern'}),
 objective('figurehead','Claim the hidden cave figurehead','figurehead',['iron-cache'],{chapter:'side',guard:'cave-raider',collection:'rook-figurehead'}),
 objective('rescue','Bring the drifting sailor aboard','distress',['launch-trial'],{chapter:'side',kind:'sail',radius:12,collection:'first-rescue'}),
 ...['thais','carlin','venore','abdendriel','kazordoon'].flatMap((city,i)=>[
  objective(city+'-rumor','Hear the '+CITIES.find(c=>c.id===city).name+' lighthouse rumor',CITIES.find(c=>c.id===city).npc,['thais-arrival'],{chapter:city,seconds:0}),
  objective(city+'-clue',['Inspect the abandoned cargo','Read the false distress signal','Trace the dead merchant’s seal','Study the deserted spawning pool','Recover the beacon mechanism'][i],city+'-clue',[city+'-rumor'],{chapter:city,collection:city+'-clue'}),
  objective(city+'-beacon','Restore the '+CITIES.find(c=>c.id===city).name+' beacon',city+'-beacon',[city+'-clue'],{chapter:city,kind:'repair',reputation:15,text:'A steady light returns. Out at sea, a pale answering light turns away.'}),
 ]),
 objective('lens','Assemble the Lantern Road lens','borrin',['thais-beacon','carlin-beacon','venore-beacon','abdendriel-beacon','kazordoon-beacon'],{chapter:'finale',seconds:5,collection:'lantern-lens'}),
 objective('ghost-signal','Follow the ghost vessel’s signal','ghost-signal',['lens'],{chapter:'finale',kind:'sail',radius:18,seconds:0}),
 objective('ghost-victory','Defeat the lightless ghost vessel','ghost-signal',['ghost-signal'],{chapter:'finale',kind:'encounter',seconds:0,reputation:75,collection:'lightless-vessel'}),
 objective('lantern-sea','Relight the final beacon','final-beacon',['ghost-victory'],{chapter:'finale',kind:'repair',collection:'keeper-of-the-lantern-sea',reputation:100,text:'Five lights answer across the coast. The Lantern Road is open again.'}),
]);
export const ROOK_SPAWN=Object.freeze({x:32097,y:32219,z:7});
export const ROOK_SITES=Object.freeze([
 {id:'mara',name:'Mara Reed · Shipwright',x:32110,y:32250,z:7,npc:true},
 {id:'wreck',name:'Shore salvage · Timber',x:32155,y:32227,z:7},
 ...['bow','middle','stern'].map(name=>({id:'hull-'+name,name:'Boat hull · '+name,x:32110,y:32250,z:7})),
 {id:'cave-cache',name:'Abandoned fittings crate',x:32065,y:32199,z:7},
 {id:'tower',name:'Academy supply bundle · Sailcloth',x:32097,y:32192,z:7},
 {id:'hoist',name:'Village supply bundle · Rope',x:32109,y:32202,z:7},
 {id:'shore-mark',name:'Southern shore marker',x:32082,y:32238,z:7},
 {id:'north-mark',name:'Northern road marker',x:32103,y:32146,z:7},
 {id:'lookout',name:'Eastern lookout',x:32165,y:32183,z:7},
 {id:'fishing-spot',name:'Shore fishing spot',x:32110,y:32250,z:7},
 {id:'trial-buoy',name:'Bay trial marker',x:32130,y:32277,z:7,sea:true},
 {id:'rook-dock',name:'Rookgaard boat landing',x:32110,y:32264,z:7,sea:true},
 {id:'crossing-light',name:'Outer crossing light',x:32203,y:32264,z:7,sea:true},
 {id:'crossing-repair',name:'Repair the damaged fitting',ship:true},
 {id:'cellar',name:'Village journal',x:32091,y:32208,z:7},
 {id:'keepsake',name:'Lost keepsake',x:32074,y:32180,z:7},
 {id:'ivo',name:'Ivo · Stranded sailmaster',x:32112,y:32250,z:7,npc:true},
 {id:'lantern',name:'An old brass lantern',x:32164,y:32158,z:7},
 {id:'figurehead',name:'Carved figurehead',x:32044,y:32167,z:7},
 {id:'distress',name:'A drifting sailor',x:32215,y:32271,z:7,sea:true},
 {id:'ghost-signal',name:'The lightless ship',x:32220,y:32287,z:7,sea:true},
 {id:'final-beacon',name:'The final coastal beacon',x:32296,y:32221,z:7},
].map(site=>site.ship?site:{id:site.id,name:site.name,source:{x:site.x,y:site.y,z:site.z},...(site.npc?{npc:true}:{}),...(site.sea?{sea:true}:{})}));

export const objectiveById=id=>OBJECTIVES.find(o=>o.id===id);
export const availableObjectives=progress=>OBJECTIVES.filter(o=>!progress.completed.includes(o.id)&&o.needs.every(id=>progress.completed.includes(id)));
