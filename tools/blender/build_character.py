"""Usage: python3 build_character.py -- BUNDLE.blend OUT.flmp [PREVIEW.png]
Builds ArtLab's 3D anime character from Blender Studio's Human Base Meshes bundle (CC0)."""
import bpy, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import character as C, humans, flm
from meshlib import join, subdivide
argv = sys.argv[sys.argv.index('--') + 1:]
bundle, out = argv[:2]
body, el, er = C.base_character(bundle)
L = C.landmarks(body, [el, er])
humans.bisect_keep_above(body, L['hip'] - 0.04)
inner = C.inner_top(body, L); jk = C.jacket(body, L); col = C.collar(body, L)
C.drape_jacket(jk, [body, inner], L)
belt = C.ring_band('belt', inner, L['waist'], 0.035, 0.006, half_width=0.15, cx=L['cx'])
strap = C.ring_band('strap', inner, L['bust'] - 0.07, 0.025, 0.006, half_width=0.155, cx=L['cx'])
straps = join([belt, strap], 'straps')
metal = join([C.buckle('b1', (L['cx'], L['front'] - 0.04, L['waist'])), C.buckle('b2', (L['cx'], L['front'] - 0.035, L['bust'] - 0.07), 0.028, 0.024)], 'metal')
hair = join(C.long_hair(body, [jk, inner], L), 'hair')
eyes = [C.split_eye(e) for e in (el, er)]
white, iris, pupil, catch = [join([e[k] for e in eyes], n) for k, n in enumerate(['eyeWhite', 'iris', 'pupil', 'catch'])]
C.solidify(jk, 0.007); C.solidify(col, 0.007); jk = join([jk, col], 'jacket')
subdivide(body, 1)
for o in (body, white, iris, pupil, catch, inner, jk, straps, metal, hair):
    for p in o.data.polygons: p.use_smooth = True
flm.write_parts(out, {'skin': [body], 'eyeWhite': [white], 'iris': [iris], 'pupil': [pupil], 'catch': [catch], 'hair': [hair], 'inner': [inner], 'jacket': [jk], 'straps': [straps], 'metal': [metal]})
if len(argv) > 2:
    from preview import setup_render
    body.name = 'skin'
    objs = [body, white, iris, inner, jk, straps, metal, hair]
    for o in objs: o.hide_render = False
    setup_render(argv[2], objs, res=420, views=((0, -1, 0.05), (0.75, -0.65, 0.1)), colors=C.PREVIEW_COLORS)
