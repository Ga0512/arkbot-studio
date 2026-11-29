---
name: photo-faithful-blender
description: Refine editable Blender interiors and furniture against supplied photographs through Blender MCP, with matched cameras, close-up comparisons, portable PBR materials and multi-view checks.
---

# Photo-faithful Blender

Use the photograph as evidence for geometry, finishes and placement. Distinguish observed features from inferred hidden surfaces and estimated dimensions. A single photograph cannot establish exact unseen geometry or metric scale.

## Reference and geometry

Before editing, record the target's visible components, silhouette landmarks in normalized image coordinates, material regions, contacts and uncertainties. Use a crop of the actual reference for close comparison; generated alternative views are not additional evidence.

Preserve an existing scene and its reference camera unless the task specifically requires camera correction. Check framing before judging shapes. Refine the requested object in place, preserving unrelated geometry and transforms. Save a checkpoint before substantial changes.

When camera correction is authorized and the job supplies the pinned `ref2scene` helper, use its actual camera fitting functions and read its `docs/CAMERA.md`. Inspect the numbered line overlay before selecting architecture axes; upholstery, stair diagonals and wood grain are not interchangeable with orthogonal room edges. Label assumed height anchors and circular-table measurements. Compare residuals and parameter identifiability, not just fit RMS. Architectural lens shift and camera tilt are different hypotheses; a singular covariance does not establish certainty. Verify the fitted projection against Blender's `world_to_camera_view` before remodeling around it. Keep annotations, solver version, assumptions and residuals with the artifact. Browser metadata must carry the fitted focal length and principal point as well as camera pose.

Work from large shape to upholstery and construction details. A sofa requires reference-specific arm/back profiles, seat thickness, chaise length, cushion separation, feet and visible seams; a collection of uniformly rounded boxes is only a blockout. Subdivision does not compensate for incorrect proportions. Choose topology and modifiers that support the observed silhouette and close oblique views.

After a geometry pass, render the reference view and compare the target at the same pixel scale. Inspect separate close-ups of important parts, and at least two additional views to expose intersections, holes and flat cutouts. Write a short prioritized discrepancy list, fix the largest issue, and compare again. Keep successful versions instead of accumulating regressions. Report measured evidence only when the measurement was actually performed; do not invent similarity scores or assert a perfect match.

Fit the visible mesh contour or an object-mask render when checking silhouettes. Projected bounding-box corners include empty space around curved furniture and can produce a good numerical fit with visibly wrong proportions. Keep physical proportions constrained; an independent XY scale and fixed height can turn a coffee table into a tall narrow stand. Inspect contacts and construction from an oblique view after any fitted transform.

Review the complete frame even when the current task improves one object. Classify camera, layout, visible geometry, materials, lighting and photographic appearance separately, with concrete discrepancy/evidence pairs. Prioritize camera and structural mistakes before micro-detail. Improving a sofa does not establish that the surrounding architecture matches. Failed criteria and major visible mismatches remain a revision requirement; a valid exported file is not visual acceptance.

## Materials and light

Use real-world texture scale and distinguish base color, roughness, normal and geometry. Match the photograph's weave, palette and contrast; use supplied real PBR maps when suitable. Surface crops may guide repeatable albedo patterns after removing visible shading, but never project an entire photograph onto proxy geometry as the editable final material. Hidden surfaces require plausible continuation and an explicit uncertainty note.

Match the reference's light direction and tonal range. Tune one variable at a time. Preserve a reference-like neutral camera and focus unless the photograph shows shallow depth of field. Do not add dirt, distressed edges, clutter, blur or cinematic grading to conceal mismatched geometry or alter a clean property. Use metric bevels appropriate to the actual object rather than a universal width.

The job supplies scanned CC0 linen and oak veneer diffuse/normal/roughness maps. When their material matches the photograph, prefer those over synthetic periodic stripes or sine-wave grain. Fit world UV scale and grain direction to the actual modeled surface, with restrained board variation; do not stretch a whole wood tile independently across every narrow plank or force oak onto a different source finish. Inspect the tile and a source-camera draft before accepting the material.

For recurring pale or flat results, compare matching material regions in the photo and render: color in linear space, luminance spread and dark/light percentiles. Mean color alone can conceal lost weave, wood grain or contrast. Rectify a suitable photographed surface sample before deriving its albedo; check the tile and its repetition before applying it to the full object.

For browser delivery, use UVs and glTF-compatible image PBR inputs. Bake necessary Blender-only procedural detail into maps. Keep normal/roughness/metallic maps in Non-Color and albedo in sRGB. Preserve separate materials for regions the user will recolor. A Cycles render alone does not validate the browser result.

