const clamp=(n,a,b)=>Math.max(a,Math.min(b,n)),smooth=n=>{n=clamp(n,0,1);return n*n*(3-2*n);};
/** A ten-minute visual day, driven by the paused/interpolated voyage clock. */
export function environmentState(time,effects,mode='auto'){
 if(!['auto','day','night','storm'].includes(mode))throw Error('Unknown sky preview.');
 const phase=mode==='night'?.5:mode==='day'||mode==='storm'?0:effects?.palette?.phase??((time%600)+600)%600/600;
 const angle=phase*Math.PI*2,elevation=Math.cos(angle)*.8;
 return {day:smooth((elevation+.15)/.35),storm:mode==='storm'?1:mode==='auto'?smooth(((effects?.weather?.darkness??0)-.08)/.24):0,
  sunX:Math.sin(angle)*.7,sunY:elevation,sunZ:-.6};
}
export const crewLight=state=>.5+state.day*.5;
const srgb=linear=>linear===1?1:linear<=.0031308?linear*12.92:1.055*linear**(1/2.4)-.055;
/** Canvas composites sRGB pixels; convert the linear crew-light exposure before multiplying. */
export function p45Light(state){
 const light=crewLight(state),night=1-state.day;
 return [light*(1-night*.12)*(1-state.storm*.10),light*(1-night*.04)*(1-state.storm*.06),light].map(srgb);
}
