export function declareSourceFloor(shader){
 if(!shader.vertexShader.includes('attribute float sourceFloor;'))shader.vertexShader='attribute float sourceFloor;\n'+shader.vertexShader;
}

/** Old and newly prepared chunks obey the same floor cut during an atomic replacement. */
export function bindFloorMask(material,uniform){
 if(material.userData.floorMask)return;material.userData.floorMask=uniform;
 material.defaultAttributeValues={...material.defaultAttributeValues,sourceFloor:[-1]};
 const compile=material.onBeforeCompile,key=material.customProgramCacheKey();
 material.onBeforeCompile=(shader,renderer)=>{
  compile?.(shader,renderer);shader.uniforms.visibleSourceFloors=uniform;
  declareSourceFloor(shader);
  shader.vertexShader='varying float vSourceFloor;\n'+shader.vertexShader.replace(/void main\s*\(\s*\)\s*\{/,m=>m+'\nvSourceFloor=sourceFloor;\n');
  shader.fragmentShader='uniform vec2 visibleSourceFloors;varying float vSourceFloor;\n'+shader.fragmentShader.replace(/void main\s*\(\s*\)\s*\{/,m=>m+'\nif(vSourceFloor>=0.&&(vSourceFloor<visibleSourceFloors.x||vSourceFloor>visibleSourceFloors.y))discard;\n');
 };material.customProgramCacheKey=()=>key+':source-floor-mask-v1';material.needsUpdate=true;
}
