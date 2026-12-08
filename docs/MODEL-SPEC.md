# Model requirements

A model that arrives in the wrong shape costs a day; a model that arrives with a bad face
costs the whole picture. This is the short list a `.glb` has to satisfy before it goes into
`packages/client/public/models/`, and the check that answers the question mechanically:

```
node tools/check-model.mjs packages/client/public/models/your-model.glb
```

## What the game does with the file

Understanding this explains every requirement below.

1. **One fetch, once.** The file is loaded the first time something needs it, merged, and
   cached for the session. Nothing is streamed, nothing is animated.
2. **Every mesh is merged into one geometry**, in world space, keeping only `position`,
   `color` and `normal`. UVs, tangents, skin weights and morph targets are dropped.
3. **The material is replaced** with a `MeshLambertMaterial` that reads vertex colours. The
   file's own PBR settings, textures, emissive and transparency do not survive.
4. **The model is drawn as an `InstancedMesh`**: one geometry, many copies. It is not a
   scene graph, an armature or a shader.
5. **Degenerate and non-finite triangles are dropped** at load (`sanitiseGeometry` in
   `render/model.ts`). This is a safety net, not a licence: a repaired model is a model
   that lost faces.

## Hard requirements

A file that breaks any of these is either rejected (no model at all) or quietly wrong.

- **One self-contained `.glb`.** No `.gltf` + `.bin` pairs, no external textures, no
  `buffers[].uri`, no images. One file, one download.
- **No textures.** The pipeline has no UV reader. Colour has to be in the vertices
  (`COLOR_0`) or in a single material colour.
- **No required extensions.** No Draco, no KTX2/Basis, no meshopt: no decoder is
  registered, and `parseAsync` throws. Compressed files need a decoder added first — ask.
- **No NaN anywhere**, no zero-area triangles, no two vertices of a face in the same place.
  This is the defect that blacked out a screen: a degenerate face has no plane, its normal
  is `0/0`, and a NaN normal in the glow pass is not a wrong pixel but a wrong frame.
- **Non-zero extent on all three axes.** A zero-thickness bounding box cannot be fitted and
  disappears under the camera.

## Orientation and origin

- **Buildings, docks, towers, rocket bases** — standing on `y = 0`, centred on `x` and `z`.
  Yaw is free: nothing in the game depends on which way a castle faces.
- **Ships** — long axis on **`+x`**, **bow towards `+x`**, **waterline at `y = 0`**, keel
  below zero, centred on `x` and `z`. The scene drops a ship straight onto the sea plane, so
  a model authored with its origin at the hull's centre floats half a hull too high.
- **Scale is free.** The game fits by bounding box: buildings to one unit tall and 0.66 of a
  cell across, ships to 1.4 cells of length. Keep the proportions truthful and the fit will
  look right; squeeze the model in an editor and the fit will keep the squeeze.

## Budgets

These come from the models that ship today — the castles (146 KB / 1 545 triangles) and the
white ship (133 KB / 3 281 triangles, 153 meshes) — so the references pass cleanly.

- **≤ 500 KB** per file (warning above 200 KB) — it is loaded once, but a phone pays for it
- **≤ 8 000 triangles** (warning above 3 000) — it is drawn once per instance on the board
- **≤ 32 meshes** and **≤ 8 material colours** — they merge anyway, but a file with forty
  parts is usually a file that was never simplified

## Colours

- **Vertex colours are the good case.** Three to eight distinct tones read best at cell
  scale; more than that turns to noise from the default camera.
- **A single material colour is acceptable** and costs detail: every face of that mesh comes
  out flat.
- **Bake the tones you want**, not PBR values: `metalness`, `roughness`, `emissive`,
  `opacity` and `alphaMode` are all ignored when the material is replaced. A glass window
  becomes an opaque pane.
- **Two fleets, two files** where the sides must differ: the game caches geometry per side,
  so a white hull and a black hull are two models, not one tinted twice.

## Naming and wiring

- Path: `packages/client/public/models/<role>.glb` or `<role>-<variant>.glb`, lowercase.
  The shipped white ship is `ship-white.glb`; a file authored along the wrong axis is
  turned in its fit function (`normalizeWhiteShip` does a quarter turn), not in the editor.
- A constant in `render/model.ts` (`SHIP_WHITE_MODEL_URL`, `BUILDING_MODEL_URL`), loaded
  with `loadRawModel` and then fitted — `normalizeToUnitBox` for buildings, a length fit for
  ships.
- **Every model is optional.** Whatever is loaded must have a procedural fallback, so a
  missing or broken file costs detail and never a unit.

## Checking a model

```
node tools/check-model.mjs path/to/model.glb      # or several at once
npm run model:check -- path/to/model.glb
```

It prints one line per check — bytes, triangles, meshes, normals, colours, NaN, orientation,
bounding box — and exits non-zero on a hard failure. Run it before sending the file; it
reports exactly what the browser will see.

## The failure modes, and what they look like on screen

- **Degenerate faces** — the whole board goes black, nothing in the console (see above).
- **No normals** — they are computed, which is correct for flat art and shows facets on
  smooth curves.
- **Long axis on `z`** — the ship sails sideways.
- **Origin at the hull's centre** — the ship floats half out of the water.
- **Geometry below `y = 0` for a building** — it sinks into the ground.
- **Textures** — one flat colour per mesh, and a puzzled author.
- **Mirrored or negative-scaled** — normals point inward: the model is lit from inside and
  reads as a hole.
