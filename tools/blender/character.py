"""ArtLab's 3D anime character, built from Blender Studio's CC0 Human Base Meshes.
Parts (one material each): skin, eyeWhite, iris, hair, inner, jacket, straps, metal."""
import bpy, bmesh, numpy as np, math
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from meshlib import world_verts, set_world_verts, smoothstep, gauss, apply_all, subdivide, shade_smooth
import humans
from anime_head import animeize

def relax_arms(body, angle=12.0):
    """Rotate both arms toward the body around the shoulder joints."""
    v = world_verts(body); cx = (v[:, 0].min() + v[:, 0].max()) / 2
    out = v.copy()
    for side in (-1, 1):
        P = np.array([cx + side * 0.13, 0.0, 1.2])
        d = v - P; dx = d[:, 0] * side
        dist = np.hypot(dx, d[:, 2])
        phi = np.degrees(np.arctan2(dx, -d[:, 2]))          # angle from straight down, toward outside
        below = smoothstep(6, 15, phi) * smoothstep(0.02, 0.08, dist) * (dx > 0)
        cap = smoothstep(0.09, 0.2, dx) * smoothstep(-0.02, 0.06, d[:, 2]) * 0.5
        w = np.maximum(below * (d[:, 2] < 0.05), cap)
        a = np.radians(angle) * w * side                  # rotate toward the body
        c, s = np.cos(a), np.sin(a)
        rx = d[:, 0] * c + d[:, 2] * s; rz = -d[:, 0] * s + d[:, 2] * c
        out[:, 0] = np.where(w > 0, P[0] + rx, out[:, 0]); out[:, 2] = np.where(w > 0, P[2] + rz, out[:, 2])
    set_world_verts(body, out)

def split_eye(eye):
    """Return (white, iris, pupil, catch): caps of the eyeball plus a small catchlight."""
    v = world_verts(eye); c = v.mean(0); r = np.linalg.norm(v - c, axis=1).max()
    tip = (c[1] - v[:, 1]).max() / r                     # frontmost point, in radii
    iris = eye.copy(); iris.data = eye.data.copy(); bpy.context.scene.collection.objects.link(iris)
    pupil = eye.copy(); pupil.data = eye.data.copy(); bpy.context.scene.collection.objects.link(pupil)
    bands = {id(eye): (-9, tip - 0.14), id(iris): (tip - 0.14, tip - 0.045), id(pupil): (tip - 0.045, 9)}
    for obj in (eye, iris, pupil):
        lo, hi = bands[id(obj)]
        bm = bmesh.new(); bm.from_mesh(obj.data); bm.faces.ensure_lookup_table()
        M = obj.matrix_world
        kill = []
        for f in bm.faces:
            p = np.array(M @ f.calc_center_median()); front = (c[1] - p[1]) / r   # -Y is forward
            if not (lo <= front < hi): kill.append(f)
        bmesh.ops.delete(bm, geom=kill, context='FACES'); bm.to_mesh(obj.data); bm.free()
    # The pupil sits slightly forward so it never z-fights with the iris.
    pv = world_verts(pupil); set_world_verts(pupil, pv + np.array([0, -0.0006, 0]))
    # Catchlight: a small flattened disc on the upper outer part of the iris.
    side = 1 if c[0] > 0.636 else -1
    front_pt = c + np.array([0.0, -r * tip, 0.0])
    loc = front_pt + np.array([side * r * 0.22, -r * 0.03, r * 0.24])
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=r * 0.13, location=tuple(loc))
    catch = bpy.context.object; catch.scale = (1, 0.35, 0.8); apply_all(catch)
    return eye, iris, pupil, catch

def base_character(bundle, prefix='GEO-body_female_stylized'):
    bpy.ops.wm.open_mainfile(filepath=bundle)
    body, el, er = [humans.detach(o) for o in humans.isolate([prefix, prefix + '.eye.L', prefix + '.eye.R'])]
    relax_arms(body)
    animeize(body, [el, er], dict(head_scale=0.84))
    mature(body, [el, er])
    return body, el, er

def mature(body, eyes, torso=1.14, shoulders=1.07):
    """Adult game-anime proportions: a longer torso and slightly broader shoulders below the neck."""
    parts = [body] + eyes
    v = world_verts(body); cx = (v[:, 0].min() + v[:, 0].max()) / 2
    neck = 1.30                                    # neck base on the stylized asset
    for o in parts:
        p = world_verts(o)
        z = p[:, 2]
        below = z < neck
        # Stretch everything below the neck downward (head and neck stay where they are),
        # then lift the whole figure so the feet don't matter (the frame crops at the hips).
        p[:, 2] = np.where(below, neck - (neck - z) * torso, z)
        sh = gauss(p[:, [2]], [neck - 0.12], [0.12])
        p[:, 0] = cx + (p[:, 0] - cx) * (1 + (shoulders - 1) * sh)
        set_world_verts(o, p)

