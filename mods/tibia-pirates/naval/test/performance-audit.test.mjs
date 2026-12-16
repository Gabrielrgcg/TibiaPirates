import test from 'node:test';
import assert from 'node:assert/strict';
import {distribution,summarizeFrames,auditHtml} from '../scripts/performance-audit.mjs';

test('audit FPS comes from actual frame intervals independently of renderer CPU time',()=>{
 const result=summarizeFrames({intervals:[1000/30,1000/30,1000/30],full:[3,4,5],render:[1,2,3],readbacks:[0,1,0],bytes:[0,4096,0]});
 assert.equal(result.fps,30);assert.equal(result.fullMs.p95,5);assert.equal(result.renderMs.p95,3);
 assert.equal(result.readbacksPerFrame,1/3);assert.equal(result.readbackMiBPerSecond,.039);
});
test('audit preserves long-tail stalls and labels missing GPU samples',()=>{
 const result=summarizeFrames({intervals:[16,16,60,200],full:[4,4,50,190],render:[2,2,40,180],readbacks:[0,0,1,1],bytes:[0,0,1024,1024]});
 assert.equal(result.framesOver50Ms,2);assert.equal(result.framesOver100Ms,1);assert.equal(result.fullMs.max,190);assert.equal(result.gpuMs,null);
 assert.equal(distribution([]),null);assert.throws(()=>summarizeFrames({intervals:[],full:[],render:[],readbacks:[],bytes:[]}));
});
test('the standalone performance table escapes embedded report data and supports mode filters',()=>{
 const html=auditHtml({results:[{game:'arcade',map:'</script><script>bad()</script>',scenario:'quiet',camera:'p45',profile:'matched',metrics:{fps:30}}]});
 assert.ok(html.includes('Deepwater Fishing'));assert.ok(html.includes('data-game'));assert.equal(html.includes('</script><script>bad()'),false);
});
