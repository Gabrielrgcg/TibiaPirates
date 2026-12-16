"""Build the private in-game Scarlet Reef Crab from the artist's GLB.

Requires numpy, fast-simplification and Pillow. The input is never overwritten.
"""
import argparse
import io
import json
import struct
from copy import deepcopy
from pathlib import Path

import fast_simplification
import numpy as np
from PIL import Image, ImageDraw

DEFAULT = Path(__file__).resolve().parents[1] / "web/assets/creatures"
DTYPES = {5126: "<f4", 5123: "<u2", 5125: "<u4", 5121: "u1"}
WIDTHS = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
# Budgets per anatomical piece, including features that move on their own bones.
BUDGETS = {
    "Ventral shell": 36, "Ochre underside": 24, "Domed scarlet carapace": 220,
    "Raised shell margin": 76, "carapace spine": 8, "Front apron": 32,
    "Apron ridge": 8, "eye stalk": 12, "black eye": 20, "eye catchlight": 8,
    "mouth feeler": 12, "socket": 12, "merus": 24, "knee": 12, "carpus": 16,
    "pointed foot": 16, "dark toe": 8, "claw upper arm": 24,
    "claw elbow knuckle": 16, "claw forearm": 24, "heavy claw palm": 76,
    "fixed pincer": 48, "movable pincer": 48, "dark claw tip": 12, "tooth": 6,
}
# Top projections into separate atlas rectangles. Other surfaces sample a palette swatch.
PATCHES = {"Domed scarlet carapace": (2, 2, 315, 251),
           "Left heavy claw palm": (324, 3, 507, 119),
           "Right heavy claw palm": (324, 131, 507, 247)}


def read_glb(path):
    raw = path.read_bytes()
    magic, version, length, size, kind = struct.unpack_from("<4sIIII", raw)
    if (magic, version, length, kind) != (b"glTF", 2, len(raw), 0x4E4F534A):
        raise ValueError("Expected a binary glTF 2.0 artist export")
    return json.loads(raw[20:20+size]), raw[28+size:]


def read_array(doc, binary, index):
    acc = doc["accessors"][index]
    view = doc["bufferViews"][acc["bufferView"]]
    if "sparse" in acc:
        raise ValueError("Unexpected sparse crab attribute")
    width = WIDTHS[acc["type"]]
    dtype = np.dtype(DTYPES[acc["componentType"]])
    return np.ndarray((acc["count"],width),dtype=dtype,buffer=binary,
                      offset=view.get("byteOffset",0)+acc.get("byteOffset",0),
                      strides=(view.get("byteStride",width*dtype.itemsize),dtype.itemsize))


class Output:
    def __init__(self):
        self.binary = bytearray()
        self.views = []
        self.accessors = []

    def view(self, data):
        self.binary.extend(bytes(-len(self.binary) % 4))
        self.views.append({"buffer": 0, "byteOffset": len(self.binary), "byteLength": len(data)})
        self.binary.extend(data)
        return len(self.views)-1

    def array(self, values, component, shape):
        values = np.asarray(values, dtype=DTYPES[component]).reshape(-1, WIDTHS[shape])
        self.accessors.append({"bufferView": self.view(values.tobytes()), "componentType": component,
                               "count": len(values), "type": shape, "min": values.min(0).tolist(),
                               "max": values.max(0).tolist()})
        return len(self.accessors)-1

    def write(self, path, doc):
        doc.update(bufferViews=self.views, accessors=self.accessors, buffers=[{"byteLength": len(self.binary)}])
        header = json.dumps(doc, separators=(",", ":")).encode()
        header += b" " * (-len(header) % 4)
        self.binary.extend(bytes(-len(self.binary) % 4))
        result = struct.pack("<4sIIII", b"glTF", 2, 28+len(header)+len(self.binary), len(header), 0x4E4F534A)
        path.write_bytes(result + header + struct.pack("<II", len(self.binary), 0x004E4942) + self.binary)


