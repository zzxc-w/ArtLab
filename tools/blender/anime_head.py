"""Deform Blender Studio's stylized head base mesh (CC0) toward anime proportions."""
import bpy, numpy as np
from meshlib import world_verts, set_world_verts, adjacency, taubin, gauss, smoothstep

def animeize(head, eyes, params=None):
    p = dict(nose=0.9, mouth=0.85, lids=0.45, jaw=0.2, lower=0.12, cranium=1.05, eye=1.16, brow=0.6, eye_back=0.006)
    if params: p.update(params)
    v = world_verts(head)
    cx = (v[:, 0].min() + v[:, 0].max()) / 2
    ev = [world_verts(e) for e in eyes]
    ec = [e.mean(0) for e in ev]
    eye_z = float(np.mean([c[2] for c in ec])); half = abs(ec[0][0] - ec[1][0]) / 2
    near = np.abs(v[:, 2] - eye_z) < 0.12 * (abs(ec[0][0] - ec[1][0]) / 0.088)
    nose_i = np.where(near)[0][v[near, 1].argmin()]; nose = v[nose_i]
    scale = half / 0.044                                  # 1.0 for the stylized head asset
    H = 0.375 * scale
    chin_z = eye_z - 0.135 * scale
    nk = v[np.abs(v[:, 2] - (chin_z - 0.05 * scale)) < 0.01 * scale]
    neck_y = float(nk[:, 1].mean()) if len(nk) else float(v[:, 1].mean())
    front = smoothstep(nose[1] + 0.13 * scale, nose[1] + 0.06 * scale, v[:, 1])  # 0 at the back, 1 on the face
    face = smoothstep(chin_z - 0.04 * scale, chin_z + 0.01 * scale, v[:, 2])
    front = front * face
    xz = v[:, [0, 2]]
    # Flatten realistic relief: keep only part of the nose, lips and nasolabial detail.
    s = taubin(v, adjacency(head.data), 60)
    detail = v - s
    m_nose = gauss(xz, (cx, nose[2] + 0.004 * scale), (0.05 * scale, 0.05 * scale))
    m_mouth = gauss(xz, (cx, nose[2] - 0.045 * scale), (0.065 * scale, 0.035 * scale))
    m_lids = sum(gauss(xz, (c[0], c[2]), (0.05 * scale, 0.04 * scale)) for c in ec)
    m_brow = sum(gauss(xz, (c[0], eye_z + 0.045 * scale), (0.05 * scale, 0.022 * scale)) for c in ec)
    k = np.clip(p['nose'] * m_nose + p['mouth'] * m_mouth + p['brow'] * m_brow + p['lids'] * m_lids, 0, 0.95) * front
    v = v - detail * k[:, None]
    # Shrink the nose protrusion further toward the cheek plane.
    v[:, 1] += (s[:, 1] - v[:, 1]) * 0.35 * m_nose * front
    # Narrow the nostril wings and mouth toward the centre line.
    v[:, 0] = cx + (v[:, 0] - cx) * (1 - 0.35 * m_nose * front - 0.25 * m_mouth * front)
    def deform(x):
        x = x.copy()
        # Narrow toward the chin, then return to the original neck/body width.
        below = smoothstep(eye_z, chin_z, x[:, 2]) * (1 - smoothstep(chin_z - 0.03 * scale, chin_z - 0.14 * scale, x[:, 2]))
        x[:, 0] = cx + (x[:, 0] - cx) * (1 - p['jaw'] * below ** 0.8)
        # Shorten the lower face by moving everything above the chin down onto the neck.
        x[:, 2] -= p['lower'] * np.clip(np.minimum(x[:, 2], eye_z) - chin_z, 0, None)
        above = smoothstep(eye_z - 0.02, eye_z + 0.12, x[:, 2])
        c = np.array([cx, x[:, 1].mean(), eye_z - p['lower'] * (eye_z - chin_z)])
        x = c + (x - c) * (1 + (p['cranium'] - 1) * above)[:, None]
        for e in ec:                                      # larger eye openings
            ez = e[2] - p['lower'] * (eye_z - chin_z)
            w = gauss(x[:, [0, 2]], (e[0], ez), (0.06 * scale, 0.05 * scale))[:, None]
            x = x + (x - [e[0], x[:, 1].mean(), ez]) * w * (p['eye'] - 1) * np.array([1, 0, 1])
        if p.get('head_scale', 1) != 1:                  # anime heads are large relative to the body
            hw = smoothstep(chin_z - 0.07 * scale, chin_z + 0.01 * scale, x[:, 2])[:, None]
            pivot = np.array([cx, neck_y, chin_z - 0.07 * scale])
            x = x + (x - pivot) * hw * (p['head_scale'] - 1)
        return x
    set_world_verts(head, deform(v))
    for e, ve in zip(eyes, ev):
        c = ve.mean(0); moved = deform(c[None])[0]
        set_world_verts(e, moved + (ve - c) * np.array([p['eye'], 1.0, p['eye']]) + [0, p['eye_back'], 0])
