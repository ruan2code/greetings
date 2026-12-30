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

function makeFireworks(world, sound, light) {
  const SPARKS = reduced ? 90 : 230;
  const GHOSTS = reduced ? 1 : 9; // each spark is drawn several times, slightly delayed, as a glowing tail
  const POINTS = SPARKS * GHOSTS;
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
  const slots = Array.from({ length: 14 }, () => {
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
    return { burst, trail, state: 'idle', age: 0, delay: 0, rise: 1, kind: 'sphere', born: 0 };
  });

  let counter = 0;

  function launch(x, y, delay = 0) {
    const slot = slots.find((s) => s.state === 'idle') || slots.reduce((a, b) => (a.born < b.born ? a : b));
    slot.burst.visible = slot.trail.visible = false;
    slot.state = 'waiting';
    slot.delay = delay;
    slot.born = counter++;
    slot.rise = rand(0.95, 1.25);
    slot.kind = ['sphere', 'sphere', 'willow', 'ring'][Math.floor(Math.random() * 4)];
    slot.trail.material.uniforms.uStart.value.set(x * 0.85 + rand(-2, 2), 0, FIREWORK_Z);
    slot.trail.material.uniforms.uEnd.value.set(x, y, FIREWORK_Z);
  }

  function explode(slot) {
    const { burst, kind } = slot;
    const u = burst.material.uniforms;
    const palette = kind === 'willow' ? GOLD : PALETTES[Math.floor(Math.random() * PALETTES.length)];
    const velocity = burst.geometry.attributes.position;
    const tint = burst.geometry.attributes.tint;
    const speed = rand(14, 20);
    const v = new THREE.Vector3();
    const tilt = new THREE.Euler(rand(-0.9, 0.9), rand(-0.6, 0.6), 0);
    for (let i = 0; i < SPARKS; i++) {
      const outer = i < SPARKS * 0.7;
      if (kind === 'ring' && outer) {
        const a = Math.random() * Math.PI * 2;
        v.set(Math.cos(a), 0.15 * rand(-1, 1), Math.sin(a)).applyEuler(tilt).multiplyScalar(speed * 1.15);
      } else {
        v.randomDirection().multiplyScalar(speed * (outer ? rand(0.88, 1) : rand(0.3, 0.55)));
      }
      const c = palette[outer ? 0 : 1];
      for (let j = i * GHOSTS; j < (i + 1) * GHOSTS; j++) {
        velocity.setXYZ(j, v.x, v.y, v.z);
        tint.setXYZ(j, c.x, c.y, c.z);
      }
    }
    velocity.needsUpdate = tint.needsUpdate = true;
    u.uOrigin.value.copy(slot.trail.material.uniforms.uEnd.value);
    u.uLife.value = kind === 'willow' ? 4 : 2.9;
    u.uFall.value = kind === 'willow' ? 0.85 : 0.6;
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
    sound.bang(kind === 'willow');
  }

  function update(dt) {
    for (const slot of slots) {
      if (slot.state === 'idle') continue;
      slot.age += dt;
      if (slot.state === 'waiting') {
        slot.delay -= dt;
        if (slot.delay > 0) continue;
        slot.state = 'rising';
        slot.age = 0;
        slot.trail.material.uniforms.uProgress.value = 0;
        slot.trail.visible = true;
        sound.whistle(slot.rise);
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

  return { launch, update, uRatio };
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

  // Automatic rockets: beside the greeting on wide screens, below it on narrow ones
  function launchAuto(side, delay) {
    if (camera.aspect > 1.2) fireworks.launch(side * rand(0.5, 0.82) * halfWidth(), rand(12, 24), delay);
    else fireworks.launch(side * rand(0.1, 0.6) * halfWidth(), rand(8.5, 13), delay);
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

    if (party && !reduced && time > nextAuto) {
      launchAuto(Math.random() < 0.5 ? -1 : 1);
      nextAuto = time + rand(1.6, 3.6);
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
      const count = reduced ? 3 : 6;
      for (let i = 0; i < count; i++) {
        launchAuto(i % 2 ? 1 : -1, i * 0.38);
      }
    },
    launchAt(clientX, clientY) {
      raycaster.setFromCamera(new THREE.Vector2(clientX / width * 2 - 1, 1 - clientY / height * 2), camera);
      if (!raycaster.ray.intersectPlane(plane, hit)) return;
      // Clicks on the beach or sea still send the rocket into the sky
      fireworks.launch(hit.x, hit.y < 8 ? rand(12, 22) : hit.y);
    },
  };
}
