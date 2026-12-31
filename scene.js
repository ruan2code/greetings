// Night beach on an East Frisian island, plus the fireworks. Everything is procedural.
import * as THREE from './vendor/three.module.min.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const { clamp, lerp, smoothstep, randFloat: rand } = THREE.MathUtils;
const FIREWORK_Z = -35;

// Custom shaders write display colours directly, so they use plain sRGB values.
const rgb = (hex) => new THREE.Vector3((hex >> 16 & 255) / 255, (hex >> 8 & 255) / 255, (hex & 255) / 255);

// Shared by the shaders that react to the fireworks
const shared = {
  uTime: { value: 0 },
  uFlash: { value: new THREE.Vector3() },    // colour * brightness of the latest burst
  uFlashPos: { value: new THREE.Vector3(0, 15, FIREWORK_Z) },
};

/* ---------- landscape ---------- */

function sandHeight(x, z) {
  const beach = 0.07 * (z + 7);
  const dune = smoothstep(Math.abs(x), 5.5, 13) * smoothstep(z, -8, 2);
  const shape = 1.7 + 0.6 * Math.sin(x * 0.7 + z * 0.4) + 0.45 * Math.sin(z * 0.9 - x * 0.3);
  return beach + dune * shape + 0.03 * Math.sin(x * 2.1 + z * 1.3) * Math.sin(z * 2.7 - x);
}

function makeSky() {
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(400, 32, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { uFlash: shared.uFlash },
      vertexShader: `varying vec3 vDir;
        void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: `varying vec3 vDir; uniform vec3 uFlash;
        void main() {
          float h = max(normalize(vDir).y, 0.);
          vec3 c = mix(vec3(.10, .19, .32), vec3(.015, .035, .11), smoothstep(0., .5, h));
          c += vec3(.30, .20, .13) * exp(-h * 16.);
          c += uFlash * .07 * exp(-h * 2.);
          gl_FragColor = vec4(c, 1.);
        }`,
    }),
  );
  sky.renderOrder = -2;
  return sky;
}

function makeStars() {
  const count = 900;
  const position = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  const v = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    v.set(rand(-1, 1), rand(0.03, 1), rand(-1, 0.1)).normalize().multiplyScalar(380).toArray(position, i * 3);
    seed[i] = Math.random();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const stars = new THREE.Points(geometry, new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: shared.uTime, uRatio: { value: 1 } },
    vertexShader: `attribute float seed; uniform float uTime, uRatio; varying float vA;
      void main() {
        vA = (.25 + .75 * seed * seed) * (.8 + .2 * sin(uTime * (1. + seed * 2.) + seed * 90.));
        gl_PointSize = (1.2 + 1.8 * seed * seed) * uRatio;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `varying float vA;
      void main() {
        float d = length(gl_PointCoord - .5) * 2.;
        gl_FragColor = vec4(vec3(.85, .92, 1.), vA * smoothstep(1., .3, d));
      }`,
  }));
  stars.renderOrder = -1;
  return stars;
}

function makeSea() {
  const geometry = new THREE.PlaneGeometry(500, 300, 100, 150);
  geometry.rotateX(-Math.PI / 2);
  // Rows are packed near the shore, where the waves are visible
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const f = (150 - p.getZ(i)) / 300;
    p.setZ(i, -3 - 297 * f ** 2.5);
  }
  const sea = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: `varying vec3 vPos; uniform float uTime;
      void main() {
        vPos = position;
        float near = smoothstep(-60., -10., position.z);
        vPos.y += near * (.10 * sin(position.z * .9 - uTime * 1.1 + sin(position.x * .15))
                        + .05 * sin(position.x * .7 + uTime * .8));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(vPos, 1.);
      }`,
    fragmentShader: `varying vec3 vPos; uniform float uTime; uniform vec3 uFlash, uFlashPos;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        float dist = cameraPosition.z - vPos.z;
        float far = smoothstep(15., 160., dist);
        // Ripples get coarser with distance so that they do not flicker
        vec2 q = vec2(vPos.x * 8. / (dist * .35 + 6.), log(dist) * 34.);
        float n = noise(q + vec2(uTime * .3, uTime * 1.2)) * .65
                + noise(q * 2.3 - vec2(uTime * .5, -uTime * 1.6)) * .35;
        vec3 c = mix(vec3(.02, .07, .13), vec3(.11, .17, .25), far) * (.65 + .7 * n);
        // Mirror streak between the viewer and the burst
        float a = (vPos.x - cameraPosition.x) / dist;
        float b = (uFlashPos.x - cameraPosition.x) / (cameraPosition.z - uFlashPos.z);
        float streak = exp(-pow((a - b) / .13, 2.));
        c += uFlash * (streak * smoothstep(.42, .75, n) * .85 + .05);
        // Foam rolling onto the sand
        float edge = -8.6 + .7 * sin(uTime * .5) + .5 * sin(vPos.x * .5 + uTime * .2) + noise(vPos.xz * 1.5) * .8;
        float foam = smoothstep(.55, 0., abs(vPos.z - edge)) * (.35 + .65 * noise(vPos.xz * 5. + uTime * .3));
        float edge2 = -13.5 + 1.5 * sin(uTime * .35 + 1.) + .8 * sin(vPos.x * .3);
        foam += .5 * smoothstep(.4, 0., abs(vPos.z - edge2)) * smoothstep(.4, .8, noise(vPos.xz * vec2(.6, 3.)));
        c += foam * (vec3(.42, .50, .56) + uFlash * .4);
        gl_FragColor = vec4(c, 1.);
      }`,
  }));
  sea.frustumCulled = false;
  return sea;
}

function makeSand() {
  const geometry = new THREE.PlaneGeometry(70, 30, 180, 90);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, 0, 4);
  const p = geometry.attributes.position;
  const colors = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  const dry = new THREE.Color(0xd8c49a);
  const wet = new THREE.Color(0x6d6250);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    p.setY(i, sandHeight(x, z));
    c.lerpColors(wet, dry, smoothstep(z, -7, -3)).multiplyScalar(rand(0.93, 1)).toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }));
}

function makeGrass() {
  const blade = new THREE.BufferGeometry();
  blade.setAttribute('position', new THREE.Float32BufferAttribute([
    -0.022, 0, 0, 0.022, 0, 0, -0.015, 0.5, 0.03,
    0.022, 0, 0, 0.015, 0.5, 0.03, -0.015, 0.5, 0.03,
    -0.015, 0.5, 0.03, 0.015, 0.5, 0.03, 0, 1, 0.14,
  ], 3));
  const tufts = 260, perTuft = 14;
  const grass = new THREE.InstancedMesh(blade, new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: shared,
    vertexShader: `uniform float uTime; varying float vH;
      void main() {
        vH = position.y;
        vec4 p = instanceMatrix * vec4(position, 1.);
        float wind = .5 + .5 * sin(uTime * 1.4 + p.x * .6 + p.z * .4) + .25 * sin(uTime * 3.7 + p.x * 3.);
        p.x += vH * vH * (.08 + .16 * wind);
        gl_Position = projectionMatrix * modelViewMatrix * p;
      }`,
    fragmentShader: `varying float vH; uniform vec3 uFlash;
      void main() {
        vec3 c = mix(vec3(.10, .13, .10), vec3(.36, .40, .28), vH);
        gl_FragColor = vec4(c * (1. + uFlash * .9), 1.);
      }`,
  }), tufts * perTuft);
  const o = new THREE.Object3D();
  let i = 0;
  for (let t = 0; t < tufts; t++) {
    const side = Math.random() < 0.5 ? -1 : 1;
    const x = side * rand(7, 19), z = rand(-4, 11);
    for (let b = 0; b < perTuft; b++) {
      const bx = x + rand(-0.25, 0.25), bz = z + rand(-0.25, 0.25);
      o.position.set(bx, sandHeight(bx, bz) - 0.04, bz);
      o.rotation.set(rand(-0.3, 0.3), rand(0, 6.28), rand(-0.3, 0.3));
      o.scale.set(1, rand(0.5, 1.1), 1);
      o.updateMatrix();
      grass.setMatrixAt(i++, o.matrix);
    }
  }
  grass.frustumCulled = false;
  return grass;
}

