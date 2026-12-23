// Three original sets, built from code. Units are metres; the subject stands at the origin facing +z.
import * as THREE from './vendor/three.module.min.js';

const mat = (color, roughness = 0.85, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...extra });
const glow = (color, power = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power) });

function mesh(geometry, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  return m;
}
const box = (w, h, d, material, x, y, z) => mesh(new THREE.BoxGeometry(w, h, d), material, x, y, z);
const tube = (r1, r2, h, material, x, y, z, n = 16) => mesh(new THREE.CylinderGeometry(r1, r2, h, n), material, x, y, z);

// Repeatable randomness, so a set looks the same every time.
function dice(seed) {
  let s = seed;
  return (a = 0, b = 1) => { s = (s * 16807) % 2147483647; return a + (s / 2147483647) * (b - a); };
}

function sky(top, horizon, sunDir = null, sunColor = '#fff') {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: new THREE.Color(top) }, low: { value: new THREE.Color(horizon) },
      sun: { value: (sunDir ?? new THREE.Vector3(0, -1, 0)).clone().normalize() },
      sunColor: { value: new THREE.Color(sunColor) }, sunOn: { value: sunDir ? 1 : 0 },
    },
    vertexShader: 'varying vec3 v; void main(){ v = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 v; uniform vec3 top, low, sun, sunColor; uniform float sunOn;
      void main(){ vec3 d = normalize(v); float h = pow(clamp(d.y, 0., 1.), .55);
        vec3 c = mix(low, top, h); float s = max(dot(d, sun), 0.);
        c += sunOn * sunColor * (smoothstep(.9988, .9993, s) * 5. + pow(s, 90.) * .7 + pow(s, 7.) * .22);
        gl_FragColor = vec4(c, 1.); }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(180, 32, 20), material);
  dome.frustumCulled = false;
  return dome;
}

function keyLight(color, power, x, y, z) {
  const light = new THREE.DirectionalLight(color, power);
  light.position.set(x, y, z);
  light.castShadow = true;
  light.shadow.mapSize.set(2048, 2048);
  Object.assign(light.shadow.camera, { left: -15, right: 15, top: 15, bottom: -15, near: 1, far: 70 });
  light.shadow.bias = -0.0006;
  light.shadow.normalBias = 0.05;
  return light;
}

/** A standing figure in a long coat, about 1.75 m tall. */
function figure({ coat, trousers, skin, hair, scarf }) {
  const g = new THREE.Group();
  const cloth = mat(coat, 0.9, { side: THREE.DoubleSide });
  const profile = [[0.27, 0.42], [0.245, 0.62], [0.2, 0.92], [0.185, 1.04], [0.21, 1.22], [0.225, 1.36], [0.17, 1.46], [0.075, 1.51]];
  const body = mesh(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 28), cloth);
  body.scale.z = 0.72;
  g.add(body, box(0.012, 0.9, 0.012, mat('#17171a'), 0, 0.92, 0.158));
  g.add(tube(0.19, 0.19, 0.045, mat('#1c1a1a', 0.5), 0, 1.03, 0).translateY(0));
  g.children.at(-1).scale.z = 0.76;
  for (const side of [-1, 1]) {
    g.add(tube(0.072, 0.058, 0.6, mat(trousers), side * 0.09, 0.34, 0));
    g.add(box(0.1, 0.08, 0.26, mat('#17140f', 0.5), side * 0.095, 0.04, 0.045));
    const arm = new THREE.Group();
    arm.position.set(side * 0.215, 1.4, 0);
    arm.add(mesh(new THREE.CapsuleGeometry(0.058, 0.46, 6, 14), cloth, 0, -0.26, 0));
    arm.add(mesh(new THREE.SphereGeometry(0.046, 14, 12), mat(skin, 0.6), 0, -0.57, 0.01));
    arm.rotation.z = side * 0.13;
    arm.name = side < 0 ? 'armR' : 'armL';
    g.add(arm);
  }
  const head = new THREE.Group();
  head.name = 'head';
  head.position.y = 1.5;
  const face = mesh(new THREE.SphereGeometry(0.112, 28, 22), mat(skin, 0.55), 0, 0.135, 0);
  face.scale.set(0.88, 1.14, 0.98);
  const locks = mesh(new THREE.SphereGeometry(0.127, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.6), mat(hair, 0.65), 0, 0.15, -0.012);
  locks.rotation.x = -0.52;
  head.add(face, locks, tube(0.048, 0.058, 0.1, mat(skin, 0.6), 0, 0.01, 0));
  const nose = mesh(new THREE.ConeGeometry(0.016, 0.045, 8), mat(skin, 0.55), 0, 0.128, 0.115);
  nose.rotation.x = -0.25;
  head.add(nose);
  for (const side of [-1, 1]) {
    head.add(mesh(new THREE.SphereGeometry(0.0125, 10, 8), mat('#141210', 0.2), side * 0.036, 0.155, 0.101));
    head.add(box(0.034, 0.007, 0.012, mat(hair), side * 0.037, 0.182, 0.103));
  }
  head.add(box(0.036, 0.006, 0.008, mat('#8a4a42', 0.5), 0, 0.078, 0.102));
  g.add(head);
  const wrap = mesh(new THREE.TorusGeometry(0.095, 0.042, 12, 26), mat(scarf, 0.95), 0, 1.5, 0);
  wrap.rotation.x = Math.PI / 2 - 0.1;
  const tail = box(0.095, 0.4, 0.03, mat(scarf, 0.95), 0.085, 1.31, 0.165);
  tail.name = 'tail';
  g.add(wrap, tail);
  return g;
}

