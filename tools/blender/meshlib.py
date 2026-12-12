"""Shared helpers for FoldLight's Blender build scripts (run with the `bpy` module)."""
import bpy, bmesh, numpy as np, math, mathutils

def world_verts(o):
    M = np.array(o.matrix_world)
    co = np.empty(len(o.data.vertices) * 3); o.data.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    return co @ M[:3, :3].T + M[:3, 3]

def set_world_verts(o, v):
    Mi = np.array(o.matrix_world.inverted())
    local = v @ Mi[:3, :3].T + Mi[:3, 3]
    o.data.vertices.foreach_set('co', local.ravel()); o.data.update()

def adjacency(mesh):
    e = np.empty(len(mesh.edges) * 2, dtype=np.int64); mesh.edges.foreach_get('vertices', e)
    return e.reshape(-1, 2)

def taubin(v, edges, iterations=40, lam=0.5, mu=-0.53):
    n = len(v); deg = np.bincount(edges.ravel(), minlength=n).astype(float)[:, None]
    def step(x, f):
        acc = np.zeros_like(x); np.add.at(acc, edges[:, 0], x[edges[:, 1]]); np.add.at(acc, edges[:, 1], x[edges[:, 0]])
        return x + f * (acc / np.maximum(deg, 1) - x)
    x = v.copy()
    for _ in range(iterations): x = step(step(x, lam), mu)
    return x

def gauss(p, c, r):
    d = (p - np.asarray(c)) / np.asarray(r)
    return np.exp(-np.sum(d * d, axis=1))

def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

def clean_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def join(objs, name):
    for o in bpy.context.view_layer.objects: o.select_set(False)
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = name; return o

def apply_all(o):
    bpy.context.view_layer.objects.active = o
    for o2 in bpy.context.view_layer.objects: o2.select_set(o2 == o)
    bpy.ops.object.convert(target='MESH')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

def subdivide(o, levels=1):
    m = o.modifiers.new('sub', 'SUBSURF'); m.levels = levels; m.render_levels = levels
    apply_all(o)

def shade_smooth(o, auto_angle=None):
    o.data.shape_keys and None
    for p in o.data.polygons: p.use_smooth = True
    if auto_angle is not None:
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.shade_auto_smooth(angle=math.radians(auto_angle))
        apply_all(o)

def triangle_count(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)

def decimate_to(o, triangles):
    t = triangle_count(o)
    if t <= triangles: return
    m = o.modifiers.new('dec', 'DECIMATE'); m.ratio = triangles / t; m.use_collapse_triangulate = True
    apply_all(o)

def export_glb(objs, path):
    """Export meshes as one GLB, Y-up, positions/normals only (FoldLight supplies its own materials)."""
    for o in bpy.context.view_layer.objects: o.select_set(o in objs)
    for o in objs: o.data.materials.clear()
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_texcoord=False,
        export_normals=True, export_materials='NONE', export_colors=False, export_yup=True, export_apply=True,
        export_morph=True, export_morph_normal=True, export_animations=False, export_skins=False,
        export_draco_mesh_compression_enable=False)
