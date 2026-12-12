"""Build FoldLight's figure references from Blender Studio's Human Base Meshes bundle (CC0)."""
import bpy, bmesh, numpy as np, math
from meshlib import world_verts, set_world_verts, smoothstep, gauss, join, apply_all, subdivide, shade_smooth
from anime_head import animeize

def isolate(names):
    objs = [bpy.data.objects[n] for n in names]
    for o in list(bpy.context.scene.objects):
        o.hide_render = o not in objs
    for o in objs:
        for m in list(o.modifiers):
            if m.type in ('MASK', 'ARMATURE'): o.modifiers.remove(m)
        for c in o.constraints: o.constraints.remove(c)
    return objs

def detach(o):
    """Bake the world transform and drop parenting so later joins stay in place."""
    mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
    apply_all(o); return o

def bisect_keep_above(o, z, fill=True):
    bm = bmesh.new(); bm.from_mesh(o.data)
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    res = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(0, 0, z), plane_no=(0, 0, 1), clear_inner=True)
    if fill:
        edges = [e for e in res['geom_cut'] if isinstance(e, bmesh.types.BMEdge)]
        f = bmesh.ops.holes_fill(bm, edges=edges, sides=0)
        bmesh.ops.triangulate(bm, faces=f['faces'])
    bm.to_mesh(o.data); bm.free(); o.data.update()

def anime_head(prefix='GEO-head_stylized'):
    head, el, er = [detach(o) for o in isolate([prefix, prefix + '.eye.L', prefix + '.eye.R'])]
    animeize(head, [el, er])
    HEAD_EYE_Z[0] = float(world_verts(el)[:, 2].mean())
    return [head, el, er]

def anime_bust(prefix='GEO-body_female_stylized'):
    body, el, er = [detach(o) for o in isolate([prefix, prefix + '.eye.L', prefix + '.eye.R'])]
    v = world_verts(body)
    animeize(body, [el, er], dict(head_scale=1.1))
    v = world_verts(body)
    eye_z = (world_verts(el)[:, 2].mean())
    # Cut through the upper chest so the shoulders and upper arms read as a portrait bust.
    bisect_keep_above(body, eye_z - 0.36)
    vv = world_verts(body); mid = (vv[:, 0].min() + vv[:, 0].max()) / 2
    bisect_keep_inside_x(body, mid - 0.175, mid + 0.175)
    # Slimmer anime neck and shoulders, without changing the head.
    v = world_verts(body); cx = (v[:, 0].min() + v[:, 0].max()) / 2
    neck = gauss(v[:, [2]], [eye_z - 0.2], [0.05])
    v[:, 0] = cx + (v[:, 0] - cx) * (1 - 0.1 * neck); set_world_verts(body, v)
    return [body, el, er]

def relaxed_hand(name='Hand - Stylized '):
    hand = detach(isolate([name])[0])
    v = world_verts(hand)
    top, bottom = v[:, 2].max(), v[:, 2].min(); L = top - bottom
    cx = (v[:, 0].min() + v[:, 0].max()) / 2
    knuckle = bottom + 0.42 * L
    yc = v[:, 1].mean()
    # Thumb is on +x; keep it out of the finger curl.
    thumb = smoothstep(cx + 0.03, cx + 0.045, v[:, 0]) * smoothstep(bottom + 0.2 * L, bottom + 0.32 * L, v[:, 2])
    out = v.copy()
    # Per-finger curl, increasing from index to little finger (x decreasing).
    curl = np.interp(v[:, 0], [v[:, 0].min(), cx + 0.03], [0.95, 0.5])
    s = np.clip(knuckle - v[:, 2], 0, None)
    R = L * 0.42 / np.maximum(curl, 1e-3)
    phi = s / R; h = (v[:, 1] - yc) * PALM
    bent_z = knuckle - (R - h) * np.sin(phi)
    bent_y = yc + PALM * (R - (R - h) * np.cos(phi))
    w = (1 - thumb)
    mask = s > 0
    out[mask, 2] = v[mask, 2] * (1 - w[mask]) + bent_z[mask] * w[mask]
    out[mask, 1] = v[mask, 1] * (1 - w[mask]) + bent_y[mask] * w[mask]
    # Gentle palm cup.
    out[:, 1] += PALM * 0.012 * gauss(v[:, [0, 2]], (cx, knuckle + 0.04), (0.06, 0.06))
    set_world_verts(hand, out)
    return [hand]