function breathe(person, time, wind = 1) {
  person.getObjectByName('head').rotation.set(Math.sin(time * 0.9) * 0.025, Math.sin(time * 0.55) * 0.13, 0);
  person.getObjectByName('tail').rotation.set(-0.08 - Math.abs(Math.sin(time * 2.3)) * 0.22 * wind, 0, Math.sin(time * 1.7) * 0.16 * wind);
  const armL = person.getObjectByName('armL');
  if (!armL.userData.busy) armL.rotation.x = Math.sin(time * 1.1) * 0.035;
}

/** A boxy estate car, facing +x. */
function car(paint) {
  const g = new THREE.Group();
  const extrude = (points, depth, material) => {
    const geo = new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))),
      { depth, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 3 });
    geo.translate(0, 0, -depth / 2);
    return mesh(geo, material);
  };
  const coat = mat(paint, 0.38, { metalness: 0.15 });
  g.add(extrude([[-2.2, 0.4], [2.15, 0.4], [2.2, 0.82], [0.95, 0.96], [-2.2, 0.98]], 1.62, coat));
  g.add(extrude([[-2.05, 1], [0.85, 1], [0.2, 1.46], [-1.9, 1.5]], 1.36, mat('#11171c', 0.12, { metalness: 0.3 })));
  g.add(box(2.1, 0.06, 1.42, coat, -0.88, 1.56, 0));
  for (const x of [-1.98, -0.95, 0.12]) for (const z of [-0.74, 0.74]) g.add(box(0.07, 0.5, 0.03, coat, x, 1.26, z));
  for (const x of [-1.35, 1.35]) for (const z of [-0.8, 0.8]) {
    const tyre = tube(0.35, 0.35, 0.22, mat('#16161a'), x, 0.35, z, 24);
    const hub = tube(0.18, 0.18, 0.24, mat('#b9bcc0', 0.3, { metalness: 0.7 }), x, 0.35, z, 20);
    tyre.rotation.x = hub.rotation.x = Math.PI / 2;
    g.add(tyre, hub);
  }
  for (const z of [-0.6, 0.6]) {
    g.add(box(0.05, 0.16, 0.3, glow('#ffe7b0', 1.6), 2.25, 0.68, z), box(0.05, 0.18, 0.2, glow('#d3261c', 0.9), -2.26, 0.74, z));
  }
  g.add(box(0.1, 0.1, 1.7, mat('#a9adb2', 0.3, { metalness: 0.6 }), 2.26, 0.46, 0));
  return g;
}

