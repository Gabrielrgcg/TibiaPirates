export function sceneryComponentBounds(mesh){
 const parents=Array.from({length:mesh.positions.length/3},(_,i)=>i),root=i=>{while(parents[i]!==i){parents[i]=parents[parents[i]];i=parents[i];}return i;},join=(a,b)=>{parents[root(a)]=root(b);},same=new Map();
 for(let i=0;i<parents.length;i++){const key=mesh.positions.slice(i*3,i*3+3).map(v=>Math.round(v*1e6)).join(':');if(same.has(key))join(i,same.get(key));else same.set(key,i);}
 for(let i=0;i<mesh.indices.length;i+=3){join(mesh.indices[i],mesh.indices[i+1]);join(mesh.indices[i],mesh.indices[i+2]);}
 const bounds=new Map();for(let i=0;i<parents.length;i++){const key=root(i);if(!bounds.has(key))bounds.set(key,[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity]);const b=bounds.get(key);for(let a=0;a<3;a++){b[a]=Math.min(b[a],mesh.positions[i*3+a]);b[a+3]=Math.max(b[a+3],mesh.positions[i*3+a]);}}return [...bounds.values()];
}
