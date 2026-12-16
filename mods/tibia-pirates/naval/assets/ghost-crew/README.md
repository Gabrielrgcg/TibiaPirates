# Ghost-ship enemy crew

Original Surface Creator models and rigs from the approved ghost crew, using the existing player's Walk, Run and Jump animation curves. `prompts.json` contains the exact original image-generation prompts. Reference images and franchise artwork are not included.

`provenance.json` records the original player reference height (2.250000095 model metres), reference SHA-256, each enemy's uniform scale, neutral height, bone count and exported GLB hash. Captain Veyr is 1.2 times this reference, Rask 1.6 and Brakka 2. Nix and Sile retain their approved sizes. `models/` contains scaled editable Surface Creator scenes with native rigs. GLBs include all three motion clips and creature appendages.

Rebuild from the approved local player-motion pack:

```sh
node mods/tibia-pirates/naval/scripts/import-ghost-crew.mjs output/surface-creator/ghost-ship-crew-player-style
```

The importer scales geometry, pivots, inverse bind translations and animation translations together. Rotation curves and timing remain unchanged. Original material swatches are packed into shared nearest-neighbor color/emissive atlases for one skinned draw per creature. No external dependency or paid service is used.

AI-only Ship Wars crews use these appearances automatically. Human-controlled crews retain regular pirate helpers. Combat roles and hero statistics remain unchanged; authoritative projectile hit volumes scale with each creature. They are not selectable player heroes. Fishing allies remain ordinary pirates.

Ship Wars uses a fixed 192x192 padded raster with foot (96,96), the existing 20 pixels/model metre and 12 FPS black-outline renderer. Padding accommodates Brakka and ragdoll rotations without resizing poses. Fishing retains its 128x128 default. The shared perspective compositor reads the selected raster dimensions and preserves per-pixel model depth.

Install the scaled native authoring scenes with `scripts/install-ghost-models.mjs <personal-model-directory>`; it backs up each previous model before replacing it. Earlier baked animation-library entries remain versioned exports of the previous sizes; the current game GLBs and editable scenes in this directory are authoritative for the new sizes.
