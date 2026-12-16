# Rope pattern projection

Original source-authored hemp braid tiles: fine **8×4**, medium **8×6**, thick **8×8** pixels. No extracted artwork or copied extension code. Edit the palette/rows in `src/rope-pattern.mjs`, then run from the repository root:

```sh
node mods/tibia-pirates/fishing/scripts/export-rope-patterns.mjs
```

The guide-distance / transverse-normal mapping follows the Pattern Projection concept in LigAseExtent. The existing curved net lines remain the guide: fine mesh strands, medium float/weighted borders and thick hauling ropes. Arc distance continues through each strand's knots, so the pattern does not restart at every segment. Repeat lengths are 0.32 / 0.48 / 0.64 m; physical widths are 0.035 / 0.075 / 0.14 m.

P45 repeats each tile through a cached CanvasPattern with a minimum readable screen width. Perspective uses camera-facing ribbons, nearest sampling, existing depth occlusion/water fade and tension tinting. A lazy, reusable 660-segment mesh covers all five nets with 102,960 bytes of typed buffers mirrored on the GPU, plus one 768-byte 8×24 RGBA atlas. No per-link objects, physics joints, network fields, external image loads or new dependencies. Leaving the renderer disposes its resources. The PNGs are native-size exports of the shared runtime pixel recipe, not separately loaded textures.
