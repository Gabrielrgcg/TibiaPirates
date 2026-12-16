// Compatibility extension for original Surface Creator v2 recipes. Legacy v1 pixels delegate unchanged.
import {compileSurfaceModel as compileLegacy,renderSurfaceModel as renderLegacy} from '../vendor/tibiacraft/surface-renderer.mjs';
// Imported from TibiaCraft e6e4e7001ed186d4346901b09e3819b765f55280; see provenance.json and LICENSE.
/**
 * Port of LigAse Surface Creator's analytic primitive renderer (surface.lua).
 * Copyright (c) 2026 Gabriel. MIT license: public/licenses/ligase-MIT.txt.
 * Coordinates and colors match its JSON recipes; angles are never snapped to frames.
 */
























const dot = (a        , b        ) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const rotate = (r        , p        )         => [
  r[0][0] * p[0] + r[1][0] * p[1] + r[2][0] * p[2],
  r[0][1] * p[0] + r[1][1] * p[1] + r[2][1] * p[2],
  r[0][2] * p[0] + r[1][2] * p[1] + r[2][2] * p[2],
];
const unit = (p        )         => { const inverse = 1 / Math.sqrt(dot(p, p)); return [p[0] * inverse, p[1] * inverse, p[2] * inverse]; };
export const normalizeSurfaceAngle = (angle        )         => { const value = angle % 360; return value < 0 ? value + 360 : value === 0 ? 0 : value; };
const rotation = (rx        , ry        , rz        )         => {
  const radians = Math.PI / 180;
  const ax = normalizeSurfaceAngle(rx) * radians, ay = normalizeSurfaceAngle(ry) * radians, az = normalizeSurfaceAngle(rz) * radians;
  const cx = Math.cos(ax), sx = Math.sin(ax), cy = Math.cos(ay), sy = Math.sin(ay), cz = Math.cos(az), sz = Math.sin(az);
  return [[cz * cy, sz * cy, -sy], [cz * sy * sx - sz * cx, sz * sy * sx + cz * cx, cy * sx], [cz * sy * cx + sz * sx, sz * sy * cx - cz * sx, cy * cx]];
};
const cameraFor = (name                          ) => {
  const u         = name === "Isometric" ? [.866025403784, -.866025403784, 0] : name === "Front" ? [1, 0, 0] : [1, 0, -.5];
  const v         = name === "Isometric" ? [.5, .5, -1] : name === "Front" ? [0, 0, -1] : [0, -1, -.5];
  const sign = name === "Isometric" ? 1 : -1;
  const w = unit([(u[1] * v[2] - u[2] * v[1]) * sign, (u[2] * v[0] - u[0] * v[2]) * sign, (u[0] * v[1] - u[1] * v[0]) * sign]);
  const aa = dot(u, u), bb = dot(v, v), ab = dot(u, v), det = aa * bb - ab * ab;
  const du = u.map((value, i) => (value * bb - v[i]  * ab) * (1 / det))          ;
  const dv = v.map((value, i) => (value * aa - u[i]  * ab) * (1 / det))          ;
  return { u, v, w, du, dv };
};
const light = unit([-.6, -.8, 1.5]);













