# ArtLab 3.0

A standalone color and lighting studio for illustrators, companion to [FoldLight](https://zzxc-w.github.io/FoldLight/). ArtLab has its own TypeScript/Vite project, assets, Git repository, local storage, and scope-specific offline cache. FoldLight is not a runtime dependency and its source is unchanged.

**Open [ArtLab](https://zzxc-w.github.io/ArtLab/)** · [Source repository](https://github.com/zzxc-w/ArtLab)

## Use the studio

ArtLab finds the colours to paint with: pick a base colour for each part of a character, set a lighting environment, and read off the highlight, halftone, shadow and reflected light that base becomes.

- **Character (default).** The flat anime illustration, lit live by your scene. Its shape is read from the drawing itself: every ink-enclosed lock of hair, jacket panel and armour plate becomes a rounded surface, so light and shadow follow the drawn lines instead of guessed blobs. Hair sits on a real head volume, the fringe casts one clean shadow shape onto the face, the jaw shades the neck, and side hair stays behind the face edge. Every part has its own base colour: **Skin, Hair, Eyes, Jacket, Inner top, Straps & trim, Metal, Armour** (eye whites, lashes and the small head accessories keep fixed neutrals). Tap a part in the Colours tab to edit it; the environment colour is the backdrop. **Materials** shows every colour as a sphere.
- **Drag the sun.** It stays exactly under your finger, Pencil or mouse while it moves over an invisible sphere around the subject: toward the centre lights from the front, the dotted circle is a pure side light. A drag started on a dimmed (back) sun moves a light behind the subject; Lighting is always live; there is no Apply step. Arrow keys on the focused sun turn it, Page Up/Down move it toward the front or back, Home resets.
- **Environment colour** (环境色) is the surroundings: it fills every shadow and is the backdrop. Pick your own black-blue-purple for a night scene and the shadows deepen and cool accordingly; a bright snowfield lifts them. **Light colour** tints highlights and the lit side. Quick chips cover common skies, rooms, lamps and neon.
- **Scenes** (场景预设) set complete environments: Clear daylight, Golden hour, Overcast, Indoor lamp, Moonlit night, Neon night, Forest shade, Backlit rim, Snowfield and Stage spotlight.
- **Shadow & finish** offers Anime cel / 赛璐璐, Soft painted / 半厚涂, Graphic contrast / 平面插画 and Luminous colour / 清透光感; **Fine-tune the colours** has shadow depth, hue drift, saturation and environment bounce. **Base colors** turns the key off (every part shows exactly its base); **Values** removes hue.
- **Palette looks** (eight colour stories), **harmonies** around the selected colour and **colours from an image** replace unlocked base colours only; locks keep the rest.
- The five swatches under the preview are the selected colour's ramp in this light. The character is painted with exactly these swatches, so what you see is what you can copy. Tap any swatch to copy its HEX.
- Undo/redo, a 30-study local library, and up to twelve colours per study.

## Import and export

**Palette JSON** contains the editable study in a versioned, validated format. **Palette PNG** contains a labeled color table plus the same editable data in a PNG metadata chunk. Import an original ArtLab palette PNG to restore the full study exactly. An ordinary image PNG opens color extraction instead. External image editors may strip PNG metadata; keep JSON when an exact editable backup matters.

**Illustration PNG** exports the clean preview artwork at 1800 × 1800, without interface overlays. All exports are local browser downloads. Files are limited to 20 MB on import; image extraction also limits source dimensions to 40 megapixels and samples a maximum 192-pixel edge.

## Run and build

Requires Node.js 20.19+; Node 24 is used for deployment.

```sh
npm ci
npm run dev
npm test
npm run build
npm run preview
```

In PowerShell, use `npm.cmd` if execution policy blocks `npm.ps1`. Direct Node entry points also work:

```sh
node scripts/run.mjs dev --port 5180
node scripts/run.mjs test
node scripts/run.mjs build
node scripts/run.mjs preview --port 4180
node scripts/run.mjs browser
```

The complete static application is in `dist/`. Serve it over HTTPS or localhost; `file://` does not support modules or PWA installation. No backend, account, external fonts, CDN, or AI API is used. There are no runtime dependencies. The relative build works at a project subpath.

## iPad and offline use

Open the published site in Safari, then **Share → Add to Home Screen**. Open once online and wait for **App ready for offline use** in Help. The production service worker caches the complete app, assets, and icons. The illustration, image extraction, editing, saved palettes, and exports then work offline. Development mode does not install a worker.

The header uses standard Apple status-bar behavior and safe-area spacing. Narrow layouts open the studio panel as a drawer from the Colours or Light buttons; the preview and palette remain available in the main workspace. Light, Dark, and Device theme preferences are remembered.

Updates download in the background and activate after all ArtLab tabs/Home Screen windows close and reopen. Offline caches are isolated by app name and URL scope. ArtLab uses `artlab.study.v3` and `artlab.library.v3` (reading v2 once to migrate); it does not read or write FoldLight's storage. Clearing browser data can remove both palettes and offline files.

## Validation

**53 logic/data tests and 31 production browser checks pass** (headless Chrome on Linux; earlier releases were also checked on Windows Chrome). They cover: each base colour recolours only its own part of the illustration, irises, straps and armour included (interior pixel probes); with the key off every part shows exactly its base colour; the sun handle stays under the pointer while dragging and a pointer on the handle round-trips to the same light; the environment colour sets the exact backdrop and deepens every shadow when darker; light colour changes highlights; all ten scenes render distinctly; the fringe shadow on the face moves with the light while side hair never blankets the face; ArtLab 2 files migrate (temperature → light colour); plus the 2D painting checks (landmark pixels, depth/normal agreement, collar/chest coherence, smooth body transitions, exact flat bases).

```sh
npm run build
npm run preview -- --port 4180
TEST_URL=http://127.0.0.1:4180/ npm run test:browser
```

Actual iPad Safari, Pencil, Home Screen installation and Safari's download/share flows remain manual checks (see `MANUAL_TESTING.md`). Colour output is sRGB, without ICC management. The colour model is tuned for illustration, not spectral prediction.

v3.0 rebuilds the illustration's lighting from its own line art (drawn locks, panels and plates instead of hand-placed curves), gives the fringe a clean cast shadow and keeps side hair behind the face; splits irises, straps and armour into their own editable colours; makes lighting always live with a pointer-anchored sun (fixing the Pencil drag, which used to drift away from the pen and stutter on a delayed full-quality redraw); replaces "surrounding colour" with an environment colour that drives shadow value and hue; adds a light colour; rebuilds the scene presets; and merges the two side panels into one tabbed panel. Existing studies, libraries, JSON and palette PNGs from ArtLab 2 still open.

## Architecture and deployment

Warm source-angle updates measured in the same Windows Chrome session setup at 1440 × 1050, six angles per mode, after palette setup:

| Preview | v2.3 median frame work | v2.4 median frame work | v2.5 median frame work | v2.6 median frame work |
| --- | ---: | ---: | ---: | ---: |
| Cel, dragging | 100.5 ms | 17.4 ms | 19.6 ms | 18.7 ms |
| Painted, dragging | 110.4 ms | 15.4 ms | 11.1 ms | 11.7 ms |
| Cel, full quality | 96.5 ms | 39.1 ms | 45.6 ms | 41.6 ms |
| Painted, full quality | 106.9 ms | 35.3 ms | 32.8 ms | 38.5 ms |

Dragging temporarily uses a 480-pixel source raster and restores the 820-pixel final raster on release. Frame work includes the application's drawing callback and excludes time waiting for animation frames. v2.5 caches reconstruction plans and computes interactive casts only for the atlas pixels actually displayed; receiver boundaries keep the exact fallback. Actual device speed, JIT warm-up, and first-time palette/asset setup vary. Manual pending-light edits perform no canvas draw.

```text
src/main.ts       UI, accessible controls, undo/redo, import sequencing
src/color.ts      Pure color conversions, harmonies, and lighting ramps
src/preview.ts    Preview composition, analytic material spheres
src/portrait.ts   Illustration rendering: cached color response, preview quality, cross-surface casts
src/portrait-model.ts Hard material decoding, iris/strap/armour split, palette sampling, cast ownership
src/portrait-geometry.ts Surfaces (face/jaw split, fringe), head and body volumes, line-art relief, cast layer
src/portrait-render-utils.ts Receiver-aware cast reconstruction and linear-light form blending
src/assets/       Flat portrait, original reference, and generation briefs
src/lighting.ts   Shared source vector, normal response, and ramp sampling
src/styles.ts     Independent palette looks and shadow-finish presets
src/library.ts    Scenes, character materials, versioned validation (v2 → v3 migration), local persistence
src/layout.css    Two-column layout, tabbed studio panel, environment and scene controls
src/extract.ts    Bounded image decoding and perceptual color extraction
src/io.ts         Palette PNG metadata and local import/export
src/style.css     FoldLight-inspired themes, panels, responsive safe areas
src/styles-ui.css Source guide and palette/finish preset controls
vite.config.ts   Relative build and generated, scope-isolated service worker
scripts/icons.mjs Deterministic vector and opaque PWA icon generation
```

GitHub Pages source is **GitHub Actions**. `.github/workflows/pages.yml` installs locked dependencies, runs logic tests, builds the static app, and deploys only `dist/`. Pushes to `main` publish automatically. This pipeline and repository are separate from FoldLight.
