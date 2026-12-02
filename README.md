# ArkBot

ArkBot turns interior photos and floor plans into interactive, editable 3D rooms for real estate and architecture. This repository contains the full application and Blender/MCP processor. Run it on your own VPS or use the separately operated ArkBot Cloud service.

## Product demo

[![Watch the Harvey Specter penthouse walkthrough](demo/harvey-penthouse-poster.jpg)](demo/harvey-penthouse.mp4)

[Watch the 51-second walkthrough](demo/harvey-penthouse.mp4) to see the 3D tour, floor plan, minimap and editable scene. This is a curated showcase scene, not a claim that a single photo can recover unseen parts of a property.

## Run your own instance

The simplest supported deployment is one Linux VPS with Docker Compose. It starts the web app, an isolated Blender processor, and Caddy for HTTPS. Project metadata, uploaded images, and generated files persist in a Docker volume. Google/email sign-in uses your own Supabase Auth project. Billing is optional; BYOK works without ArkBot Cloud credentials.

Start with [the self-host guide](deploy/SELF-HOST.md) and copy [`deploy/.env.example`](deploy/.env.example) to `deploy/.env`. The full feature split is documented in [deployment modes](docs/DEPLOYMENT-MODES.md). This first self-host deployment is intentionally single-instance: it uses a filesystem-backed object store and does not support multiple app replicas.

```sh
docker compose --env-file deploy/.env -f deploy/compose.self-host.yml up -d --build
```

The application is licensed under [GNU AGPL v3.0](LICENSE). Third-party components keep their own licenses; see [third-party notices](THIRD_PARTY_NOTICES.md). See the deployment guide before putting a public instance online. Keep `.env`, generated scenes, user uploads, and runtime job data private.

---

## Managed accounts

Google and email/password login, signup, recovery and reset use the official Supabase SDK with PKCE and server-verified ownership. Configure the provider and real project using [deploy/AUTH.md](deploy/AUTH.md). Until that setup is complete, the existing native Sites account flow stays compatible; disconnected managed-auth forms are explicitly unavailable. Local Pro remains independent. Project records and files remain in the existing R2 storage, with no automatic PostgreSQL migration. Real Google/email delivery and cross-browser recovery still need attended validation.

## Generation connections

New photo and floor-plan reconstructions use GPT-6 Astra at high effort through the reviewed Blender MCP workflow in all three modes:

- **Local Pro:** the owner's existing Codex ChatGPT Pro connector. No API key or paid API fallback. The default local `/new` entry remains Pro; the public `/pro` link explicitly opens that computer's connector.
- **Your API key:** `/new?mode=api` uses the user's OpenAI key, encrypted for the processor. No subscription credentials are used. The key is removed from the hosted job at completion/failure/lease expiry.
- **ArkBot:** `/new?mode=platform` does not ask the visitor for a key. The processor uses `ARKBOT_OPENAI_API_KEY`, with a positive `ARKBOT_PLATFORM_DAILY_LIMIT`. With no key or a zero/missing limit this mode stays unavailable, with no fallback. Generations and public AI edit attempts share the daily beta allowance.

The public chooser shows all three choices. A saved Pro preference never silently redirects a new public visitor to localhost. Explicit API/platform query parameters also work on the local site for operator testing. Existing structured-scene jobs and saved projects remain compatible; new UI submissions select Blender MCP.

Owner AI chat also supports the API modes through a private, leased server queue. It sends the actual current GLB snapshot, catalog and revision fingerprint. BYOK edits request a key again rather than retaining the generation key; ArkBot-funded edits use the processor key and allowance. Shared visits/embeds cannot queue AI edits. Saving an applied edit still creates an immutable owner-only geometry revision before updating the shared model.

## Dedicated public processor

The hosted Worker serves the site, queues and files; Blender runs in a separate Linux processor. It is not executable inside the website's Cloudflare/Vercel request runtime. Personal Pro workers do not advertise public API execution by default.