function compileV2(model              )                       {
  if (![model.width, model.height].every(size => Number.isInteger(size) && size > 0 && size <= 512)
      || ![1,2].includes(model.scene.version) || !model.scene.parts.length || model.scene.parts.length > 8192) throw Error("Invalid Surface Creator model.");
  const o = model.options;
  if (!["Tibia oblique", "Isometric", "Front"].includes(o.camera) || !["X", "Y", "Z"].includes(o.axis)
      || ![o.rx, o.ry, o.rz, o.x, o.y, o.scale, o.shade].every(Number.isFinite)
      || o.scale < .125 || o.scale > 8 || o.shade < 0 || o.shade > 100 || typeof o.outline !== "boolean"
      || o.lightBands !== undefined && o.lightBands !== 8) throw Error("Invalid Surface Creator camera.");
  const parts = model.scene.parts.map(part => {
    if (!["Cube", "Sphere", "Cylinder"].includes(part.kind) || ![part.x, part.y, part.z, part.rx, part.ry, part.rz, part.sx, part.sy, part.sz].every(value => Number.isFinite(value) && Math.abs(value) <= 1024)
        || [part.sx, part.sy, part.sz].some(size => size < .001) || !Number.isInteger(part.color) || part.color < 0 || part.color > 0xffffffff || part.color >>> 24 !== 255) throw Error("Invalid Surface Creator primitive.");
    return { part, rotation: rotation(part.rx, part.ry, part.rz), center: [part.x, part.y, part.z]          , half: [part.sx / 2, part.sy / 2, part.sz / 2]           };
  });
  return { model, camera: cameraFor(o.camera), parts };
}

