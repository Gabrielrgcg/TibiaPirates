# Kraken tentacles / Surface Creator / Tibia P45

Three original, rotatable, articulated tentacle models: **Spiral crown**, **Serpent rise**, and **Hooked lash**. Body purple `#633e77` and sucker pink `#cc8294` match the existing Kraken. The reference supplied by the user informed the curled silhouettes and twin sucker rows; no reference pixels, watermark, textures, or third-party model geometry are included.

Each model consists of 108 editable Surface Creator spheres in 28 named segment groups. A planted root, equal-length articulated chain, tapered muscles, inner ribbon, and paired sucker rims/wells remain three-dimensional through arbitrary Z rotation. The rendered camera is always **Tibia oblique (P45)**. Local **+X** is the strike direction and **+Z** points up. Canvas: 384 x 384; shared pivot: (192, 192); shared model scale: 0.77. Scale is consistent across models, poses and directions.

## Animations and preview

- **Idle**: 2.4-second looping, traveling curl/rattle. The root remains planted and bone lengths stay fixed. Rattle strength 0–2 is adjustable in the viewer.
- **Attack**: 1.8-second non-looping anticipation, rapid forward/down snap, water contact at **1.08 seconds**, brief contact hold, and recovery. The complete articulated pose can aim through continuous headings rather than eight fixed frames. The sampled native timeline includes a final recovered frame held for one frame interval.
- **Art entrance preview**: tentacles first; warning strike after 2.8 seconds; Kraken body starts appearing at 5.2 seconds. This illustrative timeline is separate from gameplay. `npm run fishing:kraken` uses the actual shared encounter constants: four-second darkening, six-second arm cadence, 1.8-second warning and two-second rise after all three arms are defeated. See [the fishing guide](../../README.md#kraken-encounter).

Start `npm run fishing:tentacles` from the repository root and open its printed URL. Idle, Snap attack and Tentacles → Kraken select the clips. Click water or use the direction slider to aim; use All three for silhouette comparison. Scrub while paused to inspect the exact impact pose. The preview adds water rings and spray at the contact positions.

## Edit and reuse

1. Open `native/<variant>-editable.aseprite` from the exported pack. Select the generated layer and open **P45 > Surface Creator**. Its embedded normal Surface Creator recipe is verified by regeneration after reopening.
2. Edit the bind model's parts, dimensions, colors and placement, retaining the `bone:0` through `bone:27` group IDs. Save a JSON copy through Surface Creator's model library. Select the same variant in the animator and choose **Load edited Surface model** to preview its deformation. Extra parts are allowed within the 128-part Surface Creator limit when assigned to an existing bone group.
3. **Export Surface Creator pose** saves a plain library-compatible static recipe of the selected animated pose and heading. Place it in your Surface Creator personal model library to open it under **Start > My models**. Sampled attack poses are snapshots; use the editable bind model for edits intended to deform through the whole animation.
4. **Export model & animation rig** retains the bind recipe, bone data, and current preview settings. `poseTentacle(model, {clip, time, rattle})` in `src/tentacle-animation.mjs` returns the posed Surface scene without changing the source. Render any heading with the normal Surface renderer. For playback, synchronize the splash to `TENTACLE_CLIPS.attack.impact`.

Native animation files are baked timelines with rig/source metadata under `sprite.properties.kraken_tentacle`; their cels can be painted independently. Surface Creator edits the separate source file; rebuild the animated timelines after geometry edits. The animator and generated pose tracks are the deformation tool, rather than Surface Creator's existing rigid turntable or tree-wind animation.

## Rebuild and validate

- `npm run fishing:build-tentacles`: regenerates the portable models, manifest, and sampled pose tracks from the original primitive authoring function. No native dependency is needed.
- Set **SURFACE_CREATOR_ROOT** to your existing LigAseExtent checkout and **ASEPRITE** to its existing Aseprite executable (or leave ASEPRITE unset if `aseprite` is on PATH). Run `npm run fishing:build-tentacles -- --native`. It reads Surface Creator's actual renderer/workflow without modifying that checkout or personal libraries. The native export has a six-minute timeout and retains stdout/stderr logs.
- `py mods/tibia-pirates/fishing/scripts/present-kraken-tentacles.py`: with Pillow installed, creates GIF previews, a common-scale lineup and the downloadable pack from the verified native frames. Fonts are optional and fall back cleanly.
- `node --test mods/tibia-pirates/fishing/test/kraken-tentacle.test.mjs`: palette, rig, planted root, idle loop, attack/contact/recovery, source preservation and arbitrary-heading rendering.
- `npm run test:fishing`: all fishing regressions. The repository's root test glob also includes this suite, so `bash scripts/test-all` runs it.

Generated native files, frames, pose tracks, validation reports and the ZIP live under the ignored `build/kraken-tentacles/` folder. Portable recipes remain here under version control. All rendering is local; there is no paid API use, service deployment, new gameplay flag, migration, or reward path.