Cycles lights are not exported as the browser's lighting setup. Record source-positioned daylight in the native scene's `roomstageLighting.windows` extra: at most two entries with `position`, inward `normal`, `width` and `height`, expressed in Three.js Y-up coordinates. Use the actual modeled openings, not a generic room preset. The viewer also accepts `roomstageLighting.practicals`: at most eight low-power fixture accents with `position`, hex `color`, `intensity` greater than zero and at most 120, and `distance` between 0.1 and 12. Use only observed cabinet/pendant/ceiling fixtures. These unshadowed browser accents approximate local illumination; they are not a baked global-illumination solution. Verify that scene extras survive the final GLB and compare the actual browser response separately.

Inspect a proposed repeating albedo image itself before applying it. Mirroring a small photographed swatch can repeat lighting gradients or cross-shaped seams across the object. Use a suitable scanned PBR textile, calibrated to the source palette and scale, when removing those artifacts destroys the source weave. Compare file-backed sRGB textures after GLB round-trip; generated-image encoding can change colors during export on this installation.

If the exported textile becomes white while its albedo pixels remain unchanged, inspect the native/imported Principled inputs and the GLB's `KHR_materials_sheen` values before adjusting color. In this Blender 4.5.9 pipeline, native Sheen Weight 0.12 with white tint exported full white sheen and reimported at weight 1. Disabling sheen in both native fabric materials removed that parameter mismatch; confirm the rendered result rather than compensating with a darker texture.

## Application-owned delivery

When the caller enables the fixed Blender MCP finalizer, leave one marked native scene, its ReferenceCamera, compatible materials and semantic groups in memory. The application performs packing, active-scene GLB export, camera/bounds metadata, walking/neutral/final renders and reimport verification using fixed source over MCP. Do not reproduce that bookkeeping with model-authored Python or use a model turn to repair metadata. Draft comparisons remain the model's responsibility. The requirements below describe the delivered evidence; they are performed by the application when this mode is active. Standalone studies without that finalizer still own their explicit delivery steps.

## Delivery and verification

Inspect the exported GLB's actual meshes, editable groups, transforms, texture bindings and UVs. Check ground contacts, unwanted overlaps, normals, material assignment and visible texture scale. Keep semantic parent groups and their custom properties. When recentering a pivot, save child world matrices, update the dependency graph after moving the parent, restore child matrices, update again, and numerically verify preservation.

Reimport the GLB into a temporary Blender scene for a reference-camera render, inspect it, then restore the native scene. Record limitations of this check: browser lighting and rendering still require separate visual evaluation. Keep intermediate checkpoints and a comparison sheet with the source, before and after. End after a few focused correction rounds or the task's time budget; if differences remain, name them rather than relabeling the result photorealistic.

## This project's MCP execution

All modeling, texture processing, rendering and export run through the supplied Blender MCP tools. The model authors the actual scene code. Use `blender_view_render` with a job-local image filename to inspect reference crops, comparisons and export round-trip renders. The MCP execution namespace is fresh for every call: persist reusable helpers in a Blender text block, or explicitly define/import them again. Use Blender 4.5-compatible APIs. Respect the job's input/output scope; this skill grants no additional tools, services or permissions.

This Windows installation can deny access to the temporary subdirectories created by glTF's ORM encoder. If that occurs, use an existing job-local encoding directory for the temporary-directory context and restore the original tempfile class in a finally block. Preserve the native scene; do not change system permissions or delete unrelated directories to fix export.

## Research sources

Original project guidance informed by these publicly documented approaches, adapted for editable interiors and the existing Astra MCP bridge:

- [ref2scene camera calibration](https://github.com/starryark/ref2scene/blob/eed01e68529760a8db389d053c9df8744f5c17ba/docs/CAMERA.md): the MIT camera helper is vendored unmodified under `worker/vendor/ref2scene`; it is executed only when explicitly supplied to the job. Its image/3D generation adapters and example scene are not included.
- [reference-to-3d: multi-photo rooms](https://github.com/asimsinan/reference-to-3d/blob/main/references/multi-photo-room.md): camera fitting, per-object references, comparison from walking viewpoints.
- [blender-hyperrealism](https://github.com/Bartindigital/blender-hyperrealism-skill): reference discipline, physically grounded surface and lighting review.
- [blender-asset-qa](https://github.com/EL4CTEO/blender-skills/blob/main/skills/blender-asset-qa/SKILL.md): complementary structural and multi-view inspection.
