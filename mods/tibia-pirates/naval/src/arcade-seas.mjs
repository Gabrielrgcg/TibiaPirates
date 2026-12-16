const profile=p=>Object.freeze({...p,counts:Object.freeze(p.counts),shapes:Object.freeze(p.shapes),palette:Object.freeze(p.palette),routeLabels:Object.freeze(p.routeLabels)});
// Counts are Standard budgets: rock, coral, fixed ice bank, moving floe.
export const ARCADE_SEAS=Object.freeze([
  profile({id:'sheltered',name:'Sheltered shoals',counts:[6,2,0,0],shapes:['single'],routeBend:0,routeHalfWidth:34,weatherCeiling:.25,weatherLabel:'Rippled',palette:{base:'#207d83',phase:.02},currentY:0,
    routeLabels:['Leave the sheltered shoals','Keep to open water','Follow the harbour lights','Meet the lone lookout']}),
  profile({id:'gardens',name:'Coral gardens',counts:[4,14,0,0],shapes:['mound','crescent'],routeBend:16,routeHalfWidth:30,weatherCeiling:.45,weatherLabel:'Wavy',palette:{base:'#136a78',phase:.06},currentY:0,
    routeLabels:['Enter the coral gardens','Choose a reef passage','Pass the sheltered crescent','Reach the navigator’s anchorage']}),
  profile({id:'channels',name:'Broken channels',counts:[22,4,0,0],shapes:['chain','ridge'],routeBend:24,routeHalfWidth:27,weatherCeiling:.65,weatherLabel:'Rough',palette:{base:'#174f65',phase:.11},currentY:0,
    routeLabels:['Find the first rock channel','Thread the broken ridge','Follow the lee of the rocks','Leave the wreck coast']}),
  profile({id:'icebound',name:'Icebound approach',counts:[4,2,16,8],shapes:['chain','mound'],routeBend:28,routeHalfWidth:26,weatherCeiling:.5,weatherLabel:'Wavy',palette:{base:'#458e9e',phase:.03},currentY:0,
    routeLabels:['Reach the frozen banks','Pass the ice paths','Watch the drifting floes','Enter the icebound bastion']}),
  profile({id:'coast',name:'Storm coast',counts:[26,6,0,2],shapes:['crescent','ridge'],routeBend:30,routeHalfWidth:24,weatherCeiling:1,weatherLabel:'Storm',palette:{base:'#153e53',phase:.20},currentY:.65,
    routeLabels:['Enter the storm coast','Cross the current','Round the dark headland','Face the captain']}),
  profile({id:'last-watch',name:'The last passage',counts:[20,16,4,4],shapes:['mound','chain','crescent','ridge'],routeBend:30,routeHalfWidth:24,weatherCeiling:1,weatherLabel:'Storm',palette:{base:'#234e68',phase:.24},currentY:0,
    routeLabels:['Follow the final lanterns','Cross the shattered reef','Clear the last ice pocket','Enter the last watch']}),
]);
export function seaProfile(index=0){if(!Number.isInteger(index)||!ARCADE_SEAS[index])throw RangeError('Unknown Arcade sea.');return ARCADE_SEAS[index];}
