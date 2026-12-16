const round=(n,d=3)=>Number(n.toFixed(d));
export function validateAuditView({camera,cameraModes,campaignPhases},expectedPhase){
 const modes=Object.keys(cameraModes??{});
 if(modes.length!==1||modes[0]!==camera)throw Error('Measured camera changed: '+JSON.stringify(cameraModes));
 if(expectedPhase){const phases=Object.keys(campaignPhases??{});if(phases.length!==1||phases[0]!==expectedPhase)throw Error('Measured campaign phase changed: '+JSON.stringify(campaignPhases));}
}
export function distribution(values){
 const a=values.filter(Number.isFinite).sort((x,y)=>x-y);if(!a.length)return null;
 const at=p=>round(a[Math.min(a.length-1,Math.floor(a.length*p))]);
 return {p50:at(.5),p95:at(.95),p99:at(.99),max:at(1)};
}
export function summarizeFrames({intervals,full,render,readbacks,bytes,gpu=[],pick=[]}){
 if(!intervals.length||!full.length)throw Error('No measured game frames');
 const seconds=intervals.reduce((a,b)=>a+b,0)/1000,frames=full.length;
 return {fps:round(intervals.length/seconds,2),frames,seconds:round(seconds),intervalMs:distribution(intervals),fullMs:distribution(full),renderMs:distribution(render),pickMs:distribution(pick),gpuMs:distribution(gpu),
  framesOver50Ms:intervals.filter(v=>v>50).length,framesOver100Ms:intervals.filter(v=>v>100).length,
  readbacksPerFrame:readbacks.reduce((a,b)=>a+b,0)/frames,readbackMiBPerSecond:round(bytes.reduce((a,b)=>a+b,0)/2**20/seconds)};
}
export function auditHtml(report){
 const data=JSON.stringify(report).replaceAll('<','\\u003c');
 return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Pirates performance comparison</title>
<style>body{margin:24px;background:#10222b;color:#e1e9e7;font:15px system-ui}h1{font-size:26px}button,select{padding:9px;margin:4px;background:#203c47;color:inherit;border:1px solid #52717c;border-radius:5px}button[aria-pressed=true]{background:#456565}table{border-collapse:collapse;white-space:nowrap;width:100%}th,td{padding:9px;text-align:right;border-bottom:1px solid #34505b}th{position:sticky;top:0;background:#183540}td:nth-child(-n+5),th:nth-child(-n+5){text-align:left}.scroll{overflow:auto;max-height:65vh}.bad{color:#ffaaa1}.good{color:#8de5b7}small,p{color:#aec3c9}</style>
<h1>Pirates: FPS and performance by map and scenario</h1><p>Completed game-render callbacks/sec. Tick/render values are elapsed main-thread milliseconds, including GPU waits; tick includes HUD, input and picking. Diagnostic laptop samples, not a hardware capacity guarantee.</p><p>Native: current defaults (Arcade capped at 30 FPS). Matched: High, adaptive off, 60 FPS target. Common: identical frozen graphical content with a live animation clock. High-DPR: matched at DPR 1.5. Sim clock × is simulation time / real time (1.00 means real time). Controlled stress stays focused on the ship. Battle stress holds 120 rounds airborne and replenishes splashes; the separate sustained-impact overload is excluded from these rankings.</p>
<nav aria-label="Mode"><button data-game="all" aria-pressed="true">All</button><button data-game="arcade">Arcade</button><button data-game="naval">Naval War</button><button data-game="fishing">Deepwater Fishing</button></nav>
<label>Camera <select id="camera"><option value="all">Both</option><option>p45</option><option>third</option></select></label><label>Profile <select id="profile"><option value="all">All profiles</option><option>native</option><option>matched</option><option>common</option><option>high-dpr</option></select></label><p id="count"></p>
<div class="scroll"><table><thead><tr>${['Mod','Map / habitat','Scenario','Camera','Profile','Result','FPS','Tick p50','Tick p95','Tick p99','Worst tick','Render p95','Pick p95','GPU p50','Reads/frame','Read MiB/s','Server p99','Sim clock ×','SSE KiB/s'].map(t=>'<th>'+t+'</th>').join('')}</tr></thead><tbody></tbody></table></div>
<p id="failures"></p>
<script>
const report=${data};let game='all';
const fmt=n=>Number.isFinite(n)?n.toFixed(2):'—';
const allRows=[...report.results,...(report.failures??[]).map(f=>({...f,map:f.game==='arcade'?'Act '+(f.act+1):f.game,scenario:f.scene,incomplete:true}))];
function draw(){
 const rows=allRows.filter(r=>(game==='all'||r.game===game)&&(camera.value==='all'||r.camera===camera.value)&&(profile.value==='all'||r.profile===profile.value));
 document.querySelector('tbody').replaceChildren();
 for(const r of rows){
  const m=r.metrics||{},tr=document.createElement('tr');
  const values=[r.game,r.map,r.scenario,r.camera,r.profile,r.incomplete?'Incomplete':'Measured',fmt(m.fps),fmt(m.fullMs?.p50),fmt(m.fullMs?.p95),fmt(m.fullMs?.p99),fmt(m.fullMs?.max),fmt(m.renderMs?.p95),fmt(m.pickMs?.p95),fmt(m.gpuMs?.p50),fmt(m.readbacksPerFrame),fmt(m.readbackMiBPerSecond),fmt(r.server?.tickMs?.p99),fmt(r.server?.clockRatio),fmt(r.server?.sseKiBPerSecond)];
  for(const [i,v]of values.entries()){
   const td=document.createElement('td');td.textContent=v;
   if(i===5&&r.incomplete){td.className='bad';td.title=r.reason;}
   if(i===6){const target=1000/(r.context?.frameCapMs??(r.game==='arcade'&&r.profile==='native'?1000/30:1000/60));td.className=m.fps<target*.75?'bad':m.fps>=target*.9?'good':'';}
   if(i===17&&r.server?.clockRatio<.9)td.className='bad';
   tr.append(td);
  }
  document.querySelector('tbody').append(tr);
 }
 const incomplete=rows.filter(r=>r.incomplete);
 count.textContent=(rows.length-incomplete.length)+' measured cases · '+incomplete.length+' incomplete · '+(report.errors?.length||0)+' errors in completed cases';
 failures.textContent=incomplete.map(r=>r.game+' '+r.scenario+' '+r.camera+': '+r.reason).join(' · ');
}
document.querySelectorAll('[data-game]').forEach(b=>b.onclick=()=>{game=b.dataset.game;document.querySelectorAll('[data-game]').forEach(x=>x.setAttribute('aria-pressed',x===b));draw();});
camera.onchange=profile.onchange=draw;draw();
</script></html>`;
}
