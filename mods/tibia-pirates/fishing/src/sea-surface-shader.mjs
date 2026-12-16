export const SEA_SURFACE_GLSL=`
uniform float uSeaBase;uniform float uSeaTime;uniform int uWaveCount;uniform vec4 uWaves[6];uniform vec4 uVortex;uniform float uVortexDepth;
float seaHeight(vec2 p){
 float height=uSeaBase;
 for(int i=0;i<6;i++){if(i>=uWaveCount)break;vec4 w=uWaves[i];height+=w.x*sin(w.y*(dot(p,vec2(cos(w.z),sin(w.z)))-w.w*uSeaTime));}
 float radius=distance(p,uVortex.xy);
 if(uVortex.z>0.0&&radius<uVortex.z){float edge=pow(1.0-pow(radius/uVortex.z,2.0),2.0);height-=uVortexDepth*edge/(1.0+pow(radius/(uVortex.w*2.0),2.0));}
 return height;
}
`;
