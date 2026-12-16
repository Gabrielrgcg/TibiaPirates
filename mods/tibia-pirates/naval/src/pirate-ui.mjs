const art=new URL('../assets/',import.meta.url);
const paintedHeroes=new Set(['cutthroat','corsair','buccaneer','marauder','quartermaster']);
export const piratePortrait=heroId=>paintedHeroes.has(heroId)?new URL('tibiapirates/portraits/portrait-'+heroId+'.png',art).href:null;
const paths={
 hammer:'<path d="m8 9 6-6 7 7-4 4-3-3L5 23l-4-4L12 9z" fill="#87938b"/><path d="m13 13-9 9-2-2 9-10" fill="#805333"/>',
 chart:'<path d="m2 6 8-3 8 3 8-3v19l-8 3-8-3-8 3z" fill="#d4bd88"/><path d="M10 3v19m8-16v19M5 16l7-5 4 6 7-7" fill="none"/>',
 book:'<path d="M5 3h17v22H5q-3-1-3-4V7q0-3 3-4Z" fill="#6c4930"/><path d="M6 4v20m4-16h8m-8 5h9m-9 5h5" fill="none"/><path d="m16 3 4 0v8l-2-2-2 2Z" fill="#d5bc7e"/>',
 compass:'<circle cx="14" cy="14" r="11" fill="#5a472f"/><path d="m19 5-3 11-7 7 3-11Z" fill="#ecd7a2"/><path d="m12 12 4 4"/>',
 coins:'<g fill="#c89844"><ellipse cx="9" cy="20" rx="7" ry="3"/><path d="M2 15v5c0 4 14 4 14 0v-5"/><ellipse cx="9" cy="15" rx="7" ry="3"/><path d="M13 5v15c0 4 13 4 13 0V5"/><ellipse cx="19.5" cy="5" rx="6.5" ry="3"/></g><path d="M14 10c3 3 9 3 12 0M14 15c3 3 9 3 12 0M5 15h7M17 5h5" fill="none" stroke="#f2d486"/>',
 ship:'<path d="m2 18 5 7h16l4-7Z" fill="#785139"/><path d="M8 18V5m11 13V3M8 7l8 6H8m11-8 7 8h-7" fill="#d5c39b"/><path d="M5 21h19M3 27h22" fill="none"/>',
 bottle:'<path d="M11 2h7v5l5 5v12l-4 3H9l-4-3V12l6-5Z" fill="#b8c9b4"/><path d="M11 2h7v4h-7Z" fill="#a2784d"/><path d="M7 17h14v6l-3 2h-8l-3-2Z" fill="#73998a"/><path d="m8 11 3-3m-3 5v3" fill="none" stroke="#f2e6c3"/>',
};
export function pirateIcon(name){
 return `<svg class="pirate-ui-icon" viewBox="0 0 28 28" aria-hidden="true" fill="none" stroke="#30271c" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round">${paths[name]??paths.compass}</svg>`;
}
export function decoratePirateButton(button,icon){
 button.classList.add('pirate-ui-decorated');const mark=document.createElement('span');mark.className='pirate-ui-button-mark';mark.innerHTML=pirateIcon(icon);button.append(mark);return button;
}
export function pirateWordmark(){return `<img class="pirate-ui-wordmark" src="${new URL('tibiapirates/brand/tibiapirates-logo.png',art)}" alt="Tibia Pirates" width="360" height="120">`;}
let theme=null,themeUsers=0;
export function mountPirateTheme(){
 if(!theme){theme=document.createElement('link');theme.rel='stylesheet';theme.href=new URL('../web/pirates-theme.css',import.meta.url);document.head.append(theme);}
 themeUsers++;let disposed=false;
 return ()=>{if(disposed)return;disposed=true;if(--themeUsers===0){theme.remove();theme=null;}};
}
