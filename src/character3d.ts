import * as THREE from 'three';
import { getLightVector } from './lighting';
import type { Ramp, Study } from './types';

/** Parts of the 3D character, each painted with one study material's ramp. */
export const characterParts = ['skin', 'eyeWhite', 'iris', 'pupil', 'catch', 'hair', 'inner', 'jacket', 'straps', 'metal'] as const;
export type CharacterPart = typeof characterParts[number];
/** Which study material colours each part. Eye whites use a fixed near-white. */
export const partMaterial: Record<CharacterPart, string | null> = {
  skin: 'skin', eyeWhite: null, iris: 'eyes', pupil: 'eyes', catch: null, hair: 'hair', inner: 'inner', jacket: 'jacket', straps: 'straps', metal: 'metal',
};
export const EYE_WHITE = '#F3EFEA';

interface MeshData { positions: Float32Array; index: Uint16Array | Uint32Array }

function decodeFlm(buffer: ArrayBuffer, offset: number, length: number): MeshData {
  const view = new DataView(buffer, offset, length);
  if (String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3)) !== 'FLM1') throw new Error('Damaged character part');
  const vertices = view.getUint32(4, true), indices = view.getUint32(8, true), wide = (view.getUint32(12, true) & 1) === 1;
  const min = [0, 1, 2].map(i => view.getFloat32(16 + i * 4, true)), max = [0, 1, 2].map(i => view.getFloat32(28 + i * 4, true));
  const indexOffset = 40 + Math.ceil(vertices * 6 / 4) * 4;
  if (indexOffset + indices * (wide ? 4 : 2) > length || indices % 3) throw new Error('Truncated character part');
  const q = new Uint16Array(buffer.slice(offset + 40, offset + 40 + vertices * 6)), positions = new Float32Array(vertices * 3);
  for (let i = 0; i < q.length; i++) { const a = i % 3; positions[i] = min[a] + (max[a] - min[a]) * q[i] / 65535; }
  const raw = buffer.slice(offset + indexOffset, offset + indexOffset + indices * (wide ? 4 : 2));
  const index = wide ? new Uint32Array(raw) : new Uint16Array(raw);
  for (let i = 0; i < index.length; i++) if (index[i] >= vertices) throw new Error('Invalid character index');
  return { positions, index };
}

/** Decode the 'FLMP' container written by tools/blender/flm.py. */
export function decodeCharacter(buffer: ArrayBuffer): Map<string, MeshData> {
  const view = new DataView(buffer), parts = new Map<string, MeshData>();
  if (buffer.byteLength < 8 || String.fromCharCode(...new Uint8Array(buffer, 0, 4)) !== 'FLMP') throw new Error('The character model is missing or damaged. Reload ArtLab while online.');
  let offset = 8;
  for (let i = 0, count = view.getUint32(4, true); i < count; i++) {
    if (offset + 20 > buffer.byteLength) throw new Error('Truncated character model');
    const name = String.fromCharCode(...new Uint8Array(buffer, offset, 16)).replace(/\0+$/, '');
    const length = view.getUint32(offset + 16, true); offset += 20;
    if (offset + length > buffer.byteLength) throw new Error('Truncated character model');
    parts.set(name, decodeFlm(buffer, offset, length));
    offset += Math.ceil(length / 4) * 4;
  }
  return parts;
}

const toonVertex = /* glsl */`
#include <common>
#include <shadowmap_pars_vertex>
varying vec3 vNormalW; varying vec3 vViewW;
void main() {
  #include <beginnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <project_vertex>
  #include <worldpos_vertex>
  #include <shadowmap_vertex>
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vNormalW = normalize(mat3(modelMatrix) * objectNormal);
  vViewW = normalize(cameraPosition - wp.xyz);
}`;