/* ---------- things on the beach ---------- */

function stripes(color) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 4;
  const g = canvas.getContext('2d');
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i % 2 ? '#f6f1e4' : color;
    g.fillRect(i * 16, 0, 16, 4);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshLambertMaterial({ map: texture });
}

function box(w, h, d, material, x, y, z, tilt = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.rotation.x = tilt;
  return mesh;
}

const wicker = new THREE.MeshLambertMaterial({ color: 0xe9dfc8 });
const wood = new THREE.MeshLambertMaterial({ color: 0x8a7358 });

// Strandkorb: wicker sides and hood, striped fabric inside. Opens towards +z.
function makeStrandkorb(color) {
  const fabric = stripes(color);
  const group = new THREE.Group();
  const side = new THREE.Shape();
  side.moveTo(-0.05, 0.08);
  side.lineTo(0.95, 0.08);
  side.lineTo(0.95, 0.72);
  side.lineTo(0.6, 0.78);
  side.lineTo(0.62, 1.62);
  side.quadraticCurveTo(0.3, 1.86, -0.2, 1.7);
  side.lineTo(-0.12, 0.8);
  const panel = new THREE.ExtrudeGeometry(side, { depth: 0.07, bevelEnabled: false });
  panel.rotateY(-Math.PI / 2);
  for (const x of [-0.65, 0.72]) {
    const mesh = new THREE.Mesh(panel, wicker);
    mesh.position.x = x;
    group.add(mesh);
  }
  group.add(
    box(1.32, 0.42, 0.95, wicker, 0, 0.3, 0.42),
    box(1.28, 0.12, 0.8, fabric, 0, 0.56, 0.45),
    box(1.3, 1.2, 0.08, fabric, 0, 1.15, -0.08, -0.1),
    box(1.32, 0.07, 0.86, wicker, 0, 1.76, 0.2, 0.05),
    box(1.32, 0.2, 0.03, fabric, 0, 1.64, 0.64),
    box(1.2, 0.05, 0.4, wood, 0, 0.16, 1.1),
  );
  return group;
}

function makeBoardwalk() {
  const group = new THREE.Group();
  for (let z = 11; z > -4.5; z -= 0.34) {
    const plank = box(1.5, 0.06, 0.27, wood, rand(-0.03, 0.03), sandHeight(0, z) + 0.08, z);
    plank.rotation.y = rand(-0.02, 0.02);
    group.add(plank);
  }
  for (let z = 8; z > -5; z -= 2.4) {
    const y = sandHeight(0, z);
    for (const x of [-0.9, 0.9]) {
      group.add(box(0.09, 0.9, 0.09, wood, x, y + 0.42, z));
      if (z > -2) {
        const rope = box(0.025, 0.025, 2.4, wicker, x, y + 0.66, z - 1.2, -0.07);
        group.add(rope);
      }
    }
  }
  // Lantern at the end of the walk
  const glow = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffd48a }));
  glow.position.set(-0.9, sandHeight(0, -1.6) + 1, -1.6);
  const light = new THREE.PointLight(0xffb060, 9, 12);
  light.position.copy(glow.position).add(new THREE.Vector3(0, 0.3, 0.4));
  group.add(glow, light);
  return group;
}