`Dockerfile.worker` prepares Node 22, Blender 4.5.9, the tested upstream MCP addon and ordinary image/numerical dependencies. It installs **no local depth/pose model**. MoGe inference remains in the cloud. Its free demonstration endpoint has quotas and no production availability guarantee; a refused depth request fails before the Astra construction turn, and no paid depth fallback is attempted.

```sh
docker build -f Dockerfile.worker -t arkbot-worker .
docker volume create arkbot-runtime
docker run -d --name arkbot-worker --restart unless-stopped \
  --cpus=8 --memory=8g \
  --env-file /private/path/worker.env \
  -v arkbot-runtime:/app/runtime arkbot-worker
```

Use `deploy/worker.env.example` as a template. `ARKBOT_WORKER_TOKEN` must match the existing site's `WORKER_TOKEN`; never place it or the OpenAI key in frontend files, Git, image build arguments or published source. The persistent runtime volume preserves the processor RSA key, so queued encrypted BYOK requests survive restarts. The processor makes outbound HTTPS requests; no public inbound Blender port is needed. Run only one queue processor for this prototype.

The container opts into `ARKBOT_PUBLIC_API=1` and `ARKBOT_BLENDER_ISOLATION=1`. Each Blender job runs as a distinct unprivileged Linux UID with a private job directory, no inherited provider/cloud credentials, and a job-local home. The Node control process retains the API/queue credentials. This process/filesystem isolation complements scope review; it does not claim a complete network sandbox. Do not mount personal files, Codex credentials or the Docker socket into the processor. Local Pro does not require this Linux container.

The container setup must be built and exercised on the chosen server before calling the public processor validated. A server and platform key are not provisioned by adding these files. Deploy the matching website source before enabling public API traffic; the worker tolerates an older website without the new edit queue during rollout.

Offline checks for these connections: `node worker/openai-client.test.mjs`, `node worker/blender-process.test.mjs`, `node worker/agent-worker.test.mjs`, `node funding.test.mjs`, and `node agent-api.test.mjs`.

ArkBot is the product and assistant name. The expressive minimal mascot is integrated into the landing page, creation and job status screens, and the local agent chat. Its thinking/building/outcome states reflect real request progress; idle and typing gaze are decorative. Existing storage keys and Blender custom properties retain their original identifiers so saved projects, edits, conversations and embeds remain compatible.

The product language is English throughout the public site and local Pro test: navigation, editor, minimap, sharing and embeds, validation, generation progress, errors and future AI replies. US English metadata and number/date formatting are used. Display aliases translate legacy system labels and curated example titles without changing saved object IDs, palette IDs, user project names or conversation history. `node english.test.mjs` checks the language contract and compatibility paths.

Editable Blender interiors for property presentations. Photos and floor-plan images are interpreted into an approximate mesh; unobserved dimensions and shapes cannot be guaranteed. This prototype is not a measured architectural survey.

## Run

Node 22+ and Blender 4.5+. No npm install is required. Run `npm test`, then `node build.mjs`. `node dev-server.mjs --local` starts an entirely local preview at http://127.0.0.1:3004.

`runtime/config.json` is generated on first local start. It contains `siteUrl`, `workerToken` and `ownerTestToken`; keep it private. Hosting needs matching secret environment variables `WORKER_TOKEN` and `OWNER_TEST_TOKEN`, plus the `BUCKET` R2 binding. The deployed site is independent of the Blender worker for viewing, editing and sharing saved models.

On this workstation, `scripts/start-pro.ps1` starts the private Pro connector and processor. The local test does not require an API key. Public API work belongs on the dedicated processor described above. Stripe is not implemented.

## Private ChatGPT Pro test

The public `/pro` entry explicitly opens `http://127.0.0.1:3004/new`. Public `/new` presents ArkBot, BYOK and local Pro as explicit choices, with no automatic localhost redirect from a saved Pro preference. Local `/new` defaults to Pro, while explicit `?mode=api` and `?mode=platform` allow connection testing on localhost.