# ------------------------------------------------------------------ clothing

def copy_obj(o, name):
    c = o.copy(); c.data = o.data.copy(); c.name = name; bpy.context.scene.collection.objects.link(c)
    for m in list(c.modifiers): c.modifiers.remove(m)
    return c

def keep_faces(o, predicate):
    """Delete faces whose world-space centre/normal fail predicate(center, normal)."""
    bm = bmesh.new(); bm.from_mesh(o.data); M = o.matrix_world; R = M.to_3x3()
    kill = [f for f in bm.faces if not predicate(np.array(M @ f.calc_center_median()), np.array(R @ f.normal))]
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    loose = [v for v in bm.verts if not v.link_faces]; bmesh.ops.delete(bm, geom=loose, context='VERTS')
    bm.to_mesh(o.data); bm.free(); o.data.update()

def inflate(o, amount):
    """Push vertices along their normals; `amount` may be a function of world position."""
    bm = bmesh.new(); bm.from_mesh(o.data); bm.normal_update()
    M = o.matrix_world
    for v in bm.verts:
        p = np.array(M @ v.co); a = amount(p) if callable(amount) else amount
        v.co += v.normal * a
    bm.to_mesh(o.data); bm.free(); o.data.update()

def solidify(o, thickness, offset=-1):
    m = o.modifiers.new('solid', 'SOLIDIFY'); m.thickness = thickness; m.offset = offset; m.use_even_offset = False; m.use_quality_normals = True
    apply_all(o)

def landmarks(body, eyes):
    v = world_verts(body); cx = (v[:, 0].min() + v[:, 0].max()) / 2
    eye_z = float(np.mean([world_verts(e)[:, 2].mean() for e in eyes]))
    return dict(cx=cx, eye=eye_z, chin=eye_z - 0.105, neck=1.30, shoulder=1.21, bust=1.08, waist=0.92, hip=0.62,
                front=float(v[np.abs(v[:, 2] - 1.08) < 0.01][:, 1].min()))

def ring_band(name, body, z, height, offset, width_scale=1.0, open_front=0.0, half_width=0.15, cx=None):
    """A band hugging the torso's cross-section at height z (belt, strap)."""
    v = world_verts(body); sl = v[np.abs(v[:, 2] - z) < 0.012]
    mid = cx if cx is not None else (v[:, 0].min() + v[:, 0].max()) / 2
    sl = sl[np.abs(sl[:, 0] - mid) < half_width]          # torso only, not the arms
    c = sl.mean(0)
    n = 64; verts = []; faces = []
    ang = np.arctan2(sl[:, 1] - c[1], sl[:, 0] - c[0]); rad = np.hypot(sl[:, 1] - c[1], sl[:, 0] - c[0])
    for i in range(n):
        a = -math.pi + 2 * math.pi * i / n
        d = np.abs((ang - a + math.pi) % (2 * math.pi) - math.pi)
        r = rad[d < 0.25].max() if (d < 0.25).any() else rad.max()
        r = r * width_scale + offset
        for k, dz in enumerate((-height / 2, height / 2)):
            verts.append((c[0] + r * math.cos(a), c[1] + r * math.sin(a), z + dz))
    skip = None
    if open_front:
        # angle -pi/2 faces -Y (front)
        skip = {i for i in range(n) if abs(((-math.pi + 2 * math.pi * i / n) + math.pi / 2 + math.pi) % (2 * math.pi) - math.pi) < open_front}
    for i in range(n):
        j = (i + 1) % n
        if skip and (i in skip or j in skip): continue
        faces.append((2 * i, 2 * j, 2 * j + 1, 2 * i + 1))
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:]); bm.to_mesh(me); bm.free()
    solidify(o, 0.006, offset=1)
    return o

def box(name, center, size, rot_z=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=tuple(center), rotation=(0, 0, rot_z))
    o = bpy.context.object; o.name = name; o.scale = size; apply_all(o)
    m = o.modifiers.new('bevel', 'BEVEL'); m.width = min(size) * 0.25; m.segments = 2; apply_all(o)
    return o

def buckle(name, center, w=0.034, h=0.03, t=0.006):
    """A rectangular frame buckle facing -Y."""
    bars = []
    for dx, dz, sx, sz in ((0, h / 2, w, t), (0, -h / 2, w, t), (-w / 2, 0, t, h), (w / 2, 0, t, h)):
        bars.append(box(f'{name}{len(bars)}', (center[0] + dx, center[1], center[2] + dz), (sx, t * 1.2, sz)))
    from meshlib import join
    return join(bars, name)