function makeLighthouse() {
  const group = new THREE.Group();
  const red = new THREE.MeshLambertMaterial({ color: 0xc2302a, emissive: 0x300806 });
  const white = new THREE.MeshLambertMaterial({ color: 0xf3efe6, emissive: 0x2a2c33 });
  const dark = new THREE.MeshLambertMaterial({ color: 0x20262e });

  const island = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 12), new THREE.MeshLambertMaterial({ color: 0x4d5140 }));
  island.scale.set(13, 1.5, 4);
  group.add(island);

  const bands = 5, height = 1.7;
  const radius = (h) => 1.25 - 0.055 * h;
  for (let i = 0; i < bands; i++) {
    const tower = new THREE.Mesh(
      new THREE.CylinderGeometry(radius((i + 1) * height), radius(i * height), height, 24),
      i % 2 ? white : red,
    );
    tower.position.y = 1 + height * (i + 0.5);
    group.add(tower);
  }
  const top = 1 + bands * height;
  const add = (geometry, material, y) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = y;
    group.add(mesh);
  };
  add(new THREE.CylinderGeometry(1.15, 1.15, 0.15, 24), dark, top + 0.07);
  add(new THREE.CylinderGeometry(0.55, 0.55, 0.9, 16), new THREE.MeshBasicMaterial({ color: 0xffe9b0 }), top + 0.6);
  add(new THREE.ConeGeometry(0.85, 0.7, 24), red, top + 1.4);

  const length = 38;
  const cone = new THREE.ConeGeometry(2.6, length, 32, 1, true);
  cone.translate(0, -length / 2, 0);
  cone.rotateZ(Math.PI / 2);
  const beamMaterial = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: `varying float vL; varying vec3 vN, vV;
      void main() {
        vL = abs(position.x) / ${length.toFixed(1)};
        vec4 p = modelViewMatrix * vec4(position, 1.);
        vN = normalMatrix * normal; vV = -p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `varying float vL; varying vec3 vN, vV;
      void main() {
        float soft = pow(abs(dot(normalize(vN), normalize(vV))), 2.);
        gl_FragColor = vec4(1., .92, .7, .2 * soft * pow(1. - vL, 1.6));
      }`,
  });
  const beam = new THREE.Group();
  const one = new THREE.Mesh(cone, beamMaterial);
  const two = one.clone();
  two.rotation.y = Math.PI;
  beam.add(one, two);
  beam.position.y = top + 0.6;
  group.add(beam);
  return { group, beam, lampY: top + 0.6, topY: top + 1.75 };
}

/* ---------- fireworks ---------- */

const PALETTES = [
  [0xffd36b, 0xfff3cf], [0xff5a5a, 0xffc2a0], [0x5fc8ff, 0xe6f8ff],
  [0x7dffa0, 0xf4ffd0], [0xd88bff, 0xff9ad5], [0xff9b3d, 0x66b8ff],
].map((pair) => pair.map(rgb));
const GOLD = [0xffc15a, 0xffe7b0].map(rgb);

// Animals made of coloured lines, about 2 units tall. Each line is [colour, t (0..1) => { x, y }]
const [BLUE, WHITE, ORANGE, PINK, LILAC, BROWN, CREAM, GREEN, LIME, RED, YELLOW, AMBER, AZURE, SCARLET] = [
  0x5fb4ff, 0xffffff, 0xff9a2e, 0xff86b0, 0xbdb4ff, 0xd98a4a, 0xffe2b8, 0x4fe08a, 0xc8ff6a, 0xff4a2e, 0xffb81f, 0xff7208,
  0x2f8cff, 0xff1a1a,
].map(rgb);
const oval = (cx, cy, rx, ry = rx, from = 0, to = 1) => (t) => {
  const a = lerp(from, to, t) * Math.PI * 2; // 0 is the top, clockwise
  return { x: cx + rx * Math.sin(a), y: cy + ry * Math.cos(a) };
};
const path = (...points) => (t) => {
  const i = Math.min(Math.floor(t * (points.length - 1)), points.length - 2);
  const f = t * (points.length - 1) - i;
  return { x: lerp(points[i][0], points[i + 1][0], f), y: lerp(points[i][1], points[i + 1][1], f) };
};
const curve = (closed, ...points) => {
  const spline = new THREE.CatmullRomCurve3(points.map(([x, y]) => new THREE.Vector3(x, y, 0)), closed);
  return (t) => spline.getPoint(t);
};
const mirror = (shape) => (t) => {
  const { x, y } = shape(t);
  return { x: -x, y };
};
const both = (color, shape) => [[color, shape], [color, mirror(shape)]];

// Puts small bumps on the left side of a line, like the edge of a fleece
const woolly = (shape, bumps, size) => (t) => {
  const { x, y } = shape(t);
  const a = shape(Math.max(t - 0.005, 0)), b = shape(Math.min(t + 0.005, 1));
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const bump = size * Math.abs(Math.sin(t * bumps * Math.PI));
  return { x: x - (b.y - a.y) / length * bump, y: y + (b.x - a.x) / length * bump };
};
// For animals traced from the pictures in references/: points are given in pixels of the picture
const tracing = (cx, cy, size) => {
  const place = ([x, y]) => [(x - cx) / size, (cy - y) / size];
  return {
    line: (...points) => curve(false, ...points.map(place)),
    loop: (...points) => curve(true, ...points.map(place)),
    dot: (x, y, rx, ry = rx) => oval(...place([x, y]), rx / size, ry / size),
  };
};
const penguin = tracing(400, 385, 345);
const sheep = tracing(370, 370, 290);
const dog = tracing(325, 250, 215);
const dogHead = tracing(354.8, 237, 159); // a little larger than in the picture, so the face stays readable
const tiger = tracing(290, 277, 225);
const cat = tracing(131, 125, 105);
const monkey = tracing(175, 155, 158); // a little lower and smaller, to leave the greeting readable

const rat = [
  [LILAC, curve(true, [-1.15, -0.38], [-0.75, 0.05], [-0.2, 0.25], [0.35, 0.32], [0.75, 0], [0.75, -0.5], [0.3, -0.65], [-0.5, -0.62])],
  [LILAC, oval(-0.4, 0.42, 0.32)],
  [PINK, oval(-0.4, 0.42, 0.18)],
  [WHITE, oval(-0.75, -0.16, 0.05)],
  [PINK, oval(-1.18, -0.38, 0.06)],
  [WHITE, path([-0.92, -0.38], [-0.65, -0.28])],
  [WHITE, path([-0.92, -0.42], [-0.62, -0.42])],
  [WHITE, path([-0.92, -0.46], [-0.65, -0.55])],
  [PINK, curve(false, [0.8, -0.45], [1.15, -0.5], [1.3, -0.15], [1.08, 0.15], [1.2, 0.5], [1.45, 0.55])],
  [PINK, oval(-0.35, -0.7, 0.16, 0.06)],
  [PINK, oval(0.4, -0.72, 0.16, 0.06)],
];
// One rat of the group, seen from the point where the three noses meet: `angle` is the direction
// in which its body lies, `flip` mirrors it. x and y are the place of its rocket
const ratAt = (angle, flip = 1) => {
  const SIZE = 0.5;
  const cos = Math.cos(angle) * SIZE, sin = Math.sin(angle) * SIZE;
  const turn = ({ x, y }) => ({ x: flip * (x * cos - y * sin), y: x * sin + y * cos });
  const { x, y } = turn({ x: 1.45, y: 0.38 });
  // A little lower than the other animals, so the top rat hardly touches the greeting
  return { lines: rat.map(([color, shape]) => [color, (t) => turn(shape(t))]), x, y: y - 0.35 };
};
// Three rats facing each other: right, left, top
const RATS = { group: [ratAt(-0.4), ratAt(-0.4, -1), ratAt(Math.PI / 2)] };

const tigerLines = [
  [ORANGE, tiger.line([303, 188], [250, 196], [190, 188], [130, 205], [90, 245], [75, 300], [85, 350], [120, 385], [180, 400], [268, 401])],
  [CREAM, tiger.line([268, 401], [292, 396], [293, 372], [268, 362])],
  [ORANGE, tiger.line([198, 256], [213, 295], [214, 345], [245, 350], [268, 362])],
  [CREAM, tiger.line([225, 345], [270, 346], [322, 340])],
  [ORANGE, tiger.line([305, 285], [318, 340], [345, 378], [400, 382], [450, 370], [488, 361])],
  [CREAM, tiger.line([488, 361], [506, 350], [500, 332], [476, 331])],
  [ORANGE, tiger.line([476, 331], [440, 316], [400, 316], [365, 325])],
  [CREAM, tiger.line([372, 222], [382, 262], [400, 290], [436, 312], [452, 260], [445, 222])],
  [ORANGE, tiger.loop([312, 110], [340, 70], [390, 53], [440, 62], [472, 100], [480, 140], [498, 172], [485, 197], [455, 214], [410, 222], [350, 212], [303, 185], [311, 145])],
  [BROWN, tiger.line([311, 110], [289, 95], [292, 65], [318, 51], [343, 66])],
  [BROWN, tiger.line([442, 62], [463, 50], [487, 65], [486, 90], [473, 102])],
  [CREAM, tiger.line([325, 192], [370, 172], [400, 166])],
  [CREAM, tiger.line([440, 164], [462, 168], [488, 182])],
  [BROWN, tiger.dot(377, 110, 19, 8)],
  [BROWN, tiger.dot(448, 106, 19, 8)],
  [WHITE, tiger.line([370, 136], [375, 150], [387, 150], [392, 136])],
  [WHITE, tiger.line([448, 133], [453, 147], [464, 147], [469, 133])],
  [PINK, tiger.loop([402, 157], [421, 153], [440, 156], [422, 171])],
  [PINK, tiger.line([423, 173], [423, 197], [408, 201], [390, 190])],
  [ORANGE, tiger.line([85, 345], [50, 380], [42, 420], [65, 460], [110, 475], [170, 465], [220, 462], [270, 485], [318, 500])],
  [ORANGE, tiger.line([92, 362], [68, 390], [65, 420], [85, 445], [120, 450], [170, 435], [225, 432], [280, 455], [323, 468])],
  [CREAM, tiger.loop([318, 500], [350, 500], [373, 475], [365, 445], [345, 445], [323, 468])],
  ...[ // stripes: head, back, haunch, front leg, tail
    [[365, 84], [405, 76], [450, 84]], [[320, 135], [352, 143]], [[316, 157], [350, 158]],
    [[86, 250], [108, 287]], [[112, 217], [138, 278]], [[147, 200], [167, 250]], [[187, 192], [190, 248]], [[222, 197], [230, 250]], [[257, 197], [260, 262]],
    [[165, 293], [205, 300]], [[168, 345], [208, 322]], [[195, 372], [232, 355]], [[225, 390], [240, 362]],
    [[318, 297], [360, 285]], [[326, 318], [360, 308]], [[390, 325], [396, 358]], [[418, 322], [424, 355]], [[446, 324], [454, 350]],
    [[46, 400], [66, 403]], [[62, 455], [80, 438]], [[108, 472], [112, 452]], [[165, 463], [165, 439]], [[210, 460], [215, 436]], [[256, 478], [268, 453]],
  ].map((points) => [RED, tiger.line(...points)]),
  // the raised paw, not in the picture
  [ORANGE, tiger.line([452, 250], [490, 246], [518, 222], [531, 188])],
  [ORANGE, tiger.line([438, 312], [490, 306], [540, 268], [564, 196])],
  [CREAM, tiger.loop([531, 188], [518, 160], [522, 130], [540, 114], [562, 114], [574, 130], [575, 165], [564, 196])],
  [RED, tiger.line([488, 250], [500, 298])],
  [RED, tiger.line([518, 224], [540, 262])],
];
// One of two tigers whose raised paws meet in the middle; `flip` mirrors it
const tigerAt = (flip = 1) => {
  const SIZE = 0.8;
  const PAWS = (566 - 290) / 225; // from the middle of the tiger to the place where the paws meet
  return {
    lines: tigerLines.map(([color, shape]) => [color, (t) => {
      const { x, y } = shape(t);
      return { x: flip * x * SIZE, y: y * SIZE };
    }]),
    x: -flip * PAWS * SIZE,
    y: -0.2, // a little lower, to leave the greeting readable
  };
};
// Two tigers giving each other a high five: left, right
const TIGERS = { group: [tigerAt(), tigerAt(-1)] };

// Each entry is a list of lines, or a group of animals that appear one after the other
const ANIMALS = [
  [ // penguin, waving
    // head, wings and body
    [AZURE, penguin.line([238, 321], [221, 270], [222, 205], [248, 138], [300, 88], [365, 62], [435, 62], [500, 88], [552, 138], [578, 205], [580, 260], [570, 303])],
    [AZURE, penguin.line([222, 390], [180, 432], [146, 485], [128, 540], [132, 568], [148, 572], [175, 550], [207, 527])],
    [AZURE, penguin.line([582, 331], [615, 305], [645, 272], [660, 268], [672, 285], [671, 330], [650, 390], [597, 451])],
    [AZURE, penguin.line([207, 527], [213, 580], [235, 632], [275, 673], [335, 695], [400, 701], [470, 694], [535, 669], [580, 625], [604, 570], [608, 510], [597, 451])],
    // face and belly
    [WHITE, penguin.line([276, 336], [255, 295], [249, 250], [260, 200], [285, 170], [318, 161], [352, 173], [376, 205], [387, 248])],
    [WHITE, penguin.line([415, 243], [418, 200], [435, 165], [465, 147], [500, 148], [532, 175], [550, 220], [550, 275], [533, 324])],
    [WHITE, penguin.line([264, 410], [249, 465], [245, 530], [257, 585], [290, 630], [335, 655], [400, 664], [470, 657], [525, 630], [560, 585], [571, 525], [565, 460], [547, 400])],
    [AZURE, penguin.line([296, 260], [303, 241], [316, 235], [329, 241], [336, 256])],
    [AZURE, penguin.line([468, 242], [474, 224], [487, 216], [501, 222], [507, 238])],
    [AMBER, penguin.loop([366, 270], [385, 251], [406, 244], [430, 251], [445, 263], [432, 286], [408, 301], [385, 292])],
    [AMBER, penguin.line([374, 273], [405, 280], [438, 266])],
    // scarf: band, knot and the two ends
    [SCARLET, penguin.line([432, 350], [370, 353], [305, 345], [262, 331], [236, 321], [222, 335], [224, 357], [217, 375], [223, 391], [270, 412], [340, 425], [400, 428], [437, 425])],
    [SCARLET, penguin.line([224, 366], [280, 380], [350, 391], [440, 390])],
    [SCARLET, penguin.line([508, 335], [545, 319], [570, 304], [580, 320], [580, 340], [585, 360], [570, 383], [534, 402])],
    [SCARLET, penguin.line([522, 368], [552, 356], [580, 340])],
    [SCARLET, penguin.line([432, 350], [446, 336], [468, 333], [485, 329], [505, 336], [525, 370], [540, 425], [545, 480], [538, 526], [500, 535], [465, 537], [465, 460], [456, 395], [432, 350])],
    [SCARLET, penguin.line([485, 335], [500, 390], [506, 460], [502, 530])],
    [SCARLET, penguin.line([436, 427], [432, 470], [423, 497], [432, 505], [464, 507])],
    // feet
    [AMBER, penguin.line([275, 672], [240, 692], [238, 706], [264, 709], [270, 729], [303, 721], [322, 739], [340, 725], [349, 700])],
    [AMBER, penguin.line([537, 670], [573, 690], [576, 704], [549, 709], [543, 728], [510, 721], [490, 739], [472, 724], [463, 697])],
  ],
  [ // sheep
    [WHITE, woolly(sheep.line([312, 215], [340, 275], [400, 278], [470, 265], [530, 260], [600, 280], [642, 330], [652, 400], [642, 480],
      [605, 528], [540, 533], [495, 515], [450, 528], [405, 528], [370, 545], [300, 543], [230, 532], [185, 490], [163, 420], [153, 350], [158, 285]), 36, 0.05)],
    [WHITE, woolly(sheep.loop([152, 130], [168, 97], [215, 82], [280, 94], [313, 130], [316, 160], [270, 160], [215, 150], [165, 148]), 14, 0.045)],
    [CREAM, sheep.line([152, 150], [145, 200], [150, 245], [175, 280], [220, 292], [265, 278], [290, 240], [300, 205])],
    [CREAM, sheep.line([150, 140], [110, 145], [78, 170], [85, 192], [120, 198], [147, 187])],
    [PINK, sheep.loop([143, 163], [110, 172], [97, 183], [125, 186], [143, 178])],
    [CREAM, sheep.line([322, 155], [360, 165], [388, 190], [375, 212], [340, 217], [302, 205])],
    [PINK, sheep.loop([306, 178], [335, 184], [362, 200], [345, 206], [310, 198])],
    [BLUE, sheep.dot(170, 186, 11, 17)],
    [BLUE, sheep.dot(268, 198, 13, 18)],
    [PINK, sheep.dot(205, 238, 17, 9)],
    [PINK, sheep.line([175, 258], [188, 270], [203, 272], [218, 271], [235, 262])],
    ...[ // legs and hooves: left edge, right edge, hoof
      [[[240, 552], [238, 590], [217, 622]], [[280, 555], [275, 625]], [[217, 622], [208, 650], [255, 655], [277, 628]]],
      [[[335, 555], [332, 600], [318, 628]], [[370, 555], [374, 630]], [[318, 628], [305, 655], [345, 663], [374, 638]]],
      [[[515, 542], [512, 590], [492, 612]], [[550, 545], [545, 620]], [[492, 612], [478, 638], [525, 643], [546, 622]]],
      [[[580, 545], [582, 590], [570, 625]], [[612, 540], [626, 625]], [[570, 625], [558, 655], [600, 657], [626, 630]]],
    ].flatMap(([left, right, hoof]) => [[CREAM, sheep.line(...left)], [CREAM, sheep.line(...right)], [BROWN, sheep.loop(...hoof)]]),
    [CREAM, sheep.line([400, 408], [420, 394], [426, 365])],
    [CREAM, sheep.line([215, 430], [235, 434], [258, 424])],
    [CREAM, sheep.line([562, 345], [580, 336], [588, 320])],
  ],
  RATS,
  [ // dog
    [CREAM, dog.line([205, 195], [210, 165], [185, 138], [150, 131], [112, 148], [97, 185], [110, 220], [145, 236], [180, 225], [190, 195], [170, 172], [145, 182])],
    [ORANGE, dog.line([208, 176], [270, 178], [340, 180], [385, 158], [408, 125], [416, 90])],
    [ORANGE, dog.line([126, 235], [130, 290], [138, 345], [116, 395])],
    [WHITE, dog.line([116, 395], [108, 440], [110, 465], [138, 474], [135, 430], [145, 400])],
    [ORANGE, dog.line([145, 400], [175, 375], [205, 335], [240, 300])],
    [WHITE, dog.line([180, 375], [163, 415], [160, 462], [140, 466])],
    [WHITE, dog.line([240, 300], [280, 315], [330, 330], [382, 332])],
    [WHITE, dog.line([382, 332], [392, 375], [402, 425], [412, 466], [442, 464], [426, 430], [428, 380], [431, 335])],
    [WHITE, dog.line([365, 338], [358, 375], [350, 425], [350, 467], [384, 472], [376, 440], [386, 390])],
    [WHITE, dog.line([431, 335], [442, 310], [470, 280], [487, 250], [497, 224])],
    [ORANGE, dog.line([400, 190], [405, 235], [425, 275], [431, 335])],
    [ORANGE, dogHead.line([420, 122], [421, 90], [436, 72], [448, 84], [456, 99], [470, 95], [485, 97], [498, 80], [512, 70], [518, 90], [515, 122])],
    [WHITE, dogHead.line([515, 122], [522, 142], [520, 160], [510, 172])],
    [WHITE, dogHead.line([505, 200], [488, 212], [462, 206], [435, 188], [421, 160], [427, 136], [450, 145])],
    [WHITE, dogHead.dot(469, 131, 5)],
    [WHITE, dogHead.dot(502, 130, 5)],
    [BLUE, dogHead.dot(502, 149, 9, 7)],
    [CREAM, dogHead.line([460, 165], [474, 170], [490, 167], [502, 159], [512, 164])],
    [PINK, dogHead.line([480, 171], [485, 190], [498, 197], [508, 187], [505, 168])],
    [BLUE, dog.line([436, 212], [462, 230], [495, 232])],
  ],
  TIGERS,
  [ // turtle
    [GREEN, oval(0, -0.3, 0.9, 0.95, -0.25, 0.25)],
    [GREEN, path([-0.9, -0.3], [0.9, -0.3])],
    [LIME, path([-0.55, -0.3], [-0.32, 0.18], [0.32, 0.18], [0.55, -0.3])],
    ...both(LIME, path([0.32, 0.18], [0.45, 0.5])),
    [CREAM, curve(false, [0.88, -0.1], [1.02, 0.2], [1.3, 0.28], [1.45, 0.05], [1.28, -0.16], [0.9, -0.28])],
    [WHITE, oval(1.24, 0.1, 0.045)],
    ...both(CREAM, path([0.68, -0.32], [0.74, -0.72], [0.42, -0.72], [0.36, -0.32])),
    [CREAM, path([-0.9, -0.28], [-1.15, -0.42], [-0.86, -0.36])],
  ],
  [ // cat, stretching
    // tail, back and hind legs
    [AMBER, cat.line([58, 83], [60, 62], [70, 44], [86, 33], [105, 30], [124, 35], [137, 47], [144, 64], [141, 74], [134, 77], [127, 72], [122, 58], [112, 48], [99, 45], [84, 50], [74, 62], [72, 79])],
    [AMBER, cat.line([72, 79], [86, 81], [98, 90], [106, 105], [114, 119])],
    [AMBER, cat.line([58, 83], [44, 96], [39, 115], [41, 138], [47, 162], [48, 182], [53, 194], [60, 201], [69, 198], [69, 189], [64, 179], [72, 162])],
    [AMBER, cat.line([66, 137], [72, 160], [90, 181], [106, 191], [126, 198])],
    [AMBER, cat.line([71, 168], [74, 181], [85, 188], [92, 184])],
    // front legs
    [AMBER, cat.line([126, 198], [145, 212], [170, 224], [194, 231], [204, 227], [208, 218], [202, 212], [184, 205], [167, 192])],
    [AMBER, cat.line([167, 192], [186, 202], [212, 209], [222, 203], [222, 194], [205, 189], [179, 173])],
    // head
    [YELLOW, cat.line([114, 119], [119, 113], [126, 115], [135, 122])],
    [YELLOW, cat.line([135, 122], [150, 118], [165, 118])],
    [YELLOW, cat.line([165, 118], [172, 110], [179, 109], [182, 120], [182, 134], [186, 150], [185, 164], [177, 174], [166, 180])],
    [YELLOW, cat.line([114, 119], [114, 130], [117, 142], [117, 158], [122, 171], [133, 179], [149, 182])],
    [AMBER, cat.line([123, 121], [128, 127])],
    [AMBER, cat.line([174, 116], [171, 122])],
    // face
    [YELLOW, cat.line([133, 149], [140, 146], [147, 150])],
    [YELLOW, cat.line([165, 147], [170, 142], [175, 143])],
    [AMBER, cat.loop([155, 154], [161, 153], [158, 158])],
    [AMBER, cat.line([145, 162], [150, 166], [156, 163], [158, 158])],
    [AMBER, cat.line([158, 158], [162, 163], [168, 162], [170, 156])],
    // toes
    ...[
      [[61, 195], [62, 199]], [[67, 194], [69, 197]], [[86, 183], [87, 187]],
      [[198, 224], [200, 229]], [[203, 220], [207, 221]], [[215, 202], [219, 205]], [[217, 198], [222, 198]],
    ].map((points) => [YELLOW, cat.line(...points)]),
  ],
  [ // monkey
    // head with the curl on top, and the ears
    [ORANGE, monkey.line([140, 50], [152, 38], [175, 32], [205, 35], [215, 30], [221, 27], [227, 32], [219, 37], [232, 55], [242, 78], [240, 102], [222, 130], [214, 136])],
    [ORANGE, monkey.line([139, 82], [128, 86], [112, 88], [118, 95], [104, 102], [118, 105])],
    [ORANGE, monkey.line([142, 48], [130, 39], [116, 42], [106, 56], [104, 72], [112, 85], [128, 85])],
    [CREAM, monkey.line([139, 60], [129, 46], [115, 53], [111, 68], [118, 80])],
    [ORANGE, monkey.line([242, 101], [256, 106], [260, 120], [254, 138], [241, 148], [229, 146], [222, 135])],
    [CREAM, monkey.line([240, 110], [251, 113], [250, 128], [240, 138], [230, 134])],
    // face
    [CREAM, monkey.line([149, 98], [145, 78], [152, 58], [172, 51], [190, 58], [198, 80])],
    [CREAM, monkey.line([198, 80], [215, 77], [230, 88], [230, 106], [214, 126], [208, 133])],
    [CREAM, monkey.line([149, 98], [132, 95], [119, 106], [120, 124], [133, 140], [150, 154], [175, 163], [198, 164], [213, 154], [214, 140], [206, 132])],
    [WHITE, monkey.dot(163, 93, 12, 14)],
    [BLUE, monkey.dot(163, 94, 5, 6)],
    [WHITE, monkey.dot(202, 116, 12, 13)],
    [BLUE, monkey.dot(202, 117, 5, 6)],
    [BROWN, monkey.line([168, 64], [177, 63], [183, 70])],
    [BROWN, monkey.line([213, 90], [220, 91], [225, 100])],
    [BROWN, monkey.dot(168, 121, 2)],
    [BROWN, monkey.dot(178, 128, 2)],
    [PINK, monkey.line([137, 110], [139, 128], [150, 143], [167, 151], [185, 150], [200, 140])],
    // arms and hands
    [ORANGE, monkey.line([101, 116], [120, 125], [134, 140])],
    [ORANGE, monkey.line([106, 152], [118, 153], [130, 150])],
    [CREAM, monkey.loop([74, 44], [86, 38], [98, 42], [102, 56], [103, 72], [97, 92], [93, 74], [84, 62], [76, 54])],
    [ORANGE, monkey.line([188, 165], [189, 182], [186, 198], [174, 205], [158, 203], [143, 196])],
    [ORANGE, monkey.line([148, 183], [165, 184], [168, 172])],
    [CREAM, monkey.loop([102, 174], [112, 163], [128, 166], [144, 178], [147, 189], [138, 196], [129, 185], [117, 188], [107, 183])],
    // belly, legs and feet
    [CREAM, monkey.line([121, 163], [134, 158], [148, 164], [156, 180])],
    [CREAM, monkey.line([115, 203], [118, 222], [130, 235], [146, 233], [156, 218])],
    [ORANGE, monkey.line([112, 202], [92, 199], [80, 210], [79, 226], [87, 249])],
    [ORANGE, monkey.line([106, 249], [105, 226], [116, 236], [132, 247], [139, 258], [137, 272], [118, 286])],
    [ORANGE, monkey.line([165, 222], [167, 252], [165, 272], [154, 288], [134, 300])],
    [CREAM, monkey.loop([106, 250], [80, 251], [58, 256], [50, 266], [54, 280], [62, 283], [66, 272], [84, 268], [104, 266])],
    [CREAM, monkey.loop([118, 288], [109, 302], [115, 322], [107, 333], [116, 340], [130, 337], [137, 322], [134, 301])],
    [ORANGE, monkey.line([128, 246], [120, 262], [106, 271], [90, 270], [83, 272], [93, 284], [99, 294], [93, 304])], // tail
    // branch and leaves
    [BROWN, monkey.line([16, 15], [45, 38], [58, 60], [70, 90], [76, 130], [82, 160], [76, 185], [79, 222])],
    [BROWN, monkey.line([53, 12], [70, 36])],
    [BROWN, monkey.line([97, 96], [101, 130], [110, 160])],
    [BROWN, monkey.line([84, 176], [100, 186], [118, 202], [150, 218], [185, 231], [225, 233], [270, 231])],
    [BROWN, monkey.line([146, 199], [175, 215], [215, 224], [255, 220], [302, 207])],
    [BROWN, monkey.line([209, 233], [220, 248], [236, 254])],
    ...[ // leaves
      [[18, 94], [26, 82], [42, 84], [36, 97]], [[50, 91], [64, 102], [53, 120], [40, 106]],
      [[272, 212], [266, 190], [282, 174], [310, 173], [302, 198]], [[306, 206], [326, 195], [348, 210], [357, 236], [328, 230]],
      [[232, 254], [254, 246], [278, 264], [284, 296], [252, 298], [232, 278]], [[217, 262], [227, 272], [214, 294], [195, 306], [192, 280]],
    ].map((points) => [GREEN, monkey.loop(...points)]),
  ],
];

// Spreads the sparks evenly along all lines of an animal. Simple animals need fewer than `max`:
// too many on top of each other would add up to white
function traceAnimal(lines, max) {
  const STEPS = 60;
  const lengths = lines.map(([, shape]) => {
    let length = 0;
    for (let i = 0; i < STEPS; i++) {
      const a = shape(i / STEPS), b = shape((i + 1) / STEPS);
      length += Math.hypot(b.x - a.x, b.y - a.y);
    }
    return length;
  });
  const total = lengths.reduce((a, b) => a + b);
  const count = Math.min(max, Math.round(total * 30));
  let line = 0;
  let start = 0;
  return Array.from({ length: count }, (_, i) => {
    const at = (i + 0.5) / count * total;
    while (line < lines.length - 1 && at > start + lengths[line]) start += lengths[line++];
    const [color, shape] = lines[line];
    const { x, y } = shape((at - start) / lengths[line]);
    return { color: color.clone().multiplyScalar(0.7), x, y };
  });
}

const DRAG = 1.9; // as in the shader of the sparks, which end up at velocity / DRAG
const ANIMAL_SIZE = 13 / DRAG; // final size of one unit of an animal

function makeFireworks(world, sound, light) {
  const SPARKS = reduced ? 90 : 230;
  const GHOSTS = reduced ? 1 : 9; // each spark is drawn several times, slightly delayed, as a glowing tail
  const ANIMAL_SPARKS = reduced ? 500 : 800;
  const TRAIL = 36;
  const uRatio = { value: 1 };
  const flash = { power: 0, color: new THREE.Vector3(1, 1, 1) };

  const fragmentShader = `varying vec4 vColor;
    void main() {
      float d = length(gl_PointCoord - .5) * 2.;
      gl_FragColor = vec4(vColor.rgb + .5 * smoothstep(.35, 0., d), vColor.a * smoothstep(1., .1, d));
    }`;
  const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fragmentShader };

  // A fixed set of rockets is reused, so memory use stays constant
  // The first ones are only for animals: one for each member of the largest group
  const ANIMAL_SLOTS = 3;
  const allSlots = Array.from({ length: ANIMAL_SLOTS + (reduced ? 14 : 36) }, (_, index) => {
    const sparkCount = index < ANIMAL_SLOTS ? ANIMAL_SPARKS : SPARKS;
    const POINTS = sparkCount * GHOSTS;
    const seeds = new Float32Array(POINTS);
    for (let i = 0; i < POINTS; i++) seeds[i] = i % GHOSTS ? seeds[i - 1] : Math.random();
    const sparks = new THREE.BufferGeometry();
    sparks.setAttribute('position', new THREE.BufferAttribute(new Float32Array(POINTS * 3), 3)); // velocity
    sparks.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(POINTS * 3), 3));
    sparks.setAttribute('ghost', new THREE.BufferAttribute(Float32Array.from({ length: POINTS }, (_, i) => (i % GHOSTS) / GHOSTS), 1));
    sparks.setAttribute('seed', new THREE.BufferAttribute(seeds, 1));
    const burst = new THREE.Points(sparks, new THREE.ShaderMaterial({
      ...additive,
      uniforms: { uRatio, uAge: { value: 0 }, uLife: { value: 1 }, uFall: { value: 1 }, uOrigin: { value: new THREE.Vector3() } },
      vertexShader: `attribute vec3 tint; attribute float seed, ghost; varying vec4 vColor;
        uniform float uAge, uLife, uFall, uRatio; uniform vec3 uOrigin;
        void main() {
          float age = max(uAge - ghost * (.16 + .22 * uAge), 0.);
          vec3 p = uOrigin + position * (1. - exp(-age * 1.9)) / 1.9;
          p.y -= uFall * age * age;
          float life = clamp(uAge / (uLife * (.7 + .3 * seed)), 0., 1.);
          float twinkle = mix(1., .45 + .55 * sin(uAge * 28. + seed * 80.), smoothstep(.45, .8, life));
          vColor = vec4(mix(tint, vec3(1.), exp(-uAge * 7.) * .8), pow(1. - life, .9) * twinkle * pow(1. - ghost, 1.5));
          vec4 v = modelViewMatrix * vec4(p, 1.);
          gl_PointSize = uRatio * (.55 + .45 * seed) * (1. - .4 * life) * (1. - .55 * ghost) * 56. / -v.z;
          gl_Position = projectionMatrix * v;
        }`,
    }));

    const tail = new THREE.BufferGeometry();
    tail.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL * 3), 3));
    tail.setAttribute('lag', new THREE.BufferAttribute(Float32Array.from({ length: TRAIL }, (_, i) => i / TRAIL), 1));
    const trail = new THREE.Points(tail, new THREE.ShaderMaterial({
      ...additive,
      uniforms: { uRatio, uProgress: { value: 0 }, uStart: { value: new THREE.Vector3() }, uEnd: { value: new THREE.Vector3() } },
      vertexShader: `attribute float lag; varying vec4 vColor;
        uniform float uProgress, uRatio; uniform vec3 uStart, uEnd;
        void main() {
          float t = clamp(uProgress - lag * .22, 0., 1.);
          vec3 p = mix(uStart, uEnd, 1. - pow(1. - t, 1.8));
          p.x += sin(lag * 60. + uProgress * 40.) * .12 * lag;
          vColor = vec4(1., .78, .42, (1. - lag) * .8 * step(.001, t));
          vec4 v = modelViewMatrix * vec4(p, 1.);
          gl_PointSize = uRatio * (1. - .7 * lag) * 44. / -v.z;
          gl_Position = projectionMatrix * v;
        }`,
    }));
    for (const points of [burst, trail]) {
      points.frustumCulled = false;
      points.visible = false;
      world.add(points);
    }
    return { burst, trail, sparkCount, animal: null, hold: 0, state: 'idle', age: 0, delay: 0, rise: 1, volume: 1, size: 1, kind: 'sphere', born: 0 };
  });

  const animalSlots = allSlots.slice(0, ANIMAL_SLOTS);
  const slots = allSlots.slice(ANIMAL_SLOTS);

  let counter = 0;

  // Rockets launched together with the same delay and rise explode in the same frame
  function launch(x, y, { delay = 0, rise = rand(0.95, 1.25), volume = 1, size = 1, animal = null, member = 0, hold = 0 } = {}) {
    const slot = animal ? animalSlots[member] : slots.find((s) => s.state === 'idle') || slots.reduce((a, b) => (a.born < b.born ? a : b));
    slot.burst.visible = slot.trail.visible = false;
    slot.state = 'waiting';
    slot.delay = delay;
    slot.born = counter++;
    slot.rise = rise;
    slot.volume = volume;
    slot.size = size;
    slot.animal = animal;
    slot.hold = hold; // extra seconds an animal stays, to wait for the rest of its group
    slot.kind = animal ? 'animal' : ['sphere', 'sphere', 'willow', 'ring'][Math.floor(Math.random() * 4)];
    slot.trail.material.uniforms.uStart.value.set(x * 0.85 + rand(-2, 2), 0, FIREWORK_Z);
    slot.trail.material.uniforms.uEnd.value.set(x, y, FIREWORK_Z);
  }

  // Removes the animals in the sky before the next ones come
  function clearAnimals() {
    for (const slot of animalSlots) {
      slot.burst.visible = slot.trail.visible = false;
      slot.state = 'idle';
    }
  }

  function explode(slot) {
    const { burst, kind } = slot;
    const u = burst.material.uniforms;
    const palette = kind === 'willow' ? GOLD : kind === 'animal' ? [slot.animal[0][0], WHITE] : PALETTES[Math.floor(Math.random() * PALETTES.length)];
    const velocity = burst.geometry.attributes.position;
    const tint = burst.geometry.attributes.tint;
    const speed = rand(14, 20) * slot.size;
    const v = new THREE.Vector3();
    const tilt = new THREE.Euler(rand(-0.9, 0.9), rand(-0.6, 0.6), 0);
    const outline = slot.animal && traceAnimal(slot.animal, slot.sparkCount);
    const count = outline ? outline.length : slot.sparkCount;
    burst.geometry.setDrawRange(0, count * GHOSTS);
    for (let i = 0; i < count; i++) {
      const outer = i < count * 0.7;
      let c = palette[outer ? 0 : 1];
      if (outline) {
        // Flat and facing the viewer, so the shape stays recognisable while it grows
        v.set(outline[i].x, outline[i].y, 0).multiplyScalar(ANIMAL_SIZE * DRAG);
        c = outline[i].color;
      } else if (kind === 'ring' && outer) {
        const a = Math.random() * Math.PI * 2;
        v.set(Math.cos(a), 0.15 * rand(-1, 1), Math.sin(a)).applyEuler(tilt).multiplyScalar(speed * 1.15);
      } else {
        v.randomDirection().multiplyScalar(speed * (outer ? rand(0.88, 1) : rand(0.3, 0.55)));
      }
      for (let j = i * GHOSTS; j < (i + 1) * GHOSTS; j++) {
        velocity.setXYZ(j, v.x, v.y, v.z);
        tint.setXYZ(j, c.x, c.y, c.z);
      }
    }
    velocity.needsUpdate = tint.needsUpdate = true;
    u.uOrigin.value.copy(slot.trail.material.uniforms.uEnd.value);
    u.uLife.value = kind === 'willow' ? 4 : kind === 'animal' ? 3.8 + slot.hold : 2.9;
    u.uFall.value = kind === 'willow' ? 0.85 : kind === 'animal' ? 0.2 / (1 + slot.hold) ** 2 : 0.6;
    u.uAge.value = 0;
    slot.state = 'burst';
    slot.age = 0;
    slot.trail.visible = false;
    burst.visible = true;

    flash.power = reduced ? 0.35 : 1;
    flash.color.copy(palette[0]);
    shared.uFlashPos.value.copy(u.uOrigin.value);
    light.position.copy(u.uOrigin.value);
    light.color.setRGB(palette[0].x, palette[0].y, palette[0].z, THREE.SRGBColorSpace);
    sound.bang(kind === 'willow', slot.volume);
  }

  function update(dt) {
    for (const slot of allSlots) {
      if (slot.state === 'idle') continue;
      slot.age += dt;
      if (slot.state === 'waiting') {
        slot.delay -= dt;
        if (slot.delay > 0) continue;
        slot.state = 'rising';
        slot.age = 0;
        slot.trail.material.uniforms.uProgress.value = 0;
        slot.trail.visible = true;
        sound.whistle(slot.rise, slot.volume);
      } else if (slot.state === 'rising') {
        slot.trail.material.uniforms.uProgress.value = slot.age / slot.rise;
        if (slot.age >= slot.rise) explode(slot);
      } else {
        const u = slot.burst.material.uniforms;
        u.uAge.value = slot.age;
        if (slot.age > u.uLife.value) {
          slot.burst.visible = false;
          slot.state = 'idle';
        }
      }
    }
    flash.power *= Math.exp(-dt * 1.7);
    shared.uFlash.value.copy(flash.color).multiplyScalar(flash.power);
    light.intensity = flash.power * 1.6;
  }

  return { launch, clearAnimals, update, uRatio };
}

/* ---------- putting it together ---------- */

export function createScene(canvas, sound) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  const world = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 900);

  world.add(new THREE.HemisphereLight(0x8fb0e0, 0x3a3428, 0.75));
  const moon = new THREE.DirectionalLight(0xa9c4f0, 0.8);
  moon.position.set(-12, 14, 10);
  const flashLight = new THREE.PointLight(0xffffff, 0, 0, 0);
  world.add(moon, flashLight);

  const stars = makeStars();
  const dunes = new THREE.Group();
  dunes.add(makeSand(), makeGrass());
  const boardwalk = makeBoardwalk();
  const lighthouse = makeLighthouse();
  lighthouse.group.position.z = -42;
  world.add(makeSky(), stars, makeSea(), dunes, boardwalk, lighthouse.group);

  const chairs = [
    ['#2f6fb5', -4.6, 1.2, 0.5], ['#c8403a', -3.1, -2.6, 0.25],
    ['#2f8f7a', 5.0, 0.4, -0.5], ['#2f6fb5', 4.4, -3.6, -0.2],
  ].map(([color, x, z, turn]) => {
    const korb = makeStrandkorb(color);
    korb.position.z = z;
    korb.rotation.y = turn;
    world.add(korb);
    return { korb, x, z };
  });

  const fireworks = makeFireworks(world, sound, flashLight);

  let width, height;
  let quality = 1; // lowered on slow phones

  // Portrait screens show a narrow slice, so everything moves closer together
  function resize() {
    // Size of the canvas, not of the window: the two differ while a phone shows its address bar
    width = canvas.clientWidth || innerWidth;
    height = canvas.clientHeight || innerHeight;
    const aspect = width / height;
    const ratio = Math.min(devicePixelRatio || 1, 2) * quality;
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    // Point sizes are in pixels: scale them with the height of the view
    fireworks.uRatio.value = ratio * height / 90;
    stars.material.uniforms.uRatio.value = ratio;
    const wide = clamp((aspect - 0.45) / 1.15, 0, 1);
    camera.aspect = aspect;
    camera.fov = lerp(66, 50, wide);
    camera.updateProjectionMatrix();
    const spread = lerp(0.42, 1, wide);
    dunes.scale.x = spread;
    boardwalk.position.x = lerp(0.2, 0.6, wide);
    lighthouse.group.position.x = lerp(9, 25, wide);
    for (const { korb, x, z } of chairs) {
      korb.position.x = x * lerp(0.58, 1, wide);
      korb.position.y = sandHeight(korb.position.x / spread, z) - 0.04;
    }
  }
  resize();
  new ResizeObserver(resize).observe(canvas);

  // Visible half width at the distance of the fireworks
  const halfWidth = () => Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect * (14 - FIREWORK_Z);

  // Automatic rockets: beside the greeting on wide screens. On narrow ones near the centre,
  // smaller, between the greeting and the animals
  function launchAuto(side, options) {
    if (camera.aspect > 1.2) fireworks.launch(side * rand(0.5, 0.82) * halfWidth(), rand(12, 24), options);
    else fireworks.launch(side * rand(0.05, 0.45) * halfWidth(), rand(18, 21), { size: 0.7, ...options });
  }

  // In the middle, low enough to leave the greeting readable
  function launchMiddle(options) {
    fireworks.launch(rand(-0.12, 0.12) * halfWidth(), camera.aspect > 1.2 ? rand(8.5, 10) : rand(9, 17), options);
  }

  // The animals take turns in the middle; each one has faded before the next one opens
  const ANIMAL_PAUSE = 3;
  const GROUP_DELAY = 1; // seconds between the animals of a group
  let animalCount = 0;
  let animalAt = 0;
  function launchAnimal(options = {}) {
    const { delay = 0 } = options;
    const animal = ANIMALS[animalCount++ % ANIMALS.length];
    const group = animal.group || [{ lines: animal, x: 0, y: 0 }];
    const middle = camera.aspect > 1.2 ? 9 : 10.5;
    animalAt = time + delay + (group.length - 1) * GROUP_DELAY; // the pause counts from the last one
    fireworks.clearAnimals();
    group.forEach(({ lines, x, y }, member) => {
      fireworks.launch(x * ANIMAL_SIZE, middle + y * ANIMAL_SIZE,
        { rise: 1.1, ...options, delay: delay + member * GROUP_DELAY, animal: lines, member, hold: (group.length - 1 - member) * GROUP_DELAY });
    });
  }
  // Other rockets use the middle only while no animal is to be seen there
  const middleFree = () => time > animalAt + 3.5 && time < animalAt + ANIMAL_PAUSE - 2.5;

  // Several rockets that explode at the same moment
  function launchVolley(count, options) {
    const together = { rise: rand(0.95, 1.25), volume: 1 / Math.sqrt(count), ...options };
    for (let i = 0; i < count; i++) launchAuto(i % 2 ? 1 : -1, together);
    if (middleFree()) launchMiddle(together);
  }

  const raycaster = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -FIREWORK_Z);
  const hit = new THREE.Vector3();

  let party = false;
  let nextAuto = 0;
  let time = 0;
  let last = performance.now();
  let frames = 0;
  let frameTime = 0;

  renderer.setAnimationLoop((now) => {
    const elapsed = (now - last) / 1000;
    const dt = Math.min(elapsed, 0.05);
    last = now;

    // Below about 40 frames per second: render fewer pixels
    if (elapsed < 0.25) {
      frames++;
      frameTime += elapsed;
    }
    if (frames === 60) {
      if (frameTime / frames > 1 / 40 && quality > 0.5) {
        quality = Math.max(0.5, quality * 0.8);
        resize();
      }
      frames = frameTime = 0;
    }
    time += dt;
    shared.uTime.value = time;
    lighthouse.beam.rotation.y = time * 0.45;
    camera.position.set(reduced ? 0 : Math.sin(time * 0.13) * 0.4, 3.1, 14);
    camera.lookAt(0, 7, -20);

    // With reduced motion the animals come only once
    if (party && time > animalAt + ANIMAL_PAUSE && (!reduced || animalCount < ANIMALS.length)) launchAnimal();
    if (party && !reduced && time > nextAuto) {
      if (Math.random() < 0.4) launchVolley(3 + Math.floor(Math.random() * 3));
      else if (middleFree()) launchMiddle();
      else launchAuto(Math.random() < 0.5 ? -1 : 1);
      nextAuto = time + rand(0.8, 1.8);
    }
    fireworks.update(dt);
    renderer.render(world, camera);
  });

  // Position on the screen, in pixels, of a point given relative to the lighthouse
  const project = (x, y) => {
    const p = new THREE.Vector3(x, y, 0).add(lighthouse.group.position).project(camera);
    return { x: (p.x + 1) / 2 * width, y: (1 - p.y) / 2 * height };
  };

  return {
    lighthouseArea() {
      const lamp = project(0, lighthouse.lampY);
      return {
        x: lamp.x,
        lampY: lamp.y,
        left: project(-1.3, 1).x,
        right: project(1.3, 1).x,
        top: project(0, lighthouse.topY).y,
        bottom: project(0, 1).y,
      };
    },
    salvo() {
      party = true;
      nextAuto = time + 5;
      const count = reduced ? 3 : 10;
      for (let i = 0; i < count; i++) {
        if (i === 2 || i === 5) launchMiddle({ delay: i * 0.3 });
        else launchAuto(i % 2 ? 1 : -1, { delay: i * 0.3 });
      }
      const finale = { delay: count * 0.3 + 0.9, rise: 1.1 };
      launchAnimal(finale);
      if (!reduced) launchVolley(6, finale);
    },
    launchAt(clientX, clientY) {
      raycaster.setFromCamera(new THREE.Vector2(clientX / width * 2 - 1, 1 - clientY / height * 2), camera);
      if (!raycaster.ray.intersectPlane(plane, hit)) return;
      // Clicks on the beach or sea still send the rocket into the sky
      fireworks.launch(hit.x, hit.y < 8 ? rand(12, 22) : hit.y);
    },
  };
}