/** Analytic rays resolve overlapping solids per pixel, without tessellating curved parts. */
function renderV2(compiled                      , angleDegrees        , reuse                )                {
  if (!Number.isFinite(angleDegrees)) throw Error("Surface heading must be finite.");
  const { model, camera } = compiled, { width, height, options: o } = model;
  const output                = reuse?.width === width && reuse.height === height ? reuse : {
    width, height, pixels: new Uint8ClampedArray(width * height * 4), depths: new Float64Array(width * height), ids: new Uint16Array(width * height), clipped: false,
  };
  const { pixels, depths, ids } = output;
  pixels.fill(0); depths.fill(-Infinity); ids.fill(0); output.clipped = false;
  const group = rotation(o.rx + (o.axis === "X" ? angleDegrees : 0), o.ry + (o.axis === "Y" ? angleDegrees : 0), o.rz + (o.axis === "Z" ? angleDegrees : 0));
  const cutters=compiled.parts.filter(s=>s.part.operation==='Subtract').map(s=>({...s,center:rotate(group,s.center),rotation:s.rotation.map(axis=>rotate(group,axis))}));
  for (let index = 0; index < compiled.parts.length; index++) {
    const source = compiled.parts[index] , { part, half: h } = source;if(part.operation==='Subtract')continue;
    const cuts=cutters.filter(c=>!c.part.cutTarget||c.part.cutTarget.kind==='Group'&&c.part.cutTarget.id===part.group||c.part.cutTarget.kind==='Part'&&c.part.cutTarget.id===part.id);
    const center = rotate(group, source.center), r = source.rotation.map(axis => rotate(group, axis))          ;
    const sphere = part.kind === "Sphere";
    let ex = 0, ey = 0;
    for (let axis = 0; axis < 3; axis++) {
      const x = dot(camera.u, r[axis] ) * h[axis] , y = dot(camera.v, r[axis] ) * h[axis] ;
      ex += sphere ? x * x : Math.abs(x); ey += sphere ? y * y : Math.abs(y);
    }
    ex = (sphere ? Math.sqrt(ex) : ex) * o.scale; ey = (sphere ? Math.sqrt(ey) : ey) * o.scale;
    const cx = o.x + o.scale * dot(camera.u, center), cy = o.y + o.scale * dot(camera.v, center);
    const x0 = Math.floor(cx - ex), y0 = Math.floor(cy - ey), x1 = Math.ceil(cx + ex) - 1, y1 = Math.ceil(cy + ey) - 1;
    output.clipped ||= x0 < 0 || y0 < 0 || x1 >= width || y1 >= height;
    const dx = dot(r[0], camera.w), dy = dot(r[1], camera.w), dz = dot(r[2], camera.w);
    const hx = h[0], hy = h[1], hz = h[2], hx2 = hx * hx, hy2 = hy * hy, hz2 = hz * hz;
    const sdx = dx / hx, sdy = dy / hy, sdz = dz / hz, quadratic = sdx * sdx + sdy * sdy + sdz * sdz;
    for (let y = Math.max(0, y0); y <= Math.min(height - 1, y1); y++) {
      const sy = (y + .5 - o.y) / o.scale;
      for (let x = Math.max(0, x0); x <= Math.min(width - 1, x1); x++) {
        const sx = (x + .5 - o.x) / o.scale;
        const px = camera.du[0] * sx + camera.dv[0] * sy - center[0];
        const py = camera.du[1] * sx + camera.dv[1] * sy - center[1];
        const pz = camera.du[2] * sx + camera.dv[2] * sy - center[2];
        const qx = r[0][0] * px + r[0][1] * py + r[0][2] * pz;
        const qy = r[1][0] * px + r[1][1] * py + r[1][2] * pz;
        const qz = r[2][0] * px + r[2][1] * py + r[2][2] * pz;
        let t        , nx = 0, ny = 0, nz = 0;
        if (part.kind === 'Cylinder') {
          const A=sdx*sdx+sdy*sdy,B=(qx/hx)*sdx+(qy/hy)*sdy,C=(qx/hx)**2+(qy/hy)**2-1;
          let lo=-Infinity,hi=Infinity,side=false;
          if(A<1e-12){if(C>0)continue;}else{const D=B*B-A*C;if(D<0)continue;lo=(-B-Math.sqrt(D))/A;hi=(-B+Math.sqrt(D))/A;side=true;}
          if(Math.abs(dz)<1e-12){if(Math.abs(qz)>hz)continue;}else{let zlo=(-hz-qz)/dz,zhi=(hz-qz)/dz;if(zlo>zhi)[zlo,zhi]=[zhi,zlo];lo=Math.max(lo,zlo);if(zhi<hi){hi=zhi;side=false;}if(lo>hi)continue;}
          t=hi;if(t<=depths[y*width+x]+1e-7)continue;
          if(side){nx=(qx+dx*t)/hx2;ny=(qy+dy*t)/hy2;const inv=1/Math.hypot(nx,ny);nx*=inv;ny*=inv;}else nz=Math.sign(qz+dz*t);
        } else if (sphere) {
          const ax = qx / hx, ay = qy / hy, az = qz / hz;
          const b = ax * sdx + ay * sdy + az * sdz, c = ax * ax + ay * ay + az * az - 1;
          const disc = b * b - quadratic * c;
          if (disc < 0) continue;
          t = (-b + Math.sqrt(Math.max(0, disc))) / quadratic;
          if (t <= depths[y * width + x]  + 1e-7) continue;
          nx = (qx + dx * t) / hx2; ny = (qy + dy * t) / hy2; nz = (qz + dz * t) / hz2;
          const inverse = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
          nx *= inverse; ny *= inverse; nz *= inverse;
        } else {
          let lo = -Infinity, hi = Infinity, axis = -1, sign = 1, missed = false;
          // Scalar slab intersections avoid allocating vectors in the pixel loop.
          for (let a = 0; a < 3; a++) {
            const d = a === 0 ? dx : a === 1 ? dy : dz, q = a === 0 ? qx : a === 1 ? qy : qz, half = h[a] ;
            if (Math.abs(d) < 1e-10) { if (Math.abs(q) > half) { missed = true; break; } }
            else {
              let near = (-half - q) / d, far = (half - q) / d;
              let side = 1;
              if (near > far) { const swap = near; near = far; far = swap; side = -1; }
              lo = Math.max(lo, near);
              if (far < hi) { hi = far; axis = a; sign = side; }
              if (lo > hi) { missed = true; break; }
            }
          }
          if (missed || axis === -1 || hi <= depths[y * width + x]  + 1e-7) continue;
          t = hi; nx = axis === 0 ? sign : 0; ny = axis === 1 ? sign : 0; nz = axis === 2 ? sign : 0;
        }
        if(cuts.length){
          let removed=false;
          for(const cut of cuts){
            const base=camera.du.map((v,a)=>v*sx+camera.dv[a]*sy-cut.center[a]),q=cut.rotation.map(axis=>dot(axis,base)),d=cut.rotation.map(axis=>dot(axis,camera.w));
            let lo=-Infinity,hi=Infinity,entryAxis=-1,entrySign=0;
            for(let a=0;a<3;a++){
              if(Math.abs(d[a])<1e-10){if(Math.abs(q[a])>cut.half[a]){lo=Infinity;break;}}
              else{let near=(-cut.half[a]-q[a])/d[a],far=(cut.half[a]-q[a])/d[a],sign=-1;if(near>far){[near,far]=[far,near];sign=1;}if(near>lo){lo=near;entryAxis=a;entrySign=sign;}hi=Math.min(hi,far);}
            }
            if(lo<=hi&&t>=lo-1e-7&&t<=hi+1e-7){
              t=lo;if(t<=depths[y*width+x]+1e-7||entryAxis<0||Math.abs(qx+dx*t)>hx+1e-6||Math.abs(qy+dy*t)>hy+1e-6||Math.abs(qz+dz*t)>hz+1e-6){removed=true;break;}
              const normal=cut.rotation[entryAxis].map(v=>-entrySign*v);nx=dot(r[0],normal);ny=dot(r[1],normal);nz=dot(r[2],normal);
            }
          }if(removed)continue;
        }
        const worldNX = r[0][0] * nx + r[1][0] * ny + r[2][0] * nz;
        const worldNY = r[0][1] * nx + r[1][1] * ny + r[2][1] * nz;
        const worldNZ = r[0][2] * nx + r[1][2] * ny + r[2][2] * nz;
        const diffuse = Math.max(0, worldNX * light[0] + worldNY * light[1] + worldNZ * light[2]);
        let intensity = 1 - o.shade / 100 * (1 - (o.lightBands === 8 ? Math.floor(diffuse * 7 + .5) / 7 : diffuse));
        if (o.lightBands !== 8) intensity = Math.floor(intensity * 5 + .5) / 5;
        const key = y * width + x, offset = key * 4;
        pixels[offset] = Math.floor((part.color & 255) * intensity + .5);
        pixels[offset + 1] = Math.floor((part.color >>> 8 & 255) * intensity + .5);
        pixels[offset + 2] = Math.floor((part.color >>> 16 & 255) * intensity + .5); pixels[offset + 3] = 255;
        depths[key] = t; ids[key] = index + 1;
      }
    }
  }
  if (o.outline) for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const key = y * width + x;
    if (ids[key] && (x === 0 || x === width - 1 || y === 0 || y === height - 1 || !ids[key - 1] || !ids[key + 1] || !ids[key - width] || !ids[key + width])) {
      pixels[key * 4] = 35; pixels[key * 4 + 1] = 29; pixels[key * 4 + 2] = 37;
    }
  }
  return output;
}