const toonFragment = /* glsl */`
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
uniform vec3 uShadow, uBase, uHalf, uHigh, uRefl, uLight;
uniform float uStrength, uBounce, uSmooth, uStyle, uValues;
varying vec3 vNormalW; varying vec3 vViewW;
vec3 ramp(float v) {
  // Mirrors sampleRamp() in lighting.ts, so the preview shows exactly the ramp swatches.
  if (abs(v - 0.5) < 1e-4) return uBase;
  if (uSmooth < 0.5) {
    if (uStyle > 1.5 && uStyle < 2.5) return v < 0.5 ? uShadow : v < 0.95 ? uBase : uHigh;
    vec3 t = uStyle > 2.5 ? vec3(.2, .6, .94) : uStyle > 0.5 ? vec3(.28, .65, .9) : vec3(.38, .72, .9);
    return v < t.x ? uShadow : v < t.y ? uBase : v < t.z ? uHalf : uHigh;
  }
  if (uStyle > 1.5 && uStyle < 2.5) {
    if (v < .32) return uShadow; if (v < .5) return mix(uShadow, uBase, (v - .32) / .18);
    if (v < .93) return uBase; return mix(uBase, uHigh, (v - .93) / .07);
  }
  float h = uStyle > 2.5 ? .66 : uStyle > 0.5 ? .82 : .78;
  float k;
  if (v < .5) { k = v / .5; if (uStyle > .5 && uStyle < 1.5) k = k * k * (3. - 2. * k); return mix(uShadow, uBase, k); }
  if (v < h) { k = (v - .5) / (h - .5); if (uStyle > .5 && uStyle < 1.5) k = k * k * (3. - 2. * k); return mix(uBase, uHalf, k); }
  k = (v - h) / (1. - h); if (uStyle > .5 && uStyle < 1.5) k = k * k * (3. - 2. * k); return mix(uHalf, uHigh, k);
}
void main() {
  vec3 n = normalize(vNormalW); if (!gl_FrontFacing) n = -n;
  float lit = 1.0;
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
    DirectionalLightShadow s = directionalLightShadows[0];
    lit = getShadow(directionalShadowMap[0], s.shadowMapSize, s.shadowIntensity, s.shadowBias, s.shadowRadius, vDirectionalShadowCoord[0]);
  #endif
  float diffuse = clamp(dot(n, uLight), 0.0, 1.0);
  float occlusion = (1.0 - lit) * step(0.001, diffuse);
  float amount = (0.5 + (diffuse - 0.5) * uStrength) * (1.0 - occlusion * 0.9 * uStrength);
  // Back light: silhouette edges that face the light catch a rim, as in anime back-lit shots.
  vec3 v = normalize(vViewW);
  float behind = clamp(-dot(uLight, v) * 1.6, 0.0, 1.0);
  vec3 side = uLight - v * dot(uLight, v);
  float facing = length(side) > 1e-4 ? clamp(dot(n, normalize(side)), 0.0, 1.0) : 0.0;
  float edge = smoothstep(0.62, 0.86, 1.0 - clamp(dot(n, v), 0.0, 1.0));
  float rimLight = behind * facing * edge * (1.0 - occlusion);
  amount = mix(amount, 1.0, clamp(rimLight * uStrength * 1.25, 0.0, 1.0));
  vec3 color = ramp(clamp(amount, 0.0, 1.0));
  // Environment bounce in the shadow, strongest toward the silhouette.
  float rim = pow(1.0 - clamp(dot(n, normalize(vViewW)), 0.0, 1.0), 2.0);
  float bounce = uBounce * uStrength * clamp((.35 - amount) / .35, 0.0, 1.0) * .45 * (1.0 - occlusion * .6) * (.55 + 1.3 * rim);
  if (uSmooth < 0.5) bounce = step(.16, bounce) * .9;
  color = mix(color, uRefl, clamp(bounce, 0.0, 1.0));
  if (uValues > 0.5) color = vec3(dot(color, vec3(.2126, .7152, .0722)));
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}`;