def inner_top(body, L):
    o = copy_obj(body, 'inner')
    cx = L['cx']
    keep_faces(o, lambda c, n: L['hip'] - 0.02 < c[2] < L['chin'] - 0.012 and not (c[2] > L['neck'] + 0.005 and c[1] < -0.0 and False))
    inflate(o, lambda p: 0.004 + 0.006 * smoothstep(L['neck'] - 0.03, L['neck'] + 0.03, p[2]))
    return o

def plane_cut(o, point, normal, faces_filter=None, clear=True):
    """Bisect with a plane and (by default) delete everything on the positive side of `normal`."""
    bm = bmesh.new(); bm.from_mesh(o.data); M = o.matrix_world; Mi = M.inverted()
    p = Mi @ Vector(point); n = (Mi.to_3x3().transposed().inverted() @ Vector(normal)).normalized()
    faces = [f for f in bm.faces if faces_filter is None or faces_filter(np.array(M @ f.calc_center_median()), np.array(M.to_3x3() @ f.normal))]
    if faces:
        geom = list({v for f in faces for v in f.verts}) + list({e for f in faces for e in f.edges}) + faces
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=p, plane_no=n, clear_outer=clear)
    loose = [v for v in bm.verts if not v.link_faces]; bmesh.ops.delete(bm, geom=loose, context='VERTS')
    bm.to_mesh(o.data); bm.free(); o.data.update()

def jacket(body, L):
    o = copy_obj(body, 'jacket')
    cx = L['cx']
    keep_faces(o, lambda c, n: L['hip'] + 0.0 < c[2] < L['neck'] + 0.03)
    plane_cut(o, (0, 0, L['hip'] + 0.03), (0, 0, -1))          # clean hem
    plane_cut(o, (0, 0, L['neck'] + 0.012), (0, 0, 1))         # clean neckline
    # Open front: two planes forming a V that widens toward the hem (front faces only).
    top, bottom = L['bust'] + 0.07, L['hip']
    front = lambda c, n: c[1] < -0.01 and abs(c[0] - cx) < 0.16 and c[2] < L['neck'] + 0.02
    half = lambda z: 0.045 + 0.075 * np.clip((top - z) / (top - bottom), 0, 1)
    for side in (-1, 1):
        d = np.array([side * 0.075, 0.0, bottom - top]); n = np.cross(np.array([0, 1.0, 0]), d); n /= np.linalg.norm(n)
        plane_cut(o, (cx + side * 0.045, 0, top), tuple(n), front, clear=False)   # add clean edges only
    # Then remove the faces between the two edges, below the top of the V.
    keep_faces(o, lambda c, n: not (front(c, n) and c[2] < top + 0.004 and abs(c[0] - cx) < half(c[2]) - 1e-4))
    inflate(o, lambda p: 0.011 + 0.006 * smoothstep(0.1, 0.2, abs(p[0] - cx)))
    return o

def collar(body, L):
    """A tall, open stand collar flaring out from the neck base."""
    v = world_verts(body); z0 = L['neck'] - 0.035
    sl = v[np.abs(v[:, 2] - L['neck']) < 0.01]; sl = sl[np.abs(sl[:, 0] - L['cx']) < 0.09]; c = sl.mean(0)
    r0 = np.percentile(np.hypot(sl[:, 0] - c[0], sl[:, 1] - c[1]), 80) + 0.02
    n, rows = 56, 6; verts = []; faces = []
    gap = 1.0    # radians of opening at the front
    for j in range(rows + 1):
        t = j / rows; z = z0 + 0.07 * t; r = r0 + 0.04 * t * t
        for i in range(n + 1):
            a = -math.pi / 2 + gap / 2 + (2 * math.pi - gap) * i / n
            verts.append((c[0] + r * math.cos(a) * 1.05, c[1] + r * math.sin(a), z))
    for j in range(rows):
        for i in range(n):
            a = j * (n + 1) + i; faces.append((a, a + 1, a + n + 2, a + n + 1))
    me = bpy.data.meshes.new('collar'); me.from_pydata(verts, [], faces); me.update()
    o = bpy.data.objects.new('collar', me); bpy.context.scene.collection.objects.link(o)
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:]); bm.to_mesh(me); bm.free()
    return o

PREVIEW_COLORS = {'skin': (0.9, 0.68, 0.56), 'eyeWhite': (0.9, 0.9, 0.88), 'iris': (0.8, 0.5, 0.05), 'hair': (0.3, 0.16, 0.5),
                  'inner': (0.06, 0.06, 0.07), 'jacket': (0.12, 0.5, 0.48), 'straps': (0.03, 0.03, 0.03), 'metal': (0.85, 0.6, 0.1)}