PALM = 1

def bisect_keep_inside_x(o, x0, x1):
    bm = bmesh.new(); bm.from_mesh(o.data)
    for x, n in ((x0, (-1, 0, 0)), (x1, (1, 0, 0))):
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        res = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(x, 0, 0), plane_no=n, clear_outer=True)
        edges = [e for e in res['geom_cut'] if isinstance(e, bmesh.types.BMEdge)]
        f = bmesh.ops.holes_fill(bm, edges=edges, sides=0); bmesh.ops.triangulate(bm, faces=f['faces'])
    bm.to_mesh(o.data); bm.free(); o.data.update()

def catmull(points, n):
    P = np.asarray(points, float); P = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]])
    out = []
    for t in np.linspace(0, 1, n):
        x = t * (len(P) - 3); i = min(int(x), len(P) - 4); f = x - i
        a, b, c, d = P[i:i + 4]
        out.append(0.5 * (2 * b + (-a + c) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (-a + 3 * b - 3 * c + d) * f ** 3))
    return np.array(out)

def lock_mesh(name, center, path, width, thickness, rings=28, sides=14, curl=0.0):
    """A tapered, lens-shaped hair lock whose flat side faces away from the head."""
    c = catmull(path, rings)
    verts, faces = [], []
    for i, p in enumerate(c):
        t = i / (rings - 1)
        T = c[min(i + 1, rings - 1)] - c[max(i - 1, 0)]; T /= np.linalg.norm(T)
        n = p - center; n -= T * n.dot(T); n /= np.linalg.norm(n)
        B = np.cross(T, n)
        taper = math.sin(math.pi * min(1, t * 0.9 + 0.1)) ** 0.5 * (1 - t) ** 0.55 if t > 0 else 0.35
        w = width * max(taper, 0.0); th = thickness * max(taper, 0.0) + 0.0015
        for k in range(sides):
            a = 2 * math.pi * k / sides
            # A crescent cross-section: the outer face is fuller than the inner one.
            bulge = th * (math.sin(a) * (1.0 if math.sin(a) > 0 else 0.55))
            sway = curl * w * 0.35 * math.cos(a) ** 2
            verts.append(p + B * w * math.cos(a) + n * (bulge + sway))
    for i in range(rings - 1):
        for k in range(sides):
            a, b = i * sides + k, i * sides + (k + 1) % sides
            faces.append((a, b, b + sides, a + sides))
    tip = len(verts); verts.append(c[-1] + (c[-1] - c[-2]) * 0.6)
    faces += [((rings - 1) * sides + k, (rings - 1) * sides + (k + 1) % sides, tip) for k in range(sides)]
    root = len(verts); verts.append(c[0])
    faces += [((k + 1) % sides, k, root) for k in range(sides)]
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in verts], [], faces); me.update()
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    for poly in me.polygons: poly.use_smooth = True
    return o

def sph(center, R, az, el, r=1.0):
    az, el = math.radians(az), math.radians(el)
    # Blender: -Y is the face direction, +Z is up.
    return center + R * r * np.array([math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)])

