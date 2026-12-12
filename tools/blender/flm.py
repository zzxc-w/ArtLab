"""Write FoldLight mesh files (.flm): compact, quantized, indexed triangle meshes.

Layout (little endian):
  'FLM1' | u32 vertexCount | u32 indexCount | u32 flags (bit 0: 32-bit indices)
  f32 min[3] | f32 max[3] | u16 position[3 * vertexCount] (pad to 4 bytes) | u16/u32 index[indexCount]
Coordinates are written Y-up (three.js), with the reference facing +Z.
"""
import struct, numpy as np, bpy, bmesh
from meshlib import world_verts

def mesh_arrays(objs):
    P, I, base = [], [], 0
    deps = bpy.context.evaluated_depsgraph_get()
    for o in objs:
        ev = o.evaluated_get(deps); me = ev.to_mesh()
        bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.triangulate(bm, faces=bm.faces[:])
        bm.verts.ensure_lookup_table()
        M = np.array(o.matrix_world)
        v = np.array([tuple(x.co) for x in bm.verts]) @ M[:3, :3].T + M[:3, 3]
        f = np.array([[x.index for x in face.verts] for face in bm.faces])
        if np.linalg.det(M[:3, :3]) < 0: f = f[:, ::-1]
        P.append(v); I.append(f + base); base += len(v)
        bm.free(); ev.to_mesh_clear()
    v = np.vstack(P); f = np.vstack(I)
    return np.stack([v[:, 0], v[:, 2], -v[:, 1]], 1), f   # Blender Z-up/-Y front -> Y-up/+Z front

def write(path, objs=None, arrays=None):
    v, f = arrays if arrays is not None else mesh_arrays(objs)
    mn, mx = v.min(0), v.max(0); span = np.maximum(mx - mn, 1e-9)
    q = np.round((v - mn) / span * 65535).astype('<u2')
    wide = len(v) > 65535
    with open(path, 'wb') as out:
        out.write(b'FLM1' + struct.pack('<III', len(v), f.size, 1 if wide else 0))
        out.write(struct.pack('<6f', *mn, *mx)); out.write(q.tobytes())
        if q.nbytes % 4: out.write(b'\0' * (4 - q.nbytes % 4))
        out.write(f.astype('<u4' if wide else '<u2').tobytes())
    return len(v), len(f)

def write_parts(path, parts):
    """'FLMP' container: u32 count, then per part: 16-byte ASCII name, u32 length, FLM1 bytes (padded to 4)."""
    import io, os, tempfile
    blobs = []
    for name, objs in parts.items():
        tmp = tempfile.mktemp(suffix='.flm'); n = write(tmp, objs)
        data = open(tmp, 'rb').read(); os.remove(tmp)
        blobs.append((name, data)); print('part', name, n)
    with open(path, 'wb') as out:
        out.write(b'FLMP' + struct.pack('<I', len(blobs)))
        for name, data in blobs:
            out.write(name.encode('ascii')[:16].ljust(16, b'\0') + struct.pack('<I', len(data)) + data)
            if len(data) % 4: out.write(b'\0' * (4 - len(data) % 4))