function expandProfiles(model){
 const parts=[];
 for(const p of model.scene.parts){
  if(p.visible===false)continue;
  if(p.operation&&!['Add','Subtract'].includes(p.operation)||p.operation==='Subtract'&&p.kind!=='Cube')throw Error('Unsupported Surface Creator CSG operation');
  if(!p.profile){parts.push(p);continue;}
  const mask=p.profile;if(mask.axis!=='Y'||!Number.isInteger(mask.width)||!Number.isInteger(mask.height)||mask.width<1||mask.width>64||mask.height<1||mask.height>64||mask.rows.length!==mask.height)throw Error('Invalid creature fin profile');
  const r=rotation(p.rx,p.ry,p.rz);
  for(let row=0;row<mask.height;row++){
   if(!new RegExp('^[01]{'+mask.width+'}$').test(mask.rows[row]))throw Error('Invalid creature profile row');
   for(let col=0;col<mask.width;){if(mask.rows[row][col]!=='1'){col++;continue;}const start=col;while(col<mask.width&&mask.rows[row][col]==='1')col++;
    const center=rotate(r,[(start+col)/2/mask.width*p.sx-p.sx/2,0,p.sz/2-(row+.5)/mask.height*p.sz]);
    parts.push({...p,profile:undefined,x:p.x+center[0],y:p.y+center[1],z:p.z+center[2],sx:(col-start)/mask.width*p.sx,sz:p.sz/mask.height});
   }
  }
 }
 return {...model,scene:{...model.scene,parts}};
}
export function compileSurfaceModel(model){if(model.scene.version===1){const legacy=compileLegacy(model);return {...legacy,legacy};}return compileV2(expandProfiles(model));}
export function renderSurfaceModel(compiled,angle,reuse){return compiled.legacy?renderLegacy(compiled.legacy,angle,reuse):renderV2(compiled,angle,reuse);}

