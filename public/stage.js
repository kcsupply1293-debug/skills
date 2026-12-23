// Draws a shot at time t, from a 3D set or a photo, then grades it.
import * as THREE from './vendor/three.module.min.js';
import { isFrozen, photoRig, rig } from './moves.js';
import { SETS } from './sets.js';

export const RATIOS = { '16:9': [1280, 720], '9:16': [720, 1280], '1:1': [960, 960], '21:9': [1280, 548] };

export const LOOKS = [
  { id: 'natural', name: 'Natural', sat: 1, contrast: 1, shadow: [1, 1, 1], light: [1, 1, 1], grain: 0.012, vignette: 0.16 },
  { id: 'print', name: 'Warm print', sat: 1.06, contrast: 1.1, shadow: [1.05, 0.98, 0.95], light: [1.07, 1.01, 0.88], grain: 0.03, vignette: 0.3 },
  { id: 'bleach', name: 'Bleach bypass', sat: 0.42, contrast: 1.35, shadow: [0.97, 1, 1.03], light: [1.02, 1.01, 0.97], grain: 0.045, vignette: 0.34 },
  { id: 'cold', name: 'Cold night', sat: 0.8, contrast: 1.12, shadow: [0.8, 0.98, 1.25], light: [0.92, 1, 1.09], grain: 0.03, vignette: 0.4 },
  { id: 'mono', name: 'Black and white', sat: 0, contrast: 1.22, shadow: [1, 1, 1], light: [1, 1, 1], grain: 0.05, vignette: 0.3 },
];

const quadVertex = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const gradeFragment = `varying vec2 vUv; uniform sampler2D tex; uniform float sat, contrast, grain, vignette, seed, exposure, film;
uniform vec3 shadowTint, lightTint;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + seed) * 43758.5453); }
vec3 curve(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14), 0., 1.); }
vec3 toSrgb(vec3 c){ return mix(1.055*pow(max(c, 0.), vec3(1./2.4))-.055, c*12.92, step(c, vec3(.0031308))); }
void main(){
  vec3 c = texture2D(tex, vUv).rgb * exposure;
  c = toSrgb(mix(clamp(c, 0., 1.), curve(c * .8), film));
  float l = dot(c, vec3(.2126, .7152, .0722));
  c = mix(vec3(l), c, sat) * mix(shadowTint, lightTint, smoothstep(.1, .8, l));
  c = (c - .5) * contrast + .5;
  c *= 1. - vignette * smoothstep(.35, .95, length(vUv - .5) * 1.25);
  c += (hash(gl_FragCoord.xy) - .5) * grain * 2.;
  gl_FragColor = vec4(c, 1.);
}`;

