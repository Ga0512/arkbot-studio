# Trusted scene builder

`scene-builder.py` is fixed application code. The model supplies only JSON conforming to `scene-schema.mjs`; the Node worker must call `validateScene` before dispatch. Never interpolate model text as Python. Never derive `JOB_DIR` from a model field.

## Invocation

The trusted caller provides globals:

```python
JOB_DIR = '/absolute/path/to/an/existing/worker-owned/job'
MODE = 'build'  # default; alternatively 'render'
```

Execute the unchanged builder source in Blender, or use `runpy.run_path` from a trusted local bootstrap with these globals. `JOB_DIR/spec.json` is the only input file read by the builder. `JOB_DIR` must already exist and be absolute; filesystem roots and symlinked output files are rejected. The caller remains responsible for restricting job directories to its own jobs root.

`MODE='build'` clears scene objects, builds geometry, and writes:

- `model.glb`: meshes, groups, explicit material colors, UVs, extras and `ReferenceCamera`; no lights.
- `scene.blend`: editable scene, camera and preview lighting.
- `scene-meta.json`: Three.js bounds/camera, `editableGroups` array, `editableCount`, material factors, notes and output names.

`MODE='render'` renders the **current scene** to `preview.png`. It does not load a file or rebuild. Settings: 800×533, Cycles CPU, 16 samples, denoising, 8 threads. A worker starting another Blender instance should load the trusted `scene.blend` before rendering. The intended MCP flow is build followed by render in the same Blender instance.

## Geometry contract

- SceneSpec is Three.js Y-up. Conversion is `(x,y,z) -> (x,-z,y)` for Blender.
- `objects.position` is the center of the object's requested bounding box.
- `objects.size = [width, height, depth]`.
- Local front is Three.js **+Z**, equivalent to Blender **-Y**. The sofa/chair back and bed headboard are toward local -Z in Three.js.
- `objects.rotation` is radians around Three.js +Y, converted to Blender +Z.
- `camera.fov` is the **vertical** field of view in degrees.
- Room polygons and wall endpoints are `[x,z]` on the horizontal plane. Room floors are at Y=0. Floor and ceiling slabs are generated from each polygon. Explicit walls come only from `walls`; room outlines do not automatically create additional walls.
- Opening `offset` is the distance from wall `start` to the **left edge** of the opening along `start -> end`. `bottom` is height above floor. Openings are clipped to wall extents; overlaps are subtracted as a union. Door/window holes remain open, without invented door leaves or glazing.
- Floor roots use room IDs. Ceiling roots use `roomId + '__ceiling'`. Wall and furniture roots retain their input IDs. Reserve the `__ceiling` suffix to avoid collisions.
- Every group includes `editable`, `label`, `kind`, and an estimated-measurement note. Furniture adds `objectType`.
- `seats` controls sofa seat count and cabinet door count. `pillows` produces individually colored cushion meshes. `round`/`rounded` selects elliptical table/rug tops and softer edge radii; straight sofa arms remain architectural rather than capsule-shaped.

Materials use sRGB-to-linear Principled Base Color values, roughness and `surfaceRole`. Fixed, deterministic grayscale fabric, wood, stone and plaster textures add surface detail. These textures are illustrative, not extracted from photographs. After export, explicit GLB color factors are restored because Blender can omit tint multipliers from texture graphs. There are no network calls, external images, evaluated JSON expressions or JSON-controlled filenames.

## Verified fixture

Run Blender in background with `--python worker/fixtures/test-builder.py`. It creates `fixtures/testspec.json`, builds/renders under `fixtures/builder-output`, and writes `validation.json`.

Checks cover all 11 supported furniture types, camera conversion/name, editable group extras, the rear window opening, exported UVs and distinct explicit pillow color factors. The synthetic preview is a functional test scene, not a photo-reconstruction portfolio example.
