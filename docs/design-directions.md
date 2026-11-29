# ArkBot design directions

Review page: `/design-directions/index.html`. The existing homepage and product flows remain unchanged while the owner compares concepts.

The brief asks for the clarity and restraint associated with OpenAI products, with two neutral base colors and one brand accent for CTAs and details. This is an ArkBot design, retaining its name and expressive mascot. No OpenAI marks, affiliations, testimonials or unverified capability claims are introduced.

## Research and applied guidance

- [frontend-design skill](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md), read in full on November 19, 2026: start from the actual product, choose type and hierarchy deliberately, limit decoration, write clear actions, and compare directions before implementation. The three-color client brief takes precedence over the skill's generic palette-size suggestion.
- [OpenAI UI guidelines](https://developers.openai.com/plugins/concepts/ui-guidelines): neutral structural UI, accents for primary actions, system typography, clear hierarchy, consistent spacing and accessible controls. These are patterns adapted to a standalone site; ArkBot is not presented as an app inside ChatGPT.
- [OpenAI Apps SDK UI](https://github.com/openai/apps-sdk-ui): component and token reference. The existing vanilla-JavaScript application is retained; no framework migration or package dependency is required for these concepts.

## Token and layout plan

| Direction | Base | Text | Accent | Composition |
| --- | --- | --- | --- | --- |
| Canvas | `#FAFAF9` | `#171717` | `#2458D3` | Centered headline, large product preview and a restrained conversational overlay. |
| Studio | `#FFFFFF` | `#202020` | `#006B50` | Left-aligned copy and actions beside a tall room preview; practical for property audiences. |
| Gallery | `#F7F7F5` | `#1C1C1C` | `#6D39CE` | Large left-aligned headline and a wide image-led composition with a compact caption. |

Supporting text, borders and shadows derive from the two neutral colors using opacity or mixing. The mascot shell uses the selected accent. Existing example photography/render content naturally contains its original image colors. No decorative gradients, colored headline words, fake usage numbers or customer logos are used.

All three include real links to creation, projects and the existing examples; reference/render image toggles; a typing-responsive ArkBot; keyboard focus and reduced-motion support. The conversation is explicitly a design preview and does not invoke AI. The review page switches concepts and provides desktop/mobile iframe widths. Final selection and extension to the main app follow owner feedback.

Validation: JavaScript syntax checks passed and the local pages and linked scripts/styles returned HTTP 200. Text contrast is 17.17:1 / 16.29:1 / 15.89:1 for Canvas / Studio / Gallery; primary-button label contrast is 5.89:1 / 6.52:1 / 6.26:1. Browser capture was unavailable in this session (native pipe and browser host unavailable), so rendered desktop/mobile appearance and interactions have not received visual browser sign-off.

## Approved direction: Gallery

The owner selected Gallery on November 19, 2026. Its neutral paper/ink and violet accent now extend across the production homepage, creation forms, editor, conversation and tour chrome. Scene materials and user-selected property branding retain their own colors.

The homepage conversation card starts a real creation flow: its space name carries through the API choice or the local Pro redirect into the project title. It does not simulate an AI reply. Existing examples, model/reference switching, mobile layout, expressive mascot, accessibility focus and reduced-motion support remain available. The three review concepts stay at `/design-directions/index.html` for reference. Generation and sharing protocols are unchanged.

## Exploration depth

Gallery now includes in-page navigation, three selectable photo/model comparisons with original photo credits, real-estate/design use cases, an opt-in embedded read-only 3D tour and an HTML embed example with a manual-copy fallback. The 3D iframe is not created until the visitor enters the tour. A reference guide switches between photographs, a floor plan and combined inputs. Product copy distinguishes approximate example geometry, manual public editing and local conversational-agent access. No generations, new model assets, tracking, paid calls or new provider dependencies were added. Browser preview remained unavailable; interactions were checked with offline DOM doubles and route/asset HTTP checks.

## Curated example collection

The gallery offers twelve guided explorations of the three existing models, explicitly identified as camera/material presets rather than twelve independent reconstructions. Room filters and an exploration-goal selector narrow the collection. Visitors can bookmark ideas in browser storage, open a view-only 3D preview without leaving the page, follow a small exploration task and continue into the editable example. The iframe is created on demand and removed when the modal closes. Available models are checked against the gallery API, and preset IDs must match the selected demo; owner projects and shared property tours ignore these parameters. Presets use a separate browser-edit namespace. Card imagery is labeled as an original model preview. No new generated assets, paid calls or cloud services were used for these variations.

### Correction: different spaces, one card per model

The owner clarified that repeated material/camera presets do not count as different examples. The visible preset collection has been replaced with one card per distinct model, with duplicate ID/model/geometry filtering. Old preset URLs remain compatible but are not listed as separate spaces. Bookmarked presets migrate to the corresponding space.

Six distinct CC0 library scenes have been added alongside the three existing reference-based examples: a two-bedroom apartment, a single-storey three-bedroom home, a two-storey home, a reception lobby, a junior suite and a suite with a roll-in shower. These are original Innerscene library models under their published CC0 dedication, not generated by ArkBot. Source URLs, license verification and source/viewer/preview hashes are recorded in `library-examples.json`. The original geometry and packed textures are retained; named meshes and materials receive viewer semantics. All six GLBs were imported through Blender MCP, rendered in Cycles and their preview images inspected. Unsupported compressed tevy assets and cartoon-style Grab3D candidates were rejected during curation and were not published.

Library sources are identified in cards, preview dialogs and the editor, and are excluded from photo/model comparison claims. They begin in Orbit mode, with roof elements hidden by the existing ceiling rules. A view selector changes the preview camera without creating another card. Public shares remain read-only. Browser capture was unavailable; actual Blender GLB import/render checks and offline interaction/permission tests supplement route/asset checks.

### Full gallery restoration — November 24, 2026

The two-example landing was rejected. The active homepage now renders the complete distinct-model collection from `/api/gallery`, with filters for interiors, homes/layouts and hospitality. It does not repeat the featured hero as another card. Each card opens its own view-only 3D modal; the editor remains a separate action. Closing a preview releases the iframe. Missing images show a fallback for that same model rather than substituting a different room.

Source labels and credits distinguish reference-based interpretations, licensed curated models and the private owner-reviewed study. Actual license names are preserved, including CC-BY attribution. The local owner-approved living-room study can be featured on loopback only; it is excluded from public gallery listings and asset delivery on public hostnames. Its source photographs and depth guides are not gallery assets. The public featured-space selector cannot choose that private study.

Two additional licensed Blender demonstrations are prepared separately through Blender MCP: Barcelona Pavilion and Classroom. Provenance and modifications are recorded in `landing-showcase-sources.json`. These are curated editor demonstrations, not evidence of ArkBot reconstruction quality. They load their full GLBs only when requested by a visitor. This source change does not constitute publication of the local demo assets or a browser visual sign-off.

The local preview at `http://127.0.0.1:3006/` has twelve distinct spaces, including the private featured study. Both new thumbnails are renders of the final GLB reimport, inspected visually. Model, thumbnail, editor and embed routes returned HTTP 200. Focused gallery, provenance/privacy and mascot checks passed, and the source build passed with `/preview/` excluded. Final landing screenshots are pending: the native browser capture showed the Windows lock screen and could not activate Chrome. The owner was asked to unlock the session for attended visual inspection. No public deployment is claimed.

### Original photographs remain visible

The owner requires an original-photo comparison for every landing-page reconstruction. The hero now shows the actual original and the reconstructed render together; its 3D dialog retains the original alongside the visit. Reconstruction cards likewise pair both images and keep the source photo visible when opening their 3D preview. Full images are contained rather than cropped for comparison. On narrow screens the hero and modal stack the original and result.

Only reconstructions with an original reference can appear as the featured comparison. Imported models remain in a separate curated exploration collection, with existing filters and distinct-model counts preserved. They do not borrow photographs from other examples. The owner-reviewed study links to its existing private local reference; its local-only access and publication exclusion remain intact. Image routes and focused interaction/privacy tests passed. Final browser visual inspection remains pending the unlocked Windows session.

### Source-specific reconstruction revisions

The owner rejected Contemporary open-plan living and requested better light and detail in White kitchen with island. The local bucket was still serving the original sixteen-object manual living-room blockout, despite a newer Astra study existing separately. A dedicated Pro `gpt-6-astra`/high Blender MCP pass revised that later native study, preserving its camera and producing a single-scene, textured GLB through the fixed finalizer. The revised local gallery room includes a complete stair return and less inflated chaise. It remains below the approved hero: upholstery, stair opening, exterior and rug pattern still differ from the photograph. Original gallery artifacts remain in the private comparison at `/preview/gallery-revision-20261124/index.html`.

The kitchen received a separate source-based pass for cabinet construction, shelves, pendant, appliances and local lighting. An observed periodic floor-texture regression is corrected separately with the original official Poly Haven oak diffuse and matching supplied normal/roughness maps. Its source and hash are recorded in `worker/assets/manifest.json`. Both Pro and API reconstruction jobs share the map-staging path; the modeling skill now instructs reference-appropriate use and real-world UV scale. This is improved material input and guidance, not proof that all future outputs are faithful.

Browser lighting now optionally reads up to eight bounded source-positioned fixture accents from the model's `roomstageLighting.practicals` scene extra. They use no additional shadow maps. Existing models without these entries retain their prior lighting. The scene's registered window hints remain the daylight source. Native and reimport renders do not establish Three.js visual parity. Chrome opened the comparison page, but concurrent user input and a minimized window prevented browser screenshots; visual browser acceptance is still pending. No public deployment or hero-level quality approval is claimed.

Both revised models are now staged in the local gallery with new model/thumbnail revisions, matched original photos and preserved previous artifacts. The kitchen's narrow floor correction reached its modeling deadline while its second operation awaited scope review. The operation did not execute then. After the already-submitted review returned `allow=true`, its exact recorded source was resumed through Blender MCP; no new modeling turn or review bypass was used. The corresponding final preview and GLB reimport were inspected before staging. The resulting floor uses scanned oak grain instead of periodic stripes; transforms and hierarchy were unchanged. Both scenes retain `needs_revision` findings relative to the hero and are not approved as photorealistic public examples. The hero was preserved.