function saltFlat() {
  const scene = new THREE.Scene();
  const rnd = dice(11);
  const sun = new THREE.Vector3(-0.62, 0.17, -0.76);
  scene.add(sky('#3d6f9f', '#f4b88c', sun, '#ffd9a0'));
  scene.fog = new THREE.Fog('#eeb793', 28, 130);
  scene.add(new THREE.HemisphereLight('#a9c8ea', '#d9a688', 1.7), keyLight('#ffc48a', 3.4, -17, 7, -9));
  const fill = new THREE.DirectionalLight('#ffd9c4', 1.1);
  fill.position.set(6, 5, 12);
  scene.add(fill);

  // Cracked salt, drawn as a tiling texture of irregular cells.
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const x = c.getContext('2d');
  const N = 6, S = 512 / N;
  const pts = Array.from({ length: N * N }, () => [rnd(-0.32, 0.32), rnd(-0.32, 0.32)]);
  const at = (i, j) => { const p = pts[((j + N) % N) * N + ((i + N) % N)]; return [(i + p[0]) * S, (j + p[1]) * S]; };
  x.fillStyle = '#e6d9d0'; x.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 2600; i++) { x.fillStyle = `rgba(${rnd() > 0.5 ? '255,250,244' : '176,150,140'},.16)`; x.fillRect(rnd(0, 512), rnd(0, 512), rnd(1, 5), rnd(1, 5)); }
  for (const [style, width] of [['rgba(255,252,246,.9)', 9], ['rgba(146,116,106,.75)', 2.5]]) {
    x.strokeStyle = style; x.lineWidth = width; x.beginPath();
    for (let j = -1; j <= N; j++) for (let i = -1; i <= N; i++) {
      const a = at(i, j);
      x.moveTo(...a); x.lineTo(...at(i + 1, j));
      if ((i + j) % 2 === 0) { x.moveTo(...a); x.lineTo(...at(i, j + 1)); }
    }
    x.stroke();
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(44, 44);
  map.anisotropy = 8;
  const ground = mesh(new THREE.PlaneGeometry(320, 320), mat('#ffffff', 0.92, { map }));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2 + rnd(-0.2, 0.2), far = rnd(75, 105), h = rnd(5, 15), w = rnd(10, 24);
    const mesa = tube(w * 0.72, w, h, mat('#9a5f52', 1, { flatShading: true }), Math.sin(a) * far, h / 2 - 0.3, Math.cos(a) * far, 9);
    mesa.rotation.y = rnd(0, 3);
    scene.add(mesa);
  }
  const wagon = car('#2f7f86');
  wagon.position.set(-3.5, 0, -2.6);
  wagon.rotation.y = 0.42;
  scene.add(wagon);

  const wood = mat('#4b382e');
  const wire = new THREE.LineBasicMaterial({ color: '#3a2d28' });
  for (let i = 0; i < 9; i++) {
    const px = 7 + i * 1.2, pz = 14 - i * 11;
    scene.add(tube(0.09, 0.13, 7.2, wood, px, 3.6, pz, 8), box(1.9, 0.12, 0.12, wood, px, 6.5, pz));
    if (i < 8) for (const s of [-0.85, 0, 0.85]) {
      const line = Array.from({ length: 11 }, (_, k) => new THREE.Vector3(px + s + k * 0.12, 6.62 - Math.sin((k / 10) * Math.PI) * 0.6, pz - k * 1.1));
      scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(line), wire));
    }
  }
  const person = figure({ coat: '#b23a2e', trousers: '#2c3140', skin: '#8d5a40', hair: '#1d1512', scarf: '#e6c35c' });
  scene.add(person);
  return { scene, exposure: 0.86, update: (time) => breathe(person, time) };
}