Run `scripts/start-pro.ps1` in a normal PowerShell session already signed into ChatGPT Pro through Codex. It starts or reuses the official Codex app-server on a bearer-protected loopback WebSocket, then starts the local site and Blender worker. `-ProbeOnly` checks the existing connection without starting the stack. Then open the **local** site, select â€œMeu ChatGPT Pro Â· teste localâ€ and upload a reference. The cloud site does not accept subscription-backed jobs from visitors. The adapter accepts the managed `pro`, `prolite` and `promax` plan identifiers and never reads or copies OAuth credential files. A real Astra image-analysis request and structured JSON response have been verified with `prolite`. The site checks the connector before accepting generation and can resume failed Pro jobs with the original uploaded references.

The legacy structured-scene path uses JSON-only interpretation and a trusted catalog builder. It is retained for compatible saved/reviewed jobs. New Pro/API submissions select the direct Blender MCP path, where each model-authored Python operation passes scope review and the output receives an independent visual check.

Private Pro generation is pinned to `gpt-6-astra`. Overrides selecting another model are rejected, the connector must list Astra as available and `thread/start` must confirm that exact model before any image-analysis turn begins. There is no automatic replacement by another model or a paid API. Successful subscription usage records include the confirmed model name.

### Direct Blender MCP experiment

