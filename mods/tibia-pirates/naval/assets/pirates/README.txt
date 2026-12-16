FIVE RIGGED PIRATES / SOURCE HUMANOID MOTIONS / NATIVE TIBIA P45

Cutthroat, Corsair, Buccaneer, Marauder and Quartermaster.

*-rigged.glb: five real glTF 2 skinned models with the supplied 24-bone humanoid
hierarchy, inverse bind matrices, normalized vertex weights, and embedded Walk,
Run and Jump clips. Every native primitive is rigidly bound to its anatomical
bone. Weapons follow their hands, hats follow the head, and coat tails follow
the hips. This articulated primitive rig does not simulate cloth.

Animation sources supplied by the user in Downloads:
  simple_humanoid_rigged.glb (bind rig)
  simple_humanoid_rigged Walking.glb
  simple_humanoid_rigged Running.glb
  simple_humanoid_jump.glb
Their 24 bones and clip identities agree with TibiaWeb's recorded pirate import.
source-provenance.json records exact filenames and SHA256 hashes. Original
downloads are unchanged. No original source character mesh/textures are copied.
The source rotation curves and vertical hip motion drive the new rigs. Horizontal
locomotion is removed for in-place sprites. Tiny exporter scale/translation noise
is ignored; target bone lengths stay fixed to each pirate's proportions.

Each model directory contains rig.json, its native scene and sampled bone
transforms in bake.json, and animation.json with timing and frame references.
clip-1 is Walk (13 frames), clip-2 Run (8), clip-3 Jump (23); clip-0 Reference
is one static frame of the revised symmetric model, not a supplied idle animation.
Frames are sampled at 12 FPS; GLBs retain the original animation key times.
Walk and Run are loops. Play Jump once in a game; the visual previews loop it.

Every sheet uses directions in rows: N, NE, E, SE, S, SW, W, NW. Time samples
run left to right. PNG cells are padded 128 x 128; artwork stays at its native
one-world-unit-per-pixel scale, with the exact original P45 camera and a true
one-pixel black outer outline. There is no raster scaling or per-frame fitting.
Moving poses naturally have different footprints; they are never shrunk to
match the reference rectangle. All forty reference facings match the revised editable Surface Creator models.
Prior model packs remain unchanged. New anatomy and clothing deliberately change
the old silhouettes; no pose is refitted to its old weapon-inclusive rectangle.

aseprite/: five self-contained RGB timelines, each with 360 frames and 32 tags:
Walk, Run, Jump and Reference, each across eight directions. They embed the full
source-frame snapshot and rig metadata. Their compact canvas crops one common
window across all clips/directions without resizing a single pixel. Open the
document, select its generated layer, then Surface Creator or Edit / Update
Result to use the existing animation preview. Raw GLBs can also be imported.
The GLB uses metres: .05 m per native pixel; render at 20 px/m for native scale.
The black outline is a raster post-process, not extra GLB shell geometry.

previews/: lossless WebP for each direction/clip, enlarged five-character
galleries, skeleton-overlay galleries and extra GIF viewing copies. Enlarged
previews use nearest-neighbor sampling; native PNGs remain the production pixels.

Validation: 1,800 native PNGs, binary transparency, unclipped extents, pure black
outer boundaries and sheet cells checked. Every Aseprite frame was reopened and
replayed from its saved snapshot with exact native pixels and original timing.
All 24 GLB joint transforms agree with the native bone poses for every sampled
motion frame, weights sum to one, bind matrices reproduce the undeformed meshes,
and original source hashes remain unchanged. validation.json contains the counts.

Rebuild in LigAseExtent (existing local runtime, no install required):
  powershell -File tools/improve-pirates.ps1
Files in source/ preserve the generator and test code. Previous static models
and the TibiaWeb checkout were not changed by this rigging/export workflow.

SYMMETRY AND OUTFIT REVISION
Five revised Surface Creator models, with the prior front/side design sheets as clothing references.
Cutthroat has a large round clothed pot belly, studded leather shoulders, brown lapels,
red cuffs, brass belt accents, gray knee reinforcements and dark boots.
Corsair has a green/gold hat with short feather, full purple-charcoal coat sleeves,
red/gold epaulettes, gold closures, red coat hem, gloves and two blades.
Buccaneer has a green short-sleeve shirt, cream neck cloth, diagonal leather strap,
voluminous red/cream striped breeches, wrist wraps and one flintlock.
Marauder has a red tied bandana, teal sleeveless shirt, gray hip panels, small back
fitting, brown trousers and boots, and a narrow hooked boarding pick.
Quartermaster has an ivory skull and exposed ribs, green open vest, turquoise
headband, red sash/breeches, skeletal hands/limbs, boot remnants and two blades.

Anatomy is mirrored about X=0 with equal paired limb dimensions and lengths.
Each hand contains a palm, four modeled fingers and an opposed thumb. These
small digits naturally merge into a few pixels in native P45 sprites. They are
hand-bound rigid geometry, with no additional finger animation bones.
The same 24-bone source Walk/Run/Jump animations remain embedded in every GLB.
Handed equipment, the diagonal strap and animated poses are intentionally asymmetric.

models/: editable native Surface Creator Aseprite recipes, eight P45 views each.
definitions/: reusable Surface Creator JSON. aseprite/: animated pixel timelines.
orthographic/: front and side geometry at a common 3x sampling scale.
previews/: enlarged review sheets, P45 comparison and animations.
design-references/: exact copies of the approved illustrated outfit sheets.
Native P45 exports retain one world unit per pixel and a one-pixel black border.
New neutral anatomy deliberately changes the prior skewed/action silhouettes;
weapon-inclusive old bounding rectangles are not used to stretch the bodies.
Previous packs, original sprite references and downloaded source GLBs are preserved.

Rebuild: powershell -File tools/improve-pirates.ps1
