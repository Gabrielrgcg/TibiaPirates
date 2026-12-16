# Original Heavy Mortar

Gabriel's Surface Creator bundle `pirate-mortar-surface-p45-2026-11-03` supplies the launcher and matching cannonball. Editable JSON definitions and Aseprite files are preserved in `sources/`. The original seven embedded material textures are retained; no CipSoft or generated replacement image assets are used.

Import an optimized launcher with `node mods/tibia-pirates/naval/scripts/import-mortar.mjs --launcher <optimized.glb>`. The importer copies the self-contained GLB into this directory and records its SHA-256, byte length and triangle count. The runtime loads this copy when a launcher first becomes visible.

To refresh the original authoring files and rebuild the projectile, use the bundle root. This preserves the imported launcher.

`node mods/tibia-pirates/naval/scripts/import-mortar.mjs <bundle-root>`

The local, dependency-free convex mesh baker reuses the existing Three.js primitive/loft tessellation, applies the two group-scoped cylinder cuts with inward-facing caps, maps the original textures and exports separate bed and barrel-pivot meshes. Preview camera framing is not physical scale. Both launcher and ball use 81 source units per 1.1 m. The barrel pivot is source (0, 0, 41), resting elevation 78 degrees. The projectile is centered on its physical position.

P45 rasterization and perspective consume the same baked textured geometry. Runtime geometry is shared across instances, P45 images are bounded to 96, and inactive projectile instances are released. `provenance.json` records reproducible input/output SHA-256 hashes. `preview.png` is the supplied small original preview.