function wetStreet() {
  const scene = new THREE.Scene();
  const rnd = dice(29);
  scene.background = new THREE.Color('#131c33');
  scene.fog = new THREE.Fog('#1b2745', 9, 62);
  scene.add(new THREE.HemisphereLight('#6d86c4', '#2a2233', 1.5), keyLight('#9db6ff', 1.3, 8, 14, 9));

  // Everything in `solid` gets a flipped twin under the road, which reads as a wet reflection.
  const solid = new THREE.Group();
  const lit = ['#ffcf87', '#ffe2b0', '#9fd4ff', '#ffb066'];
  function windows(cols, rows) {
    const c = document.createElement('canvas');
    c.width = cols * 24; c.height = rows * 32;
    const x = c.getContext('2d');
    x.fillStyle = '#05070d'; x.fillRect(0, 0, c.width, c.height);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const on = rnd() > 0.52;
      x.fillStyle = on ? lit[Math.floor(rnd(0, 4))] : '#10182a';
      x.globalAlpha = on ? rnd(0.45, 1) : 1;
      x.fillRect(i * 24 + 5, j * 32 + 6, 14, 20);
      x.globalAlpha = 1;
      if (on && rnd() > 0.5) { x.fillStyle = 'rgba(5,7,13,.55)'; x.fillRect(i * 24 + 5, j * 32 + 6, 14, rnd(4, 12)); }
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  const brick = ['#39334a', '#2c3650', '#463540', '#2f3c46'];
  const signs = ['#ff3d7f', '#27d3ff', '#ffb020', '#8c5bff'];
  for (const side of [-1, 1]) for (let i = 0; i < 8; i++) {
    const w = rnd(6, 8), h = rnd(9, 23), z = 17 - i * 8, px = side * (6.4 + w / 2);
    const map = windows(6, Math.round(h / 1.6));
    const wall = new THREE.MeshStandardMaterial({ color: brick[i % 4], roughness: 0.8, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.95 });
    solid.add(box(w, h - 3.2, 7.6, wall, px, 3.2 + (h - 3.2) / 2, z), box(w, 3.2, 7.6, mat('#191c29'), px, 1.6, z));
    solid.add(box(0.06, 1.9, 5.2, glow(lit[(i + 1) % 4], rnd(0.5, 1)), side * 6.38, 1.35, z));
    for (const dz of [-1.3, 0, 1.3]) solid.add(box(0.1, 1.95, 0.07, mat('#0c0e15'), side * 6.35, 1.35, z + dz));
    solid.add(box(1.1, 0.1, 5.5, mat(signs[(i + 2) % 4]), side * 5.85, 2.65, z));
    if (i % 2 === (side > 0 ? 0 : 1)) {
      const color = signs[(i + (side > 0 ? 1 : 0)) % 4];
      const ring = mesh(new THREE.TorusGeometry(0.5, 0.055, 10, 34), glow(color, 2.2), side * 5.5, 4.6, z + 1);
      solid.add(ring, box(0.09, 1.5, 0.09, glow(color, 2), side * 5.5, 6.1, z + 1), box(0.8, 0.05, 0.05, mat('#0c0e15'), side * 5.95, 5.3, z + 1));
    }
  }
  for (const [x, z] of [[-4.4, 2.5], [4.4, -5], [-4.4, -13], [4.4, -21]]) {
    const s = -Math.sign(x);
    solid.add(tube(0.05, 0.08, 5, mat('#20232d', 0.5), x, 2.5, z, 10), box(1.2, 0.06, 0.06, mat('#20232d'), x + s * 0.6, 4.95, z), box(0.55, 0.07, 0.22, glow('#ffd9a0', 3), x + s * 1.1, 4.9, z));
    const lamp = new THREE.PointLight('#ffc47d', 34, 15, 1.9);
    lamp.position.set(x + s * 1.1, 4.7, z);
    scene.add(lamp);
  }
  const pink = new THREE.PointLight('#ff3d7f', 22, 11, 2), blue = new THREE.PointLight('#27d3ff', 20, 11, 2);
  pink.position.set(-3.8, 2.6, -1.6);
  blue.position.set(3.7, 2.4, 1.8);
  scene.add(pink, blue);
  const cab = car('#d9a520');
  cab.position.set(2.5, 0, -7);
  cab.rotation.y = -Math.PI / 2;
  solid.add(cab);
  scene.add(solid);
  const mirror = solid.clone();
  mirror.scale.y = -1;
  mirror.traverse((o) => { o.castShadow = o.receiveShadow = false; });
  scene.add(mirror);

  const road = mesh(new THREE.PlaneGeometry(160, 160), mat('#161b29', 0.5, { transparent: true, opacity: 0.8 }));
  road.rotation.x = -Math.PI / 2;
  scene.add(road);
  for (let i = 0; i < 14; i++) {
    const dash = mesh(new THREE.PlaneGeometry(0.13, 1.7), mat('#c9ccd6', 0.6, { transparent: true, opacity: 0.6 }), 0.95, 0.012, 16 - i * 4);
    dash.rotation.x = -Math.PI / 2;
    dash.castShadow = false;
    scene.add(dash);
  }
  for (const side of [-1, 1]) scene.add(box(1.6, 0.12, 90, mat('#232838', 0.7, { transparent: true, opacity: 0.9 }), side * 5.6, 0.06, -20));

  const person = figure({ coat: '#d8b13c', trousers: '#1e2433', skin: '#d9a07c', hair: '#3a2418', scarf: '#2b5f8a' });
  const arm = person.getObjectByName('armL');
  arm.rotation.set(-2.35, 0, 0.1);
  arm.userData.busy = true;
  const canopy = mesh(new THREE.SphereGeometry(0.78, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.36), mat('#c22f4b', 0.55, { side: THREE.DoubleSide, flatShading: true }), 0.2, 1.52, 0.2);
  person.add(canopy, tube(0.011, 0.011, 0.98, mat('#22242c', 0.4), 0.24, 1.82, 0.36, 8));
  scene.add(person);

  const DROPS = 1500;
  const drops = Array.from({ length: DROPS }, () => [rnd(-13, 13), rnd(0, 12), rnd(-22, 13), rnd(8, 12)]);
  const buffer = new Float32Array(DROPS * 6);
  const rain = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#b9ccff', transparent: true, opacity: 0.3 }));
  rain.geometry.setAttribute('position', new THREE.BufferAttribute(buffer, 3));
  rain.frustumCulled = false;
  scene.add(rain);
  return {
    scene, exposure: 1.35,
    update(time) {
      breathe(person, time, 0.4);
      drops.forEach(([x, y, z, v], i) => {
        const fall = (((y - time * v) % 12) + 12) % 12;
        // Keep the space under the umbrella dry.
        const dry = Math.hypot(x - 0.2, z - 0.2) < 0.75 && fall < 2.2;
        buffer.set([x, dry ? -5 : fall, z, x + 0.015, dry ? -5 : fall + 0.28, z], i * 6);
      });
      rain.geometry.attributes.position.needsUpdate = true;
    },
  };
}

function headland() {
  const scene = new THREE.Scene();
  const rnd = dice(47);
  scene.add(sky('#5f8fa8', '#dfe6dc', new THREE.Vector3(0.7, 0.42, 0.4), '#fff1cf'));
  scene.fog = new THREE.Fog('#cfdcd8', 24, 135);
  scene.add(new THREE.HemisphereLight('#d4e8ee', '#6f7d5c', 1.8), keyLight('#fff0d2', 2.9, 13, 13, 9));

  const seaGeo = new THREE.PlaneGeometry(340, 340, 110, 110);
  seaGeo.rotateX(-Math.PI / 2);
  const sea = mesh(seaGeo, mat('#2a6e78', 0.32, { flatShading: true }), 0, -7, 0);
  sea.castShadow = false;
  scene.add(sea);
  const seaPos = seaGeo.attributes.position;

  // The cliff is a disc whose rim drops into the water.
  const land = new THREE.PlaneGeometry(64, 64, 88, 88);
  land.rotateX(-Math.PI / 2);
  const p = land.attributes.position;
  const colors = new Float32Array(p.count * 3);
  const grass = new THREE.Color('#7d9a4b'), dry = new THREE.Color('#b3a55c'), rock = new THREE.Color('#77706a');
  const bump = (x, z) => Math.sin(x * 0.7 + z * 0.3) * 0.5 + Math.sin(z * 0.9 - x * 0.4) * 0.5;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), a = Math.atan2(x, z), r = Math.hypot(x, z);
    const rim = 17 + Math.sin(a * 3 + 1) * 2.4 + Math.sin(a * 7) * 1.1;
    const drop = THREE.MathUtils.smoothstep(r, rim - 1.5, rim + 2.4);
    const rolling = bump(x, z) * 0.28 * THREE.MathUtils.smoothstep(r, 2.5, 9);
    p.setY(i, rolling - drop * 10 + (drop > 0.05 && drop < 0.98 ? rnd(-0.8, 0.8) : 0));
    const color = drop > 0.12 ? rock.clone().multiplyScalar(rnd(0.8, 1.12)) : grass.clone().lerp(dry, rnd(0, 0.75));
    color.toArray(colors, i * 3);
  }
  land.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  land.computeVertexNormals();
  scene.add(mesh(land, mat('#ffffff', 1, { vertexColors: true, flatShading: true })));

  const blade = new THREE.ConeGeometry(0.022, 0.42, 3);
  blade.translate(0, 0.21, 0);
  const tufts = new THREE.InstancedMesh(blade, mat('#93a552', 1), 2600);
  const o = new THREE.Object3D();
  for (let i = 0; i < 2600; i++) {
    const a = rnd(0, Math.PI * 2), r = 0.8 + Math.sqrt(rnd()) * 13, x = Math.sin(a) * r, z = Math.cos(a) * r;
    o.position.set(x, bump(x, z) * 0.28 * THREE.MathUtils.smoothstep(r, 2.5, 9) - 0.03, z);
    o.rotation.set(rnd(-0.3, 0.3), rnd(0, 3), 0.28 + rnd(-0.2, 0.2));
    o.scale.setScalar(rnd(0.5, 1.25));
    o.updateMatrix();
    tufts.setMatrixAt(i, o.matrix);
  }
  scene.add(tufts);

  const tower = new THREE.Group();
  const white = mat('#f2efe6', 0.7), teal = mat('#1f5a66', 0.6);
  tower.add(tube(1, 1.55, 8, white, 0, 4, 0, 30), tube(1.24, 1.38, 1.7, teal, 0, 3.4, 0, 30), tube(1.45, 1.3, 0.22, teal, 0, 8.1, 0, 30));
  tower.add(tube(0.62, 0.62, 1.3, glow('#fff0b8', 1.5), 0, 8.85, 0, 16), mesh(new THREE.ConeGeometry(0.98, 0.9, 24), teal, 0, 9.95, 0));
  for (let i = 0; i < 12; i++) tower.add(tube(0.025, 0.025, 0.6, teal, Math.sin(i * 0.5236) * 1.36, 8.5, Math.cos(i * 0.5236) * 1.36, 6));
  tower.add(box(0.8, 1.6, 0.3, teal, 0, 0.8, 1.42), box(4.2, 2.1, 3, white, -3, 1.05, -0.4));
  const roof = mesh(new THREE.CylinderGeometry(0.01, 2.2, 1.3, 4), mat('#a5563d'), -3, 2.72, -0.4);
  roof.rotation.y = Math.PI / 4;
  roof.scale.set(1.42, 1, 1.06);
  tower.add(roof);
  tower.position.set(-3.6, -0.1, -9.5);
  scene.add(tower);
  for (let i = 0; i < 12; i++) {
    const x = 3.2 + i * 0.12, z = 6 - i * 1.7;
    scene.add(box(0.1, 1.05, 0.1, mat('#8b8274'), x, 0.5, z));
    if (i < 11) for (const y of [0.55, 0.88]) { const rail = box(0.05, 0.08, 1.72, mat('#9d9485'), x + 0.06, y, z - 0.85); rail.rotation.y = -0.07; scene.add(rail); }
  }
  const gulls = Array.from({ length: 7 }, () => {
    const g = new THREE.Group();
    for (const s of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0.12), new THREE.Vector3(0, 0, -0.12), new THREE.Vector3(s * 0.75, 0, -0.1)]), new THREE.MeshBasicMaterial({ color: '#fbfbf7', side: THREE.DoubleSide }));
      wing.name = s < 0 ? 'l' : 'r';
      g.add(wing);
    }
    g.userData = { r: rnd(9, 20), y: rnd(6, 11), a: rnd(0, 6), v: rnd(0.12, 0.24) };
    scene.add(g);
    return g;
  });
  const person = figure({ coat: '#25406b', trousers: '#4a4238', skin: '#efc6a4', hair: '#a8552b', scarf: '#e2763a' });
  scene.add(person);
  return {
    scene, exposure: 0.92,
    update(time) {
      breathe(person, time, 1.5);
      for (let i = 0; i < seaPos.count; i++) {
        const x = seaPos.getX(i), z = seaPos.getZ(i);
        seaPos.setY(i, Math.sin(x * 0.32 + time * 1.1) * 0.3 + Math.sin(z * 0.41 - time * 0.9 + x * 0.13) * 0.28);
      }
      seaPos.needsUpdate = true;
      for (const g of gulls) {
        const { r, y, a, v } = g.userData, k = a + time * v;
        g.position.set(Math.sin(k) * r, y + Math.sin(time + a) * 0.4, Math.cos(k) * r - 5);
        g.rotation.set(0, k + Math.PI / 2, 0.25);
        const flap = Math.sin(time * 6 + a * 3) * 0.45;
        g.getObjectByName('l').rotation.z = -flap;
        g.getObjectByName('r').rotation.z = flap;
      }
    },
  };
}

export const SETS = [
  { id: 'salt', name: 'Salt flat', build: saltFlat, prompt: 'A person in a long red coat stands on a cracked salt flat at sunset, a teal estate car parked behind them, distant mesas' },
  { id: 'street', name: 'Wet street', build: wetStreet, prompt: 'A person in a yellow coat holds a red umbrella on a rainy city street at night, shop signs reflected in the wet road' },
  { id: 'headland', name: 'Headland', build: headland, prompt: 'A person in a navy coat stands on a windy green headland, a white lighthouse and the sea behind them' },
];