/** Conservative analytic pixel bounds, using the same primitive projections as rasterization. */
export function surfaceRasterBounds(compiled,angle){
 const {model,camera,parts}=compiled,o=model.options;
 const group=rotation(o.rx+(o.axis==='X'?angle:0),o.ry+(o.axis==='Y'?angle:0),o.rz+(o.axis==='Z'?angle:0));
 let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
 for(const source of parts){
  const center=rotate(group,source.center),axes=source.rotation.map(axis=>rotate(group,axis)),sphere=source.part.kind==='Sphere';let ex=0,ey=0;
  for(let axis=0;axis<3;axis++){const x=dot(camera.u,axes[axis])*source.half[axis],y=dot(camera.v,axes[axis])*source.half[axis];ex+=sphere?x*x:Math.abs(x);ey+=sphere?y*y:Math.abs(y);}
  ex=(sphere?Math.sqrt(ex):ex)*o.scale;ey=(sphere?Math.sqrt(ey):ey)*o.scale;
  const x=o.x+o.scale*dot(camera.u,center),y=o.y+o.scale*dot(camera.v,center);
  left=Math.min(left,Math.floor(x-ex)-2);top=Math.min(top,Math.floor(y-ey)-2);right=Math.max(right,Math.ceil(x+ex)+2);bottom=Math.max(bottom,Math.ceil(y+ey)+2);
 }
 return {left:Math.max(0,left),top:Math.max(0,top),right:Math.min(model.width,right),bottom:Math.min(model.height,bottom)};
}
export function animateCreatureModel(model,phase){
 const wave=Math.sin(phase*Math.PI/2),names=new Map((model.scene.groups??[]).map(g=>[g.id,g.name]));
 const mammal=/whale|dolphin|orca|narwhal|moby/i.test(model.options.resultName??'');
 return {...model,scene:{...model.scene,parts:model.scene.parts.map(p=>{
  const group=names.get(p.group)??'',tail=/Tail|Fluke/i.test(group),wing=/Wings|Flippers/i.test(group)||mammal&&/Fins/i.test(group),limb=/Fins|Flippers|Arms|Tentacles|Suckers|Wings/i.test(group);
  if(!tail&&!limb)return p;
  const degrees=wave*(tail?8:5)*(wing?Math.sign(p.y):1),pivot=tail?-25:0;
  const parent=tail&&mammal?rotation(0,degrees,0):wing?rotation(degrees,0,0):rotation(0,0,degrees);
  const center=rotate(parent,[p.x-pivot,p.y,p.z]),r=rotation(p.rx,p.ry,p.rz).map(axis=>rotate(parent,axis));
  const ry=Math.asin(Math.max(-1,Math.min(1,-r[0][2]))),cos=Math.cos(ry);
  const rx=Math.abs(cos)>1e-8?Math.atan2(r[1][2],r[2][2]):0,rz=Math.abs(cos)>1e-8?Math.atan2(r[0][1],r[0][0]):Math.atan2(-r[1][0],r[1][1]);
  return {...p,x:pivot+center[0],y:center[1],z:center[2],rx:rx*180/Math.PI,ry:ry*180/Math.PI,rz:rz*180/Math.PI};
 })}};
}
