# ArkBot contributor guide

## Product and boundaries

ArkBot turns interior photos and floor-plan images into editable Blender scenes, browser tours, conversational edits, public visits and HTML embeds. The audience is real estate and architecture professionals. Product UI, errors, progress messages and generated assistant replies stay in English. Preserve user-entered text, existing object IDs, storage keys and legacy identifiers.

Faithfulness, useful proportions, speed and generation cost matter more than decorative complexity. A single photo cannot establish unseen surfaces or surveyed dimensions. Label observed geometry, estimated scale and inferred closures honestly. A curated demo is not evidence of automatic reconstruction quality.

## Repository map

- `public/`: browser application, viewer, styles, assets and licensed vendored code. Never ship `public/preview/`.
- `src/worker.mjs`, `src/api.mjs`: API, account ownership, projects, billing, sharing and storage interface.
- `src/local-bucket.mjs`: single-process filesystem implementation of the object-storage interface.
- `server.mjs`: public Node host for the single-VPS Compose deployment. It must not expose dev-only Pro routes.
- `dev-server.mjs`: loopback preview, optional hosted API proxy, and owner-only Pro/chat routes. Keep it bound to loopback.
- `worker/run.mjs`: queue processor. Public Blender/MCP jobs run in the dedicated Linux processor container.
- `worker/astra-mcp.mjs`, `worker/mcp-job.mjs`, `worker/mcp-client.mjs`: model-authored Blender operations, scope review and MCP transport.
- `worker/reconstruction-quality.mjs`, `worker/visual-quality.mjs`: required structural, navigation, export and independent visual evidence.
- `worker/mcp-finalize.mjs`, `worker/delivery-finalizer.py`: fixed application-owned packaging, export, metadata and renders. Do not delegate delivery bookkeeping to the model.
- `worker/openai-client.mjs`, `worker/api-mcp-job.mjs`, `worker/funding.mjs`: API-backed MCP construction and explicit BYOK/platform funding.
- `worker/moge-cloud.mjs`, `worker/moge-mcp.mjs`: cloud depth guidance. Do not run neural depth models locally.
- `worker/scene-agent*.mjs`: conversational edits and their local routes.
- `worker/skills/photo-faithful-blender/SKILL.md`: read before photo-based modeling, material refinement or visual QA.
- `deploy/compose.self-host.yml`: the public self-hosted app, processor and HTTPS proxy.
- `runtime/`, `demo-source/`, `dist/`: ignored generated/private data. Never publish them.

## Run and validate

Requires Node 22+ and Blender 4.5+ for generation. The app has no production npm dependencies.

```sh
node dev-server.mjs --local
npm run test:release
npm run test:e2e
node build.mjs --exclude-public=/preview/
```

For a single-VPS deployment, follow `deploy/SELF-HOST.md`. Validate its compose file with `docker compose --env-file deploy/.env -f deploy/compose.self-host.yml config`. Do not start another local server or queue worker without checking existing services. Tests must stay offline and must not start billable generations.

## Pro, API and Blender contract

- Preserve all three explicit funding modes: local owner Pro, encrypted customer API key, and processor-side platform key. There is no automatic paid fallback.
- ChatGPT Pro authentication is strictly local to the owner's Codex session. Never expose or copy subscription credentials to the public app, worker container, or another user.
- Public API generations use the reviewed Blender MCP pipeline. Do not route them through the legacy structured-scene builder or bypass the Python scope review.
- Model-authored Python must stay within the current job and pass scope review. Preserve source, review records, hashes and output evidence.
- Use dedicated isolated Blender processes and the job-local runtime. Do not kill unrelated Blender/Node processes or start multiple queue workers for one filesystem-backed install.
- Pack Blender images, export one native scene, embed GLB textures and inspect a GLB reimport before delivery.

## Depth, views and efficiency

MoGe runs through cloud APIs only. It provides estimated camera-space geometry and field of view per photo; it does not register several photos into one coordinate system. Floor plans and generated auxiliary images must not enter photo-depth inference. Reject unsupported alignment instead of merging duplicated objects.

Use point clouds as geometric guidance for surfaces, extents, heights and contact. Keep estimated dimensions distinct from verified measurements. Reuse cloud inference by source hash and settings; resume acknowledged requests rather than repeating them. Keep keys out of source, logs and public artifacts. Do not claim cost or speed improvements without a matching-input benchmark.

## Viewer and product behavior

Public visits and embeds are read-only navigation and download experiences. Editing and saved conversational changes belong to the owner. Preserve materials, embedded textures, semantic groups, revision checks, sharing permissions and whole-scene undo. Desktop uses WASD/arrows and mobile uses touch.

The minimap stays inside the viewport's upper-left corner and tracks camera position/direction. The current GLB-derived floor plan is heuristic, not a surveyed architectural plan.

Landing-page examples must be distinct and show their actual original photos. Include source/license credits. Keep private study photos and generated files out of the public gallery.

## Open-source and deployment safety

The public repository must contain source and public documentation only. Exclude `.env` files, runtime/config data, customer photos, private scenes, backups, site-specific deployment IDs, private preview pages and one-off publication scripts. Audit both the source snapshot and its Git history before publishing. Keep third-party license notices intact.

Self-hosted and ArkBot Cloud deployments use the same application. Stripe secrets stay in the app; platform model keys stay in the processor. The filesystem-backed store assumes one app process and one host; do not claim horizontal scalability or database-backed transactions for it.

Before production release, validate signup/recovery, cross-account isolation, one attended generation and edit, private asset access, backups/restore, budget limits, desktop/mobile WebGL, share links and embeds. Passing code tests does not establish visual fidelity or live-service readiness.
