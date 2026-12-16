# Arcade sea illustration, version 1

Created 2026-11-14 with the built-in imagegen edit tool, from the user's supplied 1340×564 Pirates gameplay
screenshot. This is generated illustration, not a packed or extracted sprite asset. The screenshot is a visual
edit target only and is not included in tracked assets. Existing original artwork remains unchanged.

## Final prompt

Use case: style-transfer
Asset type: lightweight wide Arcade game-card illustration for Tibia Pirates.
Input image 1 is the EDIT TARGET: the provided 1340x564 original game screenshot of a wooden pirate ship and crew at sea.
Primary request: edit only materials, lighting and atmospheric texture into beautiful realistic pixel art. Preserve the exact original wide composition, camera projection/perspective, horizon, ship/deck/mast/sail/cannon geometry, character count/positions/poses and distant ship position. Do not rotate, add, remove, redesign or rearrange objects. Keep the foreground ship entering from bottom/right and the sun above the distant ship at left.
Style: carefully clustered crisp pixels, rich but believable aged timber grain, weathered canvas, dark iron cannons, luminous turquoise ocean with natural pixelated wave glints and foamy highlights, subtle sea haze and soft golden sunlight. Warm deck highlights and cool ocean shadows, inviting adventurous atmosphere. Improve depth and clarity while remaining unmistakably a pixel-art game, not a photograph or smooth 3D render. Keep crew as original generic pirate figures, no franchise characters, emblems or extracted sprite copies.
Constraints: preserve original 1340x564 canvas/aspect, source perspective and internal geometry; texture/shading only, no silhouette cleanup. Keep original outermost image-boundary pixels unchanged. No text, logo, watermark, UI, border, extra creatures, new ships or new props. Avoid noisy microdetail and smooth airbrushed surfaces; readable as a small game-card image.

## Export recipe

Fit the generated intermediate to the original 1340×564 canvas with nearest-neighbour sampling. Restore the
original alpha and outermost boundary RGBA. The opaque source has no internal alpha holes or detached shapes;
its alpha boundary is the outside image edge. Export an ignored native PNG for review, then sample both the
source and painting to 670×282 with nearest-neighbour sampling. Reduce the painted interior to256colours with
Pillow FASTOCTREE and no dithering for a lightweight crisp-pixel card. Restore the compact source boundary, save
lossless WebP with Pillow (`lossless=True, method=6, exact=True`), decode and compare every pixel to the compact
painting. Check identical compact canvas, zero alpha differences and zero boundary RGBA differences against
the identically sampled source. No crop, perspective transform or transparency loss.

Native review PNG, source reference, executable recipe and validation report are under ignored
`build/arcade-art-20261114/`. The generated intermediate is preserved in the imagegen output directory.
Visually inspect the original camera, horizon, mast/deck alignment, crew placement and card crop; boundary
checks alone do not prove internal geometry. The game geometry and source asset files are unchanged.

## Full-resolution site background

The user subsequently approved the large generated image as the Pirates site background. The sibling
`pirates-sea-background-v1.webp` exports that selected1933×813intermediate directly at its original dimensions,
with Pillow WebP `quality=82, method=6`, without crop, palette reduction, redraw or resampling. It is247,838bytes.
This is a compressed presentation copy of the selected generated result; unlike the compact texture export,
it does not promise byte-identical alpha-boundary pixels to the original gameplay screenshot. The generated
PNG is preserved. Decoded dimensions, byte count and SHA-256 are in the ignored background-report.json.