Photo-based `buildProMcpJob` generations first request depth from the official [MoGe-2 cloud demo](https://huggingface.co/spaces/Ruicheng/MoGe-2). This is the only depth provider: no local model inference, API key, paid fallback, VGGT or DA3. The free demo has quotas and no production availability guarantee. Floor plans and AI-generated auxiliary views never enter depth inference. Each original photograph receives its own estimated camera-space PLY and field of view; multiple views are **not** jointly reconstructed or automatically registered. Known dimensions and matching features must constrain scale and alignment.

MoGe artifacts are downloaded unchanged, validated and cached by source SHA-256 plus inference settings under private `runtime/moge-cache/`. Accepted request IDs and results support resuming transfers without another inference. An ambiguous submission without an acknowledged ID is not repeated automatically. Each job receives a private guide manifest and `moge_guide.py`: Astra can inspect sparse geometry and sample observed depth through Blender MCP before constructing editable meshes. Reference guides are excluded from final delivery, and GLB validation rejects remaining guide objects/point primitives. These estimates do not establish unseen geometry or surveyed dimensions. Saved rooms are unchanged; this applies to new direct-MCP reconstructions. Run `node worker/moge-cloud.test.mjs` for offline cloud-contract, cache, routing and MCP integration checks.

The application now verifies and loads the primary guide before the modeling turn. The code reviewer receives the complete helper implementation and hash-verified manifest, rather than an unprovided import. A changed helper/manifest, rejected startup operation or missing four distinct observed depth samples stops delivery. `needs_revision` from the independent visual reviewer also stops completion; preserved artifacts are not silently treated as an accepted room. Scope review remains in place for every model-authored Python operation.

An operator can repair an already completed private-Pro MCP room through `/api/worker/jobs/:id/repair`. This requires **both** the private worker bearer and local-owner capability. Publication requires a matching current GLB hash, scene revision and edit revision; saved manual edits block this path until incorporated. Repairs create a new immutable asset version and preserve original files. This endpoint grants no access to public visitors and does not change owner/session permissions or publish an unshared room. A targeted repair may retain explicitly documented whole-room limitations.

The focused refinement runner `scripts/run-astra-sofa-study.mjs --prepare` stages the current Astra-authored living room and a project-local `photo-faithful-blender` skill. Run its dedicated Blender bridge on port 9884, then the script without `--prepare` for an attended sofa-only study. The skill text is explicitly included in the Astra job and its SHA-256 is recorded with the confirmed model and reasoning effort; installing a skill in another client is not required. Named job-local review images support reference crops, comparison sheets and GLB round-trip checks. This path retains the public scene until its result is reviewed and separately published.

Both direct MCP runners now request a separate, read-only GPT-6 Astra visual review of the photographs and rendered output. `visual-review.json` assesses camera, layout, geometry, materials, lighting, realism and GLB round-trip parity with concrete findings; any failed criterion or major finding yields `needs_revision`. Reviews are bound to source, render and GLB hashes; changed artifacts require another review. A generated file is not an accepted reconstruction. The MCP demo publisher additionally requires a passing review and recorded visual browser verification. Model-based review supports correction and triage; it does not guarantee fidelity for unseen geometry or replace actual browser inspection.

New queued Pro/API reconstructions request a structure checkpoint, two distinct interior walking renders, the final source-camera preview and the GLB round-trip image. Floor-plan inputs additionally require an overlay of modeled walls/openings on the original plan. Missing images stop the review before a provider call. A failed independent review gets one five-minute MCP correction with the highest-priority findings, then a fresh review; the first candidate is preserved in `first-pass/`. Initial modeling is bounded to 15 minutes, correction to five minutes; review/infrastructure latency is additional. Passing scenes skip the correction. Provider/transport failures are not automatically resubmitted. Correction code/proofs use a separate audit namespace so initial evidence is retained. This evidence workflow is implemented and covered offline; it is not itself proof that the resulting scenes meet the launch visual target.

Queued reconstructions now use `worker/mcp-finalize.mjs` and `delivery-finalizer.py` for application-owned delivery through Blender MCP, with **zero model calls**. Astra leaves one marked native scene and its ReferenceCamera in memory. Fixed code packs a single-scene Blender file, exports only the native room, measures bounds/camera intrinsics, and renders neutral structure, source-camera, walking and actual GLB reimport evidence. Temporary verification scenes, cameras/lights and reference guides are rejected in the GLB audit. A modeling deadline may finalize an already-built scene without starting another model; authentication/provider failures do not enter this recovery path. Independent visual review still controls completion. The 2026-11-23 attended delivery test took 71 seconds plus a separately tested six-second neutral-structure render; this measures delivery of an existing room, not full reconstruction time. Its native/reimport RGB mean absolute difference was 0.135/255, not a source-photo fidelity score.

The editor and read-only visits expose GLB and binary PLY downloads. Mesh PLY uses current transforms and vertex colors sampled from material/base textures; it does not retain full PBR materials or embedded texture images. Hidden furniture and depth guides are excluded; walls/ceilings are included consistently with GLB download. Browser export has a vertex limit and supports static room meshes. Source MoGe depth PLY is a separate private/local reference artifact and is not exposed through public share links.

Before a correction may reopen the app-preserved native checkpoint, the app verifies its hash against the saved candidate and inspects the already-loaded dedicated process for linked libraries and image paths outside the job. The scope reviewer receives this generated-input provenance, and a changed checkpoint is rejected before another reviewer call. This avoids treating the job's own verified output as an unrelated external template. It does not certify visual quality or replace worker isolation.

The owner's MCP-only test is a separate path: `scripts/run-astra-mcp.mjs --prepare` creates a private job with the source photo; `worker/start-astra-blender.py` runs a dedicated headless instance of the upstream Blender MCP handlers on loopback port 9883; `scripts/run-astra-mcp.mjs` starts confirmed GPT-6 Astra with only scene inspection, Blender Python and render-view tools. Astra authors the scene directly, with no SceneSpec or catalog builder. Native shell, web and subagents are disabled. Each Python request is retained under the job's `requests/` folder and must be reviewed before an operator writes `allow` to its matching `.decision` file. This is an attended private experiment, not an unattended public code-execution endpoint. `model-proof.json` records the server-confirmed model and `events.jsonl` records MCP activity; the scene, previews and code are retained for inspection.

## Data and access

The creation form defaults to a private floor-plan review before building. Analysis pauses in `awaiting_review`; the owner can calibrate horizontal scale from a known wall, set ceiling height, adjust connected walls/openings and select furniture shapes and dimensions. Approval queues only the build stage. Its visual correction preserves the approved walls and furniture geometry and cannot introduce more furniture. A faithful representation and a decoration proposal are distinct modes, labeled in shared tours. These controls improve consistency; they do not turn unseen areas into verified measurements.

The trusted furniture catalog has 24 variants, including straight and chaise sofas, sectional sofas, curved sofas, beds, tables, armchairs and cabinetry. Fabric and oak materials embed locally packaged Poly Haven CC0 normal/roughness maps; these are illustrative materials, not textures recovered from the submitted photographs. Source and checksum records are in `worker/assets/manifest.json`. Existing handcrafted demos keep their original meshes; new generations use the updated catalog.

The viewer supports numerical furniture dimensions, per-surface colors, original reference camera, WASD/arrows and touch controls. Owner presentation settings add agency branding, property code and optional contact/WhatsApp to public tours and embeds. Unpublishing revokes both the tour and its asset token; copying an old link does not publish it again.

The optional **Minimapa** button displays a floor plan extracted from the actual GLB, with camera position and field of view updated while walking or turning. It follows saved furniture edits, omits ceilings, distinguishes an external camera and remembers the open/closed preference locally. It also works in shared tours and embeds, without AI requests or exposing the original photos.

The minimap opens inside the scene's upper-left corner; controls move aside and the owner/viewer can close it. Furniture may use optional `parts` (rounded boxes, cushions, cylinders and rods) when a catalog template does not match its observed silhouette. Parts replace the entire template, including pillows and legs, remain inside the declared furniture dimensions and are locked by layout approval. The trusted builder and JavaScript validator both enforce 48 parts per object and 600 per scene. Changing a reviewed furniture variant clears its custom parts so the new selection takes effect. Source-photo aspect is read from PNG/JPEG/WebP headers (including JPEG EXIF orientation) and preserved in the Blender render. These changes affect new reconstructions; saved GLBs are not silently rebuilt or claimed to be faithful photographs.

New Blender scenes use window-sized daylight sources and a softer ceiling/camera fill. The final image uses 1200Ã—800, 64 adaptive Cycles samples and denoising; the intermediate AI-review image remains a faster preview. Exported window lighting metadata drives the browser's daylight; older demos use a scene-sized fallback. This improves material and lighting presentation, but procedural furniture and inferred geometry still limit photorealism. The interactive viewer uses real-time rasterization, so it will not match a path-traced final image exactly.

Hosted users can sign in with the Site's native ChatGPT authentication. New signed-in projects belong to a stable account and can be recovered across browsers. Signing in from an older project's original browser links idle browser-owned spaces to that account; active legacy work keeps its lease and displays a pending-migration notice until it finishes. Anonymous legacy and local-only spaces retain their HttpOnly browser-session ownership. Local storage is not automatically uploaded to the public site. Shared visits/embeds provide navigation and download without editing or original reference photos.

`/account` shows identity, beta access, remaining daily allowance and processor availability. Production can require sign-in with `ARKBOT_REQUIRE_ACCOUNT=1` and restrict ArkBot-funded generation to invited accounts with `ARKBOT_BETA_REQUIRE_INVITE=1`. `ARKBOT_BETA_USER_DAILY_LIMIT` defaults to two attempts per UTC day; an operator may override an invited account's allowance. Generation and AI-edit attempts share an atomic global/per-account ledger. BYOK remains separately funded; owner Pro stays private and keyless. See [the beta release procedure](deploy/LAUNCH.md) and [processor operations](deploy/PROCESSOR.md) for configuration and verification limits.

User-supplied API keys are encrypted in the browser with AES-GCM and wrapped to the processor RSA-OAEP public key. Only the encrypted envelope is queued; the processor decrypts it in memory. Completion, failure and expired-lease handling remove the envelope. Platform keys stay in the processor environment. Private MCP job files are retained for inspection/operator cleanup; uploaded project references and agent snapshots stay in private hosted storage until project deletion. Do not claim those retained files were automatically deleted after every MCP run.

The legacy structured builder uses initial and correction model calls. Direct MCP generation and AI editing use variable tool/review rounds with bounded session/response limits. Provider charges depend on actual tokens, caching and reviews; no fixed room price is promised. An interrupted claimed job is not automatically billed again. Progress stages are not provider completion estimates.

## Examples and deployment

### Conversational editor test

Open a completed owned project or demo on the local site and choose **Editar com IA** inside the viewport. This private experiment uses the existing ChatGPT Pro connector, pinned to GPT-6 Astra at high effort. It sends a bounded catalog of current objects/materials, selection, camera, recent conversation and an optional screenshot. It never requests an API key. Local request/poll routes enforce browser-session ownership and same-origin loopback access, and are not installed in the public Worker.

The conversational editor supports two paths: validated browser actions for targeted colors, furniture position/rotation/dimensions and visibility; and a dedicated Blender MCP edit of the current GLB for new geometry or object replacements. Each request includes a self-contained snapshot with textures and current manual changes. The MCP path opens that snapshot in its own Blender process, reviews model-authored Python, saves a packed native scene and GLB, and records before/after object fingerprints. A no-change result returns a clarification instead of replacing the room. Geometry edits update the editor's object list and minimap, preserve the viewing position, and provide a whole-scene undo through the retained baseline. A revision fingerprint prevents applying any delayed response over newer manual changes. Pending requests and unsaved local geometry may be resumed after reload.

Save and sharing upload changed geometry into an owner-only immutable asset version and atomically switch the project's active pointer. Previous geometry remains stored; stale and concurrent geometry commits cannot overwrite a newer version. The shared tour and embed read the saved active model, while the original source photos remain private. The public Worker never installs the subscription/MCP job routes. Automated checks cover materials, batches, loopback/session isolation, dedicated Blender cleanup, output validation, atomic geometry versions and shared asset updates. Model-generated geometry and browser appearance still require visual review.

The standalone animation playground can stay local when building with `--exclude-public=/preview/`. Approved mascot, presence controller and brand assets are part of the production application.

`demo-source/` contains three locally generated Blender examples and original Pexels references, with authors, links and license evidence. It is intentionally outside the source bundle. `scripts/seed-demos.mjs` uploads these through authenticated admin endpoints. Source-credit notes are visible in each demo. These curated examples are distinct from validation of automatic generation quality.

`scripts/refine-living-demo.py` reproduces the revised living-room example from its original Blender file into `demo-source/living-v2/`. `node scripts/publish-demo.mjs contemporary-living living-v2` updates that example only, publishes model/preview URLs with a content revision and updates the local gallery manifest. Demo-local edits use that revision as part of their storage key so old transforms and colors do not hide a revised model. The source photograph and the other two examples are preserved.

Hosting is configured in `.openai/hosting.json`. `node build.mjs` writes a standalone Worker with first-party JS, CSS and Three.js; project files live in R2. Package the `dist/` output with its hosting manifest for Sites, or deploy the Worker and bucket to an equivalent host. Vercel hosting requires an adapted API/storage layer; the Blender process still needs a separate worker machine.

Automated checks cover upload and owner access, atomic claims, encrypted-key handling, edit validation, sharing privacy and SceneSpec bounds. Browser WebGL and mobile interaction must also be checked in a real browser before treating this as production-ready.

## Release validation

Run `npm ci` for development/test tooling, `npm run test:release` for source/offline/build checks, and `npm run test:e2e` for the isolated desktop/mobile browser suite after `npx playwright install chromium`. The application runtime remains dependency-free; Playwright is a development dependency. See [CI and rollout](deploy/CI.md), [production launch checks](deploy/LAUNCH.md), and [self-hosting](deploy/SELF-HOST.md).