def simplify_part(points, faces, normals, target):
    # Weld the UV and normal seams before edge collapse. Each source piece is rigidly weighted.
    vertices, inverse = np.unique(points.round(6), axis=0, return_inverse=True)
    triangles = inverse.reshape(-1)[faces].astype(np.int32)
    triangles = triangles[(triangles[:, 0] != triangles[:, 1]) &
                          (triangles[:, 1] != triangles[:, 2]) & (triangles[:, 2] != triangles[:, 0])]
    # Collapse in local unit coordinates so a thin ridge or toe has the same
    # numerical precision as the shell, then return to the authored dimensions.
    extent = np.ptp(vertices,axis=0)
    normalized = (vertices-vertices.min(0))/np.where(extent>1e-9,extent,1)
    vertices, triangles = fast_simplification.simplify(normalized.astype(float), triangles, target_count=target)
    if not len(triangles):
        raise ValueError("An anatomical piece collapsed completely")
    # Keep extremities and attachment points at the authored extents.
    ext = np.ptp(vertices, axis=0)
    vertices = points.min(0)+(vertices-vertices.min(0))*np.ptp(points,axis=0)/np.where(ext>1e-9, ext, 1)
    distance = ((vertices[:, None, :] - points[None, :, :])**2).sum(axis=2)
    nearest = distance.argmin(axis=1)
    smooth = normals[nearest].copy()
    return vertices, triangles, smooth


def srgb(linear):
    return tuple(round(255*(12.92*c if c <= .0031308 else 1.055*c**(1/2.4)-.055)) for c in linear[:3])


