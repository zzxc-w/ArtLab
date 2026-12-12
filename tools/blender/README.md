# Rebuilding the 3D character

`public/models/character.flmp` is built by these scripts with Blender's Python module
(`pip install bpy`, Blender 5.x / Python 3.13). Nothing here runs in the app.

```sh
# Download "Human Base Meshes" from blender.org → Download → Demo Files → Asset Bundles (CC0)
python3 build_character.py -- /path/to/human_base_meshes_bundle.blend ../../public/models/character.flmp [preview.png]
```

| File | Role |
| --- | --- |
| `character.py` | Pose (relaxed arms), adult anime proportions, eyes (white, iris, pupil, catchlight), turtleneck, jacket with V opening and stand collar (short cloth simulation for folds), belt/strap, buckles, long hair |
| `anime_head.py` | Anime face: flattens nose/lips/lids toward a smoothed copy, narrows the jaw, shortens the lower face, enlarges the eyes |
| `humans.py`, `meshlib.py` | Shared helpers (from FoldLight): isolation, bisect, hair locks, smoothing |
| `flm.py` | `.flm` meshes (16-bit quantized positions + indices) and the `FLMP` multi-part container read by `src/character3d.ts` |
| `preview.py` | Optional Cycles preview renders while tuning |

Each part (skin, eyeWhite, iris, pupil, catch, hair, inner, jacket, straps, metal) is stored separately so
the app can paint it with its own material ramp. The app smooths face normals toward a head ellipsoid at
load time, which gives the clean, simple face shadows of anime rendering.
