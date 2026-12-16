import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../vendor/three/three.module.min.js';
import {AssemblyTransforms,localTransform,interpolateAngle} from '../src/assembly-transforms.mjs';
import {ShipGeometry} from '../src/ship-geometry.mjs';
const matrix=p=>new T.Matrix4().compose(new T.Vector3(p.x??0,p.y??0,p.z??0),new T.Quaternion().setFromEuler(new T.Euler(p.roll??0,p.pitch??0,p.yaw??0,'ZYX')),new T.Vector3().setScalar(p.scale??1));
const close=(a,b)=>a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<1e-9,`${i}: ${v} != ${b[i]}`));
test('nested platform and ten cannon transforms match direct composition on both floors',()=>{
 const nodes=[{id:'ship',local:localTransform({x:20,y:-4,yaw:.8})},{id:'upper',parentId:'ship',local:localTransform({z:4})},{id:'platform',parentId:'upper',local:localTransform({x:2,y:1}),channel:'platform'}];
 for(let i=0;i<10;i++)nodes.push({id:'gun-'+i,parentId:'platform',local:localTransform({x:i/2,y:1}),channel:'gun-'+i});
 const tree=new AssemblyTransforms(nodes);
 for(const yaw of [0,.1,Math.PI,-3.1]){
  tree.setPose('platform',{yaw});
  for(let i=0;i<10;i++){tree.setPose('gun-'+i,{yaw:i*.07,pitch:i*.01});
   const direct=matrix({x:20,y:-4,yaw:.8}).multiply(matrix({z:4})).multiply(matrix({x:2,y:1})).multiply(matrix({yaw})).multiply(matrix({x:i/2,y:1})).multiply(matrix({yaw:i*.07,pitch:i*.01}));
   close(tree.world('gun-'+i),direct.elements);
  }
 }
 const previous=tree.world('gun-0'),builds=tree.builds;assert.equal(tree.world('gun-0'),previous);assert.equal(tree.builds,builds);
 tree.setPose('platform',{yaw:.5});assert.notDeepEqual([...tree.world('gun-0')],[...previous]);
 tree.setLocal('ship',localTransform({x:30,z:.85}));close(tree.world('upper'),matrix({x:30,z:4.85}).elements);
});
test('invalid transform trees fail closed and angle interpolation uses the short arc',()=>{
 assert.throws(()=>new AssemblyTransforms([{id:'a',parentId:'missing'}]),/parent/i);
 assert.throws(()=>new AssemblyTransforms([{id:'a',parentId:'b'},{id:'b',parentId:'a'}]),/cycle/i);
 assert.throws(()=>new AssemblyTransforms([{id:'a'},{id:'a'}]),/duplicate/i);
 assert.throws(()=>new AssemblyTransforms([{id:'a',channel:'x'},{id:'b',channel:'x'}]),/duplicate/i);
 assert.ok(Math.abs(interpolateAngle(Math.PI-.1,-Math.PI+.1,.5)-Math.PI)<1e-9);
});

test('fitting identities survive unrelated deck removal and P45 does not allocate a transform tree',()=>{
 const deck={kind:'deck',x:0,y:0,z:.85,rotation:0},gun={kind:'cannon-small',objectId:'port-0',x:1,y:-2,z:4,deck:1,rotation:-90};
 const a=new ShipGeometry([deck,gun],'s'),b=new ShipGeometry([gun],'s');a.update({heading:0,x:0,y:0});assert.equal(a.transforms,undefined);
 a.localMatrix(gun,.2);b.localMatrix(gun,.2);assert.equal(a.nodeIds.get(gun),b.nodeIds.get(gun));assert.deepEqual(a.localMatrix(gun,.2),b.localMatrix(gun,.2));
});