/** Guesses depth for a photo: the marked subject is nearest, then the ground, then everything else. */
function depthTexture(image, focus) {
  const N = 128, c = document.createElement('canvas');
  c.width = c.height = N;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.filter = 'blur(3px)';
  x.drawImage(image, 0, 0, N, N);
  const px = x.getImageData(0, 0, N, N).data;
  const aspect = image.width / image.height;
  const lum = (i) => (px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11) / 255;
  const f = (Math.floor(focus.y * (N - 1)) * N + Math.floor(focus.x * (N - 1))) * 4;
  const data = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = (j * N + i) * 4, u = i / (N - 1), v = j / (N - 1);
    const dx = (u - focus.x) * Math.max(1, aspect), dy = (v - focus.y) * Math.max(1, 1 / aspect) * (v > focus.y ? 0.55 : 1);
    const near = Math.exp(-(dx * dx + dy * dy) / 0.055);
    const alike = Math.exp(-(((px[k] - px[f]) ** 2 + (px[k + 1] - px[f + 1]) ** 2 + (px[k + 2] - px[f + 2]) ** 2) / 9000));
    const floor = Math.max(0, (v - 0.55) / 0.45) ** 1.3;
    data[(N - 1 - j) * N + i] = Math.min(1, near * (0.72 + 0.28 * alike) + floor * 0.55 + (1 - lum(k)) * 0.06);
  }
  // Two box blurs, so the surface bends and never tears.
  for (let pass = 0; pass < 2; pass++) {
    const src = data.slice();
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      let sum = 0, n = 0;
      for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) {
        const q = Math.min(N - 1, Math.max(0, j + b)) * N + Math.min(N - 1, Math.max(0, i + a));
        sum += src[q]; n++;
      }
      data[j * N + i] = sum / n;
    }
  }
  return data;
}

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(1);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.05, 400);
    this.target = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, samples: 4 });
    this.grade = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, vertexShader: quadVertex, fragmentShader: gradeFragment,
      uniforms: {
        tex: { value: this.target.texture }, sat: { value: 1 }, contrast: { value: 1 }, grain: { value: 0 }, vignette: { value: 0 },
        seed: { value: 0 }, exposure: { value: 1 }, film: { value: 1 },
        shadowTint: { value: new THREE.Vector3(1, 1, 1) }, lightTint: { value: new THREE.Vector3(1, 1, 1) },
      },
    });
    this.post = new THREE.Scene();
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.grade);
    quad.frustumCulled = false;
    this.post.add(quad);
    this.flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.sets = new Map();
    this.photo = null;
    this.setRatio('16:9');
  }

  setRatio(ratio) {
    const [w, h] = RATIOS[ratio];
    if (this.canvas.width === w && this.canvas.height === h && this.ratio) return;
    this.ratio = ratio;
    this.renderer.setSize(w, h, false);
    this.target.setSize(w, h);
  }

  setPhoto(image, focus = { x: 0.5, y: 0.45 }) {
    if (this.photo) {
      this.photo.map.dispose();
      this.photo.depth.dispose();
      this.photo.mesh.geometry.dispose();
      this.photo.mesh.material.dispose();
    }
    const map = new THREE.Texture(image);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.MirroredRepeatWrapping;
    map.anisotropy = 8;
    map.needsUpdate = true;
    const depth = new THREE.DataTexture(depthTexture(image, focus), 128, 128, THREE.RedFormat, THREE.FloatType);
    depth.wrapS = depth.wrapT = THREE.MirroredRepeatWrapping;
    depth.needsUpdate = true;
    // The plane runs well past the photo; mirrored edges fill what the camera would otherwise see beyond it.
    const material = new THREE.ShaderMaterial({
      uniforms: { map: { value: map }, depth: { value: depth }, relief: { value: 0.42 } },
      vertexShader: `uniform sampler2D depth; uniform float relief; varying vec2 vUv;
        void main(){ vUv = (uv - .5) * 3. + .5; vec3 p = position; p.z += (texture2D(depth, vUv).r - .5) * relief;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
      fragmentShader: 'uniform sampler2D map; varying vec2 vUv; void main(){ gl_FragColor = vec4(texture2D(map, vUv).rgb, 1.); }',
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3, 3, 240, 240), material);
    mesh.frustumCulled = false;
    const scene = new THREE.Scene();
    scene.add(mesh);
    this.photo = { image, map, depth, mesh, scene, focus };
  }

  /** Maps a click on the frame (0 to 1 from the top left) to a point on the photo. */
  photoPoint(fx, fy) {
    const frame = this.canvas.width / this.canvas.height, aspect = this.photo.image.width / this.photo.image.height;
    const clamp = (v) => Math.min(1, Math.max(0, v));
    return {
      x: clamp(0.5 + (fx - 0.5) * Math.min(1, frame / aspect)),
      y: clamp(0.5 + (fy - 0.5) * Math.min(1, aspect / frame)),
    };
  }

  /** @param shot { source, move, second, strength, seconds, look }  @param t 0 to 1 */
  draw(shot, t, frame = 0) {
    const look = LOOKS.find((l) => l.id === shot.look) ?? LOOKS[0];
    const u = this.grade.uniforms;
    u.sat.value = look.sat; u.contrast.value = look.contrast; u.vignette.value = look.vignette; u.grain.value = look.grain;
    u.shadowTint.value.fromArray(look.shadow); u.lightTint.value.fromArray(look.light);
    u.seed.value = (frame * 7.13) % 97;
    const isPhoto = shot.source === 'photo' && this.photo;
    u.film.value = isPhoto ? 0 : 1;
    const scene = isPhoto ? this.#posePhoto(shot, t) : this.#poseSet(shot, t, u);
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(scene, this.camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.post, this.flat);
  }

  #poseSet(shot, t, u) {
    const def = SETS.find((s) => s.id === shot.source) ?? SETS[0];
    if (!this.sets.has(def.id)) this.sets.set(def.id, def.build());
    const set = this.sets.get(def.id);
    u.exposure.value = set.exposure;
    set.update(isFrozen(shot) ? 1.7 : 1 + t * shot.seconds);
    const r = rig(shot, t), cam = this.camera;
    cam.aspect = this.canvas.width / this.canvas.height;
    // Keep the subject's size steady in tall frames by treating fov as the shorter side's angle.
    cam.fov = cam.aspect < 1 ? Math.min(120, (Math.atan(Math.tan((r.fov * Math.PI) / 360) * Math.min(1.35, 1 / cam.aspect)) * 360) / Math.PI) : r.fov;
    cam.near = 0.05;
    cam.updateProjectionMatrix();
    cam.position.fromArray(r.pos);
    cam.lookAt(...r.look);
    cam.rotateY(r.pan); cam.rotateX(r.tilt); cam.rotateZ(r.roll);
    return set.scene;
  }

  #posePhoto(shot, t) {
    this.grade.uniforms.exposure.value = 1;
    const cam = this.camera, { image, mesh, scene, focus } = this.photo;
    const frame = this.canvas.width / this.canvas.height, aspect = image.width / image.height;
    // Work in units where the frame is 1 high, and scale the photo to cover it.
    const h = Math.max(1, frame / aspect), w = h * aspect;
    mesh.scale.set(w, h, 1);
    const FOV = 34, D = 0.5 / Math.tan((FOV * Math.PI) / 360);
    // Anchor the widest moment of the move to the full photo, so pulling out has somewhere to go.
    const now = photoRig(shot, t);
    let widest = Infinity;
    for (let i = 0; i <= 20; i++) { const p = photoRig(shot, i / 20); widest = Math.min(widest, p.push + p.zoom); }
    const push = Math.exp(-(now.push - widest * 0.5)), zoom = Math.exp(now.zoom - widest * 0.5) * 1.06;
    const closeness = 1 - Math.min(1, push / zoom);
    const fx = (focus.x - 0.5) * w * closeness * 0.8, fy = (0.5 - focus.y) * h * closeness * 0.8;
    cam.aspect = frame;
    cam.fov = (Math.atan(Math.tan((FOV * Math.PI) / 360) / zoom) * 360) / Math.PI;
    cam.near = 0.01;
    cam.updateProjectionMatrix();
    cam.position.set(fx + now.x, fy + now.y, D * push + 0.05);
    cam.lookAt(fx, fy, 0);
    cam.rotateY(now.pan); cam.rotateX(now.tilt); cam.rotateZ(now.roll);
    return scene;
  }

  still(type = 'image/jpeg', quality = 0.92) { return this.canvas.toDataURL(type, quality); }
}