def build(source, target):
    if source.resolve() == target.resolve():
        raise ValueError("Choose a separate output file")
    doc, binary = read_glb(source)
    read = lambda i: read_array(doc, binary, i)
    out = Output()
    nodes = doc["nodes"]
    mesh_nodes = {i for i,n in enumerate(nodes) if "mesh" in n}
    parents = {i for i,n in enumerate(nodes) if mesh_nodes.intersection(n.get("children", []))}
    if len(parents) != 1:
        raise ValueError("Expected a common parent for the skinned shell pieces")
    keep = [i for i in range(len(nodes)) if i not in mesh_nodes]
    remap = {old:new for new,old in enumerate(keep)}
    skeleton = doc["skins"][0]
    ibm = read(skeleton["inverseBindMatrices"])
    palette = [srgb(m["pbrMetallicRoughness"]["baseColorFactor"]) for m in doc["materials"]]
    atlas = Image.new("RGB", (512, 272))
    paint = ImageDraw.Draw(atlas)
    for idx, color in enumerate(palette):
        paint.rectangle((idx*10,256,idx*10+9,271),fill=color)
    attributes = {name:[] for name in ("POSITION","NORMAL","TEXCOORD_0","JOINTS_0","WEIGHTS_0")}
    indices, details, patches = [], [], {}
    count = 0
    for i in sorted(mesh_nodes):
        n = nodes[i]
        if any(k in n for k in ("matrix","translation","rotation","scale","children")):
            raise ValueError("Unexpected transform on a shell piece")
        skin = doc["skins"][n["skin"]]
        if skin["joints"] != skeleton["joints"] or not np.array_equal(read(skin["inverseBindMatrices"]),ibm):
            raise ValueError("Shell pieces need matching inverse bind poses")
        prim, = doc["meshes"][n["mesh"]]["primitives"]
        a = prim["attributes"]
        pts, normals = read(a["POSITION"]), read(a["NORMAL"])
        joints, weights = read(a["JOINTS_0"]), read(a["WEIGHTS_0"])
        name, mat = n["name"], prim["material"]
        if "granule" in name:
            patch = next((p for p in PATCHES if p.startswith(name.split()[0])), "Domed scarlet carapace")
            details.append((patch,pts.min(0),pts.max(0),palette[mat]))
            continue
        if not np.all(weights[:,0]==1) or np.any(weights[:,1:]) or np.any(joints[:,0]!=joints[0,0]):
            raise ValueError("Mixed skin weights on "+name)
        budget = next(v for k,v in BUDGETS.items() if k in name)
        vertices, faces, smooth = simplify_part(pts,read(prim["indices"]).reshape(-1,3),normals,budget)
        if name in PATCHES:
            lo,hi = pts.min(0)[[0,2]],pts.max(0)[[0,2]]
            x,y,r,b = PATCHES[name]
            paint.rectangle((x-1,y-1,r+1,b+1),fill=palette[mat])
            patches[name] = (lo,hi)
            uv = ((vertices[:,[0,2]]-lo)/(hi-lo)*[r-x,b-y]+[x+.5,y+.5])/atlas.size
        else:
            uv = np.tile([(mat*10+5)/atlas.width,264/atlas.height],(len(vertices),1))
        for key,values in zip(attributes,(vertices,smooth,uv,np.tile(joints[0],(len(vertices),1)),
                                         np.tile(weights[0],(len(vertices),1)))):
            attributes[key].append(values)
        indices.append(faces+count)
        count += len(vertices)
    for name,low,high,color in details:
        lo,hi = patches[name]
        x,y,r,b = PATCHES[name]
        bounds = np.stack([low[[0,2]],high[[0,2]]])
        uv = (np.clip((bounds-lo)/(hi-lo),0,1)*[r-x,b-y]+[x,y]).round().astype(int).flatten()
        paint.ellipse(tuple(uv),fill=color)
    png = io.BytesIO()
    atlas.save(png,format="PNG",optimize=True)
    image = out.view(png.getvalue())
    formats = [(5126,"VEC3"),(5126,"VEC3"),(5126,"VEC2"),(5123,"VEC4"),(5126,"VEC4")]
    attrs = {k:out.array(np.concatenate(v),*f) for (k,v),f in zip(attributes.items(),formats)}
    triangles = np.concatenate(indices)
    if len(triangles)>=2000:
        raise ValueError(f"Crab has {len(triangles)} triangles")
    mesh = {"name":"Scarlet Reef Crab","primitives":[{"attributes":attrs,"material":0,
            "indices":out.array(triangles,5123,"SCALAR"),"mode":4}]}
    retained = [deepcopy(nodes[i]) for i in keep]
    for n in retained:
        if "children" in n:
            n["children"]=[remap[i] for i in n["children"] if i in remap]
    retained[remap[parents.pop()]]["children"].append(len(retained))
    retained.append({"name":"Scarlet shell and limbs","mesh":0,"skin":0})
    clips = deepcopy(doc["animations"])
    copied = {}
    for clip in clips:
        for channel in clip["channels"]:
            channel["target"]["node"]=remap[channel["target"]["node"]]
        for sampler in clip["samplers"]:
            for field in ("input","output"):
                old=sampler[field]
                if old not in copied:
                    acc=doc["accessors"][old]
                    copied[old]=out.array(read(old),acc["componentType"],acc["type"])
                sampler[field]=copied[old]
    skin = {"joints":[remap[i] for i in skeleton["joints"]],"inverseBindMatrices":out.array(ibm,5126,"MAT4")}
    if "skeleton" in skeleton:
        skin["skeleton"]=remap[skeleton["skeleton"]]
    scenes=deepcopy(doc["scenes"])
    for scene in scenes:
        scene["nodes"]=[remap[i] for i in scene["nodes"]]
    out.write(target,{"asset":{"version":"2.0","generator":"Tibia Pirates crab game mesh"},
              "scene":doc.get("scene",0),"scenes":scenes,"nodes":retained,"meshes":[mesh],"skins":[skin],
              "animations":clips,"images":[{"mimeType":"image/png","bufferView":image}],
              "textures":[{"source":0}],"materials":[{"doubleSided":doc["materials"][0].get("doubleSided",False),"pbrMetallicRoughness":{"baseColorTexture":{"index":0},
              "metallicFactor":0,"roughnessFactor":1}}]})
    print(f"{len(triangles)} triangles, {count} vertices, one draw, {len(details)} baked granules, {target.stat().st_size:,} bytes")


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source",type=Path,nargs="?",default=DEFAULT/"Scarlet_Reef_Crab.glb")
    parser.add_argument("output",type=Path,nargs="?",default=DEFAULT/"Scarlet_Reef_Crab-game.glb")
    args=parser.parse_args()
    build(args.source,args.output)