const outlineVertex = /* glsl */`
uniform float uWidth;
void main() {
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  vec3 n = normalize(normalMatrix * normal);
  // Constant on-screen width, independent of distance.
  view.xyz += n * uWidth * -view.z;
  gl_Position = projectionMatrix * view;
}`;
const outlineFragment = /* glsl */`
uniform vec3 uInk; uniform float uValues;
void main() { vec3 c = uValues > 0.5 ? vec3(dot(uInk, vec3(.2126, .7152, .0722))) : uInk; gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

const styleIndex = { anime: 0, soft: 1, graphic: 2, luminous: 3 } as const;

interface Ellipsoid { center: THREE.Vector3; radii: THREE.Vector3; neck: number; chin: number }
/** Fit an ellipsoid to the head (the skin above the neck). */
function headEllipsoid(skin?: MeshData): Ellipsoid | null {
  if (!skin) return null;
  const p = skin.positions; let top = -Infinity;
  for (let i = 1; i < p.length; i += 3) top = Math.max(top, p[i]);
  const min = new THREE.Vector3(Infinity, Infinity, Infinity), max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  const headH = 0.24;                       // the anime head is about 24 cm tall on this figure
  for (let i = 0; i < p.length; i += 3) if (p[i + 1] > top - headH * 0.78) { min.min(new THREE.Vector3(p[i], p[i + 1], p[i + 2])); max.max(new THREE.Vector3(p[i], p[i + 1], p[i + 2])); }
  if (!Number.isFinite(min.x)) return null;
  const center = new THREE.Vector3((min.x + max.x) / 2, top - headH * 0.5, (min.z + max.z) / 2);
  const radii = new THREE.Vector3((max.x - min.x) / 2 * 0.8, headH * 0.55, (max.z - min.z) / 2);
  return { center, radii, neck: top - headH * 1.05, chin: top - headH * 0.82 };
}
/** Anime faces read as one simple form: blend face normals toward the head ellipsoid's,
 * so shadows make clean shapes instead of following every bump of the eye sockets and cheeks.
 * The nose still casts a small shadow through the shadow map. */
function animeFaceNormals(geometry: THREE.BufferGeometry, head: Ellipsoid) {
  const pos = geometry.getAttribute('position'), nor = geometry.getAttribute('normal');
  const p = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    const w = THREE.MathUtils.smoothstep(p.y, head.neck, head.chin) * 0.82;
    if (w <= 0) continue;
    e.copy(p).sub(head.center).divide(head.radii).divide(head.radii).normalize();
    n.fromBufferAttribute(nor, i).lerp(e, w).normalize();
    nor.setXYZ(i, n.x, n.y, n.z);
  }
  nor.needsUpdate = true;
}

export class CharacterView {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(22, 1, 0.05, 20);
  private model = new THREE.Group();
  private key = new THREE.DirectionalLight('#ffffff', 1);
  private materials = new Map<CharacterPart, THREE.ShaderMaterial>();
  private outlines = new Map<CharacterPart, THREE.ShaderMaterial>();
  private center = new THREE.Vector3();
  private height = 1;
  private ready = false;
  private error: string | null = null;
  private loading: Promise<void> | null = null;
  onReady?: () => void;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.bias = -0.0004; this.key.shadow.normalBias = 0.012;
    this.scene.add(this.model, this.key, this.key.target, this.camera);
  }

  status() { return { ready: this.ready, error: this.error }; }

  load(url = new URL('models/character.flmp', document.baseURI).href) {
    if (!this.loading) this.loading = fetch(url).then(r => {
      if (!r.ok) throw new Error(`The character model could not be loaded (${r.status}). Check your connection and reload.`);
      return r.arrayBuffer();
    }).then(buffer => { this.build(decodeCharacter(buffer)); this.ready = true; this.onReady?.(); })
      .catch(e => {
        // A network failure surfaces as a bare TypeError ("Failed to fetch"); explain it instead.
        this.error = e instanceof TypeError || !(e instanceof Error) ? 'The 3D character could not be loaded. Check your connection, then reload ArtLab. The 2D painting and Materials still work.' : e.message;
        this.loading = null; this.onReady?.();
      });
    return this.loading;
  }

  private build(parts: Map<string, MeshData>) {
    const box = new THREE.Box3();
    const head = headEllipsoid(parts.get('skin'));
    for (const part of characterParts) {
      const data = parts.get(part); if (!data) continue;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
      geometry.setIndex(new THREE.BufferAttribute(data.index, 1));
      geometry.computeVertexNormals(); geometry.computeBoundingBox(); box.union(geometry.boundingBox!);
      if (head && ['skin', 'eyeWhite', 'iris', 'pupil'].includes(part)) animeFaceNormals(geometry, head);
      const material = new THREE.ShaderMaterial({
        vertexShader: toonVertex, fragmentShader: toonFragment, lights: true,
        uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.lights, {
          uShadow: { value: new THREE.Color() }, uBase: { value: new THREE.Color() }, uHalf: { value: new THREE.Color() },
          uHigh: { value: new THREE.Color() }, uRefl: { value: new THREE.Color() }, uLight: { value: new THREE.Vector3(0, 0, 1) },
          uStrength: { value: .6 }, uBounce: { value: .3 }, uSmooth: { value: 0 }, uStyle: { value: 0 }, uValues: { value: 0 },
        }]),
      });
      const mesh = new THREE.Mesh(geometry, material); mesh.castShadow = part !== 'catch'; mesh.receiveShadow = true; mesh.name = part;
      const width = ['eyeWhite', 'iris', 'pupil', 'catch'].includes(part) ? 0 : part === 'metal' || part === 'straps' ? 0.0011 : 0.0016;
      const outline = new THREE.ShaderMaterial({ vertexShader: outlineVertex, fragmentShader: outlineFragment, side: THREE.BackSide,
        uniforms: { uInk: { value: new THREE.Color('#17131D') }, uWidth: { value: width }, uValues: { value: 0 } } });
      this.materials.set(part, material); this.outlines.set(part, outline);
      this.model.add(mesh);
      if (width > 0) this.model.add(new THREE.Mesh(geometry, outline));
    }
    // Frame from the top of the hair to just above the hem.
    box.getCenter(this.center); this.height = box.max.y - box.min.y;
    for (const child of this.model.children) child.position.sub(this.center);
    const s = Math.max(0.5, Math.max(box.max.x - box.min.x, box.max.z - box.min.z) * 1.2);
    const cam = this.key.shadow.camera; cam.left = -s; cam.right = s; cam.top = s; cam.bottom = -s; cam.near = 0.1; cam.far = 8; cam.updateProjectionMatrix();
  }

  /** Paint the character with the study's ramps (keyed by material id) and its light. */
  render(study: Study, ramps: Map<string, Ramp>, eyeWhite: Ramp, width: number, height: number, pixelRatio = Math.min(devicePixelRatio || 1, 2)) {
    this.renderer.setPixelRatio(pixelRatio);
    const w = Math.max(1, Math.round(width)), h = Math.max(1, Math.round(height));
    const size = this.renderer.getSize(new THREE.Vector2());
    if (size.x !== w || size.y !== h) this.renderer.setSize(w, h, false);
    const background = new THREE.Color(study.light.ambient);
    this.scene.background = study.values ? new THREE.Color().setScalar(background.r * .2126 + background.g * .7152 + background.b * .0722) : background;
    if (!this.ready) { this.renderer.render(this.scene, this.camera); return; }
    this.camera.aspect = w / h;
    // A portrait crop: from just above the hair down to the waist (the upper ~70% of the figure).
    const fitH = this.height * 0.74, fitW = this.height * 0.62, aim = this.height * 0.15;
    const vfov = THREE.MathUtils.degToRad(this.camera.fov);
    const dist = Math.max(fitH / 2 / Math.tan(vfov / 2), fitW / 2 / (Math.tan(vfov / 2) * this.camera.aspect));
    this.camera.position.set(0, aim, dist); this.camera.lookAt(0, aim, 0); this.camera.updateProjectionMatrix();
    this.model.rotation.y = THREE.MathUtils.degToRad(study.turn);
    // The light is fixed to the view, like the handle on screen: x right, y down, z toward you.
    const v = getLightVector(study.light), dir = new THREE.Vector3(v.x, -v.y, v.z).normalize();
    this.key.position.copy(dir).multiplyScalar(4); this.key.target.position.set(0, 0, 0);
    const strength = Math.max(0, Math.min(1, study.light.strength));
    this.key.castShadow = strength > 0;
    for (const part of characterParts) {
      const m = this.materials.get(part); if (!m) continue;
      const id = partMaterial[part];
      let r = id ? ramps.get(id) ?? eyeWhite : eyeWhite;
      if (part === 'pupil') { const d = (hex: string) => '#' + new THREE.Color(hex).lerp(new THREE.Color('#0B0910'), .72).getHexString(); r = { base: d(r.base), shadow: d(r.shadow), halftone: d(r.halftone), highlight: d(r.highlight), reflected: d(r.reflected) }; }
      const u = m.uniforms;
      (u.uShadow.value as THREE.Color).set(r.shadow); (u.uBase.value as THREE.Color).set(r.base); (u.uHalf.value as THREE.Color).set(r.halftone);
      (u.uHigh.value as THREE.Color).set(r.highlight); (u.uRefl.value as THREE.Color).set(r.reflected);
      (u.uLight.value as THREE.Vector3).copy(dir);
      // Catchlights are painted highlights: always the flat eye-white, never shaded.
      u.uStrength.value = part === 'catch' ? 0 : strength; u.uBounce.value = study.light.bounce;
      u.uSmooth.value = study.shading === 'smooth' ? 1 : 0; u.uStyle.value = styleIndex[study.shadowStyle];
      u.uValues.value = study.values ? 1 : 0;
      const o = this.outlines.get(part)!;
      // Ink: a deep version of the material's shadow, as anime line art often uses.
      (o.uniforms.uInk.value as THREE.Color).set(r.shadow).multiplyScalar(.28).lerp(new THREE.Color('#17131D'), .45);
      o.uniforms.uValues.value = study.values ? 1 : 0;
    }
    this.renderer.render(this.scene, this.camera);
  }

  /** Which part is under a point of the last render (CSS pixels), and that pixel's displayed colour.
   * Used by tests and diagnostics; reads back immediately after a render, in the same task. */
  probe(x: number, y: number, width: number, height: number): { part: string | null; rgb: [number, number, number] } {
    const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(x / width * 2 - 1, -(y / height) * 2 + 1), this.camera);
    const hit = ray.intersectObjects(this.model.children.filter(o => o instanceof THREE.Mesh && (o as THREE.Mesh).material instanceof THREE.ShaderMaterial && (o as THREE.Mesh).material !== undefined && !this.outlinesSet.has((o as THREE.Mesh).material as THREE.ShaderMaterial)), false)[0];
    const gl = this.renderer.getContext(), ratio = this.renderer.getPixelRatio(), px = new Uint8Array(4);
    gl.readPixels(Math.round(x * ratio), Math.round((height - y) * ratio), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return { part: hit?.object.name || null, rgb: [px[0], px[1], px[2]] };
  }
  private get outlinesSet() { return new Set(this.outlines.values()); }

  /** Screen-space centre and handle radius of the figure, for the light handle. */
  frame(width: number, height: number) { return { x: width / 2, y: height * 0.56, radius: Math.min(width * 0.46, height * 0.5) }; }

  /** Render a square export without interface overlays. */
  exportCanvas(study: Study, ramps: Map<string, Ramp>, eyeWhite: Ramp, size: number): HTMLCanvasElement {
    const old = this.renderer.getSize(new THREE.Vector2()), ratio = this.renderer.getPixelRatio();
    this.render(study, ramps, eyeWhite, size, size, 1);
    const out = document.createElement('canvas'); out.width = size; out.height = size;
    out.getContext('2d')!.drawImage(this.canvas, 0, 0, size, size);
    this.renderer.setPixelRatio(ratio); this.renderer.setSize(old.x, old.y, false);
    return out;
  }

  dispose() {
    this.model.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    for (const m of [...this.materials.values(), ...this.outlines.values()]) m.dispose();
    this.renderer.dispose();
  }
}
