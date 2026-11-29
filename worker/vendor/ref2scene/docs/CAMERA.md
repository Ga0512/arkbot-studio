# Camera

## Model

World: metres, Z up, floor at z = 0, the camera at (0, 0, h), the room's long axis along +Y.
A pinhole with focal length f (px), principal point (cx, cy), height h, and yaw/pitch/roll.

- **level** (chosen automatically when the vertical lines are parallel in the image, within 0.6°):
  pitch = roll = 0 and the framing comes from lens shift. This is the perspective-corrected
  architectural photograph, the lobby's case. A rotated camera would make verticals at the image
  borders lean by ~1.6° there, which the photo rules out ([research 04](research/04_camera_and_agent_blender.md) §A0.1).
- **free**: principal point at the image centre, pitch and roll fitted.

Blender conversion (verified in Blender 5.2: the build stage re-projects the anchors with
Blender's own camera and requires < 0.5 px; it measured 0.011 px):
`lens = f·36/max(W,H)`, `shift_x = (W/2 − cx)/max(W,H)`, `shift_y = (cy − H/2)/max(W,H)`,
rotation `(90° + pitch, roll, −yaw)`.

## Landmarks (`03_project/landmarks.json`)

| Kind | What you mark | What it fixes |
|---|---|---|
| `lines.y` | segments along the room's depth (floor joints, ceiling edges, counter edges, tracks) | the vanishing point → principal point / yaw |
| `lines.z` | verticals (mullions, door frames, table legs) | level vs free; pitch, roll |
| `lines.x` | segments across the room | yaw (dropped if not significant, see below) |
| `heights` | a floor contact pixel and the pixel of the top of something of known (assumed) height | camera height h — **the scale anchor** |
| `circles` | a horizontal circle's ellipse: centre, semi-axes a (horizontal) and b (vertical) | focal length: for a level camera b/a = (v_c − v_h)/f, no size needed |
| `floor_rows` | consecutive floor joints along an axis with a known spacing | f·h |
| `points` | pixels with known world coordinates (e.g. located in another photo) | everything; multi-photo registration |

Find segments with `r2s lines` (OpenCV LSD, grouped by RANSAC into depth / vertical / across
families) and cite them by id after looking at the numbered drawing: detectors also find booth
roof edges and wood grain that happen to point at the vanishing point.

Measure small things from intensity profiles, not by eye. The ellipse minor axis b is only 6–11 px
on the lobby's tables; 1 px moves f by 10–17%.

## What the fit reports

`camera.json` per reference: f, cx, cy, h, yaw/pitch/roll **with standard deviations** (from the
Jacobian), the Blender camera, RMS and max residual per landmark group, the five worst
landmarks, the assumptions that fixed the scale, and `04_renders/compare/camera_overlay_<ref>.png`
(floor grid, horizon, vanishing point, anchors).

Gates: RMS ≤ 2 px (fail > 5), worst ≤ 6 px (fail > 15), focal σ/f ≤ 3% (fail > 10%), plausible
lens and height (warnings).

**Parsimony.** In a one-point photo, yaw and horizontal lens shift trade off almost perfectly. If
the fitted yaw is within 2σ of zero, it is fixed at zero and the fit repeated (the lobby: yaw 1.75 ±
1.17° → 0, which moved the vanishing point from cx 683 ± 36 to 629.5 ± 2 px).

## Lobby result

| | `r2s camera` | hand fit (Oct 26) |
|---|---|---|
| focal | 1746 ± 111 px (40.94 mm) | 1725 px (40.46 mm) |
| height | 1.400 ± 0.009 m | 1.39 m |
| vanishing point | (629.5, 399.8) | (620, 403) |
| RMS / worst | 1.04 / 6.41 px (floor joint #216, flagged) | — |

Both rest on the same assumption: the café table is 0.74 m. Both table anchors agree on h to 1 mm.
Focal length is the weak parameter (±6%): the two ellipses give 1670 and 1815 px. A third cue would
tighten it: tile diagonals, a known width across the room, or a learned estimate (GeoCalib,
MoGe-2, Depth Pro; [research 04](research/04_camera_and_agent_blender.md) §A4–A5) as a cross-check.

## Several photos

Fit each photo on its own. Then register the others to the first through shared floor points:
locate them in photo 1 (`scene_kit.floor_point` or the camera's floor mapping), and give them to
photo 2 as `points` with those xyz. The solver then fits photo 2's pose against the same world.
The research's recommended procedure ([research 04](research/04_camera_and_agent_blender.md) §A9) is
a 2-D Procrustes fit (x, y, yaw) on ≥4 shared floor points, with residual and inter-point-distance
gates, cross-checked with MapAnything. Implemented as `points`; not yet exercised on a real second
photo.

## Scale

Metric scale always comes from an assumption. Record its basis next to it (`"basis": "assumed
typical café table"`). One real measurement (a door height, a tile, a table) beats every estimator.