def anime_hair(head):
    """Bob-length anime hair: a shell cap plus pointed fringe, side and back locks."""
    v = world_verts(head)
    eye_z = HEAD_EYE_Z[0]
    top = v[:, 2].max(); cx = (v[:, 0].min() + v[:, 0].max()) / 2
    upper = v[v[:, 2] > eye_z + 0.075 * (top - eye_z) / 0.16]          # above the ears
    R = (upper[:, 0].max() - upper[:, 0].min()) / 2
    C = np.array([cx, (upper[:, 1].min() + upper[:, 1].max()) / 2, top - R])
    print('hair sphere', C, R, 'eye', eye_z)
    parts = []
    # Cap: the cranium pushed outward, trimmed at a hairline.
    cap = head.copy(); cap.data = head.data.copy(); bpy.context.scene.collection.objects.link(cap)
    cv = world_verts(cap)
    bm = bmesh.new(); bm.from_mesh(cap.data); bm.verts.ensure_lookup_table()
    d = cv - C; dn = d / np.linalg.norm(d, axis=1)[:, None]
    face_dir = -dn[:, 1]                      # 1 toward the face
    hairline = eye_z + R * (0.42 * np.clip(face_dir, 0, 1) - 0.55 * np.clip(-face_dir, 0, 1) + 0.12)
    remove = [bm.verts[i] for i in range(len(cv)) if cv[i, 2] < hairline[i]]
    bmesh.ops.delete(bm, geom=remove, context='VERTS'); bm.to_mesh(cap.data); bm.free()
    cv = world_verts(cap); d = cv - C
    cv = cv + d / np.linalg.norm(d, axis=1)[:, None] * 0.03 * R
    set_world_verts(cap, cv)
    sol = cap.modifiers.new('thick', 'SOLIDIFY'); sol.thickness = R * 0.05; sol.offset = -1
    apply_all(cap); parts.append(cap)
    L = R / 0.15  # lengths below are written for R≈0.15
    from mathutils.bvhtree import BVHTree
    from mathutils import Vector
    deps = bpy.context.evaluated_depsgraph_get()
    tree = BVHTree.FromObject(head, deps)
    def surface(p, r):
        # Ray from far outside back toward the centre: first hit is the head's outer surface.
        d = (p - C) / np.linalg.norm(p - C)
        hit = tree.ray_cast(Vector(C + d * R * 4), Vector(-d))[0]
        base = np.array(hit) if hit is not None else p
        return base + d * R * (0.045 + (r - 1.0) * 0.9)
    def el_for(z, r):                          # elevation that reaches height z
        return math.degrees(math.asin(max(-1, min(1, (z - C[2]) / (R * r)))))
    def lock(az, els, rs, width, th=0.022, curl=0.0, sway=0.0):
        # Negative-free trick: values below -100 are absolute heights given as (z - 1000).
        els = [el_for(e + 1000, r) if e < -100 else e for e, r in zip(els, rs)]
        pts = [surface(sph(C, R, az + sway * i, e, 1.0), r) for i, (e, r) in enumerate(zip(els, rs))]
        parts.append(lock_mesh(f'lock{len(parts)}', C, pts, width * L, th * L, curl=curl))
    # Fringe: overlapping pointed clumps ending at brow / upper-eye level.
    brow = eye_z + 0.042 * R / 0.12 - 1000
    for az, drop, w, sw in [(-34, .004, .05, 4), (-17, -.006, .055, 2), (0, -.012, .058, 0), (15, -.004, .054, -3), (31, .006, .05, -5), (-47, -.03, .042, 3), (46, -.028, .042, -3)]:
        lock(az, [75, 50, 25, brow + drop + .02, brow + drop], [1.0, 1.05, 1.08, 1.07, 1.03], w, curl=0.4, sway=sw)
    # Side locks framing the face, down to the jaw.
    for side in (-1, 1):
        jaw = eye_z - 0.11 * R / 0.12 - 1000
        lock(side * 60, [65, 30, 0, jaw + .05, jaw], [1.0, 1.06, 1.1, 1.06, 1.0], .05, curl=0.3, sway=side * 5)
        lock(side * 76, [62, 25, -10, jaw + .04, jaw - .012], [1.0, 1.07, 1.12, 1.08, 1.0], .055, curl=0.3, sway=side * 3)
    # Back and sides: a bob that tucks in toward the nape.
    for az in list(range(95, 270, 22)):
        a = az if az <= 180 else az - 360
        nape = eye_z - 0.1 * R / 0.12 - 1000
        lock(a, [58, 25, -10, nape + .04, nape], [1.0, 1.07, 1.1, 1.05, 0.95], .065, curl=0.25)
    for az in range(-160, 180, 40):
        lock(az, [86, 70, 50, 32], [1.0, 1.04, 1.06, 1.05], .065, th=.018)
    return parts

HEAD_EYE_Z = [0.0]