def drape_jacket(jk, colliders, L, frames=45):
    """A short cloth simulation so the jacket settles with gravity folds; shoulders and collar line stay pinned."""
    for c in colliders:
        m = c.modifiers.new('collision', 'COLLISION'); c.collision.thickness_outer = 0.004; c.collision.cloth_friction = 8
    v = world_verts(jk)
    g = jk.vertex_groups.new(name='pin')
    w = smoothstep(L['shoulder'] - 0.06, L['shoulder'] + 0.02, v[:, 2])
    for i, wi in enumerate(w):
        if wi > 0: g.add([i], float(wi), 'REPLACE')
    m = jk.modifiers.new('cloth', 'CLOTH'); s = m.settings
    s.quality = 6; s.mass = 0.2; s.tension_stiffness = 20; s.compression_stiffness = 20; s.bending_stiffness = 0.6
    s.vertex_group_mass = 'pin'; s.pin_stiffness = 1; s.shrink_min = -0.04          # a little extra cloth -> folds
    m.collision_settings.distance_min = 0.004; m.collision_settings.collision_quality = 3
    sc = bpy.context.scene; sc.frame_start = 1; sc.frame_end = frames; m.point_cache.frame_end = frames
    for f in range(1, frames + 1): sc.frame_set(f)
    deps = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(jk.evaluated_get(deps))
    jk.modifiers.clear(); jk.data = me; jk.vertex_groups.clear()
    for c in colliders:
        for mm in list(c.modifiers):
            if mm.type == 'COLLISION': c.modifiers.remove(mm)

# ------------------------------------------------------------------ hair

def long_hair(body, colliders, L, seed=7):
    """Short anime fringe/crown (from humans.anime_hair) plus long locks falling past the shoulders."""
    humans.HEAD_EYE_Z[0] = L['eye']
    parts = humans.anime_hair(body)
    v = world_verts(body); upper = v[v[:, 2] > L['eye'] + 0.04]
    top = v[:, 2].max(); R = (upper[:, 0].max() - upper[:, 0].min()) / 2
    C = np.array([L['cx'], (upper[:, 1].min() + upper[:, 1].max()) / 2, top - R])
    deps = bpy.context.evaluated_depsgraph_get()
    trees = [BVHTree.FromObject(o, deps) for o in [body] + colliders]
    head_tree = BVHTree.FromObject(body, deps)
    rng = np.random.default_rng(seed)

    def head_surface(az, el, lift):
        d = humans.sph(C, R, az, el, 1.0) - C; d /= np.linalg.norm(d)
        hit = head_tree.ray_cast(Vector(C + d * R * 4), Vector(-d))[0]
        return (np.array(hit) if hit is not None else C + d * R) + d * lift

    def clear(p, gap):
        """Push a point out of every collider to at least `gap` from its surface."""
        for _ in range(3):
            moved = False
            for t in trees:
                loc, n, _, dist = t.find_nearest(Vector(p))
                if loc is None: continue
                loc, n = np.array(loc), np.array(n); outside = np.dot(p - loc, n) > 0
                if not outside or dist < gap:
                    p = loc + n * gap; moved = True
            if not moved: break
        return p

    def fall(az, end_z, width, front=False, spread=1.0, th=0.016, curl=0.3):
        a = math.radians(az)
        out = np.array([math.sin(a), -math.cos(a), 0.0])
        pts = [head_surface(az, 62, R * 0.04), head_surface(az, 25, R * 0.09), head_surface(az, -5, R * 0.12)]
        base = pts[-1].copy()
        for k, z in enumerate(np.linspace(L['chin'] - 0.01, end_z, 5)):
            t = (k + 1) / 5
            p = base + out * R * (0.12 + 0.55 * spread * min(1, t * 1.6)) * (1.0 if not front else 0.6)
            if front: p[1] -= 0.045 * min(1, t * 2)          # in front of the shoulder
            p[2] = z
            p[0] += 0.012 * math.sin(k * 1.7 + az)              # gentle wave
            pts.append(clear(p, 0.018))
        # Smooth the path so collision pushes don't create kinks.
        P = np.array(pts)
        for _ in range(2): P[3:-1] = (P[2:-2] + 2 * P[3:-1] + P[4:]) / 4
        parts.append(humans.lock_mesh(f'long{len(parts)}', C, P, width, th, rings=40, curl=curl))

    # Behind the shoulders: a curtain of locks down the back.
    for az in np.arange(105, 256, 13):
        fall(az, L['bust'] - 0.06 - 0.06 * rng.random(), 0.052 + 0.01 * rng.random(), spread=0.9)
    # Over the shoulders, framing the chest.
    for side in (-1, 1):
        fall(side * 62, L['bust'] + 0.01, 0.042, front=True, spread=0.5, curl=0.4)
        fall(side * 78, L['bust'] - 0.04, 0.05, front=True, spread=0.75)
        fall(side * 94, L['bust'] - 0.06, 0.055, spread=1.0)
    for o in parts:
        bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:]); bm.to_mesh(o.data); bm.free()
    return parts
