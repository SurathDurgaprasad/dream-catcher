// Night around the catcher: sky with stars, the moon, two rows of pines,
// low moonlit mist between them, and slow drifting motes of dust and pollen
// that catch the light (a few of them are fireflies that glow and fade).
import * as THREE from 'three';
import { moonTexture, treelineTexture, glowTexture, rng } from './textures.js';

export const MOON_DIR = new THREE.Vector3(-0.5, 0.42, -0.76).normalize();

export function buildSky(scene, reducedMotion, opts = {}) {
  const lite = !!opts.lite;
  const uniforms = { uTime: { value: 0 }, uMoon: { value: MOON_DIR.clone() } };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(60, 48, 24),
    new THREE.ShaderMaterial({
      uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `varying vec3 vDir; uniform float uTime; uniform vec3 uMoon;
        float hash(vec3 p) { p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float noise(vec3 p) {
          vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
        }
        float stars(vec3 d, float scale, float keep) {
          vec3 p = d * scale; vec3 c = floor(p); vec3 f = fract(p) - 0.5;
          float r = hash(c);
          if (r < keep) return 0.0;
          vec3 o = vec3(hash(c + 1.3), hash(c + 2.7), hash(c + 4.1)) - 0.5;
          float s = smoothstep(0.16, 0.0, length(f - o * 0.6));
          float tw = 0.65 + 0.35 * sin(uTime * (0.6 + r * 2.5) + r * 60.0);
          return s * tw * (r - keep) / (1.0 - keep);
        }
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 zenith = vec3(0.003, 0.009, 0.013);
          vec3 horizon = vec3(0.028, 0.052, 0.056);
          vec3 below = vec3(0.004, 0.008, 0.009);
          vec3 col = h > 0.0 ? mix(horizon, zenith, pow(h, 0.55)) : mix(horizon, below, pow(-h, 0.35));
          float m = max(dot(d, uMoon), 0.0);
          col += vec3(0.12, 0.15, 0.14) * pow(m, 18.0) + vec3(0.03, 0.045, 0.045) * pow(m, 4.0);
          float vis = smoothstep(0.0, 0.18, h) * (1.0 - pow(m, 30.0));
          // a faint band of the galaxy
          vec3 bandN = normalize(vec3(0.35, 0.55, 0.75));
          float band = exp(-pow(dot(d, bandN), 2.0) * 22.0) * (0.45 + 0.55 * noise(d * 7.0)) * noise(d * 3.0 + 4.0);
          col += vec3(0.05, 0.065, 0.075) * band * vis;
          float s = stars(d, 260.0, 0.93) * 0.9 + stars(d, 110.0, 0.985) * 1.6 + band * stars(d, 420.0, 0.85) * 0.7;
          col += vec3(0.9, 0.94, 1.0) * s * vis;
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);

  // moon
  const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTexture(), depthWrite: false, fog: false, color: 0xffffff }));
  moon.position.copy(MOON_DIR).multiplyScalar(45);
  moon.scale.setScalar(11);
  moon.renderOrder = -9;
  scene.add(moon);

  // pines: a near dark row and a far misty row
  const rows = [
    { r: 26, h: 9, y: -6.3, color: 0x03090a, seed: 5, density: 1.1, opacity: 1 },
    { r: 40, h: 12, y: -7.4, color: 0x0c1c1f, seed: 9, density: 1.4, opacity: 0.9 },
  ];
  rows[0].order = -8.2; rows[1].order = -8.6;
  for (const row of rows.reverse()) {
    const tex = treelineTexture(row.seed, row.density);
    tex.repeat.set(3, 1);
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(row.r, row.r, row.h, 96, 1, true),
      new THREE.MeshBasicMaterial({ color: row.color, alphaMap: tex, transparent: true, side: THREE.BackSide, depthWrite: false, fog: false, opacity: row.opacity }),
    );
    band.position.y = row.y;
    band.renderOrder = row.order;
    scene.add(band);
  }

  // mist: open bands with a soft vertical fade and slow, seamless swirls,
  // a little brighter on the side facing the moon. One cheap pass each.
  const mistUniforms = { uTime: { value: 0 } };
  const mistMat = (color, opacity) => new THREE.ShaderMaterial({
    uniforms: { uTime: mistUniforms.uTime, uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity }, uMoon: { value: MOON_DIR.clone() } },
    transparent: true, depthWrite: false, side: THREE.BackSide,
    vertexShader: `varying vec2 vUv; varying vec3 vDir;
      void main() { vUv = uv; vDir = normalize((modelMatrix * vec4(position, 1.0)).xyz);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec2 vUv; varying vec3 vDir; uniform float uTime; uniform vec3 uColor; uniform float uOpacity; uniform vec3 uMoon;
      void main() {
        float u = vUv.x * 6.2831853;
        float n = 0.55 + 0.25 * sin(u * 7.0 + uTime * 0.03) + 0.2 * sin(u * 17.0 - uTime * 0.05 + vUv.y * 4.0);
        float a = smoothstep(0.0, 0.4, vUv.y) * smoothstep(1.0, 0.5, vUv.y) * n * uOpacity;
        float m = max(dot(normalize(vDir.xz), normalize(uMoon.xz)), 0.0);
        gl_FragColor = vec4(uColor * (0.75 + 0.7 * m * m * m), a);
        #include <colorspace_fragment>
      }`,
  });
  const mists = [{ r: 33, h: 5, y: -5.4, color: 0x2a4447, opacity: 0.42, order: -8.4 }];
  if (!lite) mists.push({ r: 21, h: 3.6, y: -6.9, color: 0x1f3538, opacity: 0.3, order: -8.0 });
  for (const m of mists) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(m.r, m.r, m.h, 64, 1, true), mistMat(m.color, m.opacity));
    band.position.y = m.y;
    band.renderOrder = m.order;
    band.frustumCulled = false;
    scene.add(band);
  }

  // motes: soft round points, bigger and blurrier when close, like out-of-focus dust
  const rand = rng(77);
  const COUNT = lite ? 220 : 380;
  const pos = new Float32Array(COUNT * 3), seed = new Float32Array(COUNT * 4);
  for (let i = 0; i < COUNT; i++) {
    pos[i * 3] = (rand() - 0.5) * 9;
    pos[i * 3 + 1] = -2.2 + rand() * 5;
    pos[i * 3 + 2] = -5 + rand() * 8;
    seed[i * 4] = rand(); seed[i * 4 + 1] = rand(); seed[i * 4 + 2] = rand(); seed[i * 4 + 3] = rand();
  }
  const mg = new THREE.BufferGeometry();
  mg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  mg.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
  const moteUniforms = {
    uTime: { value: 0 }, uMap: { value: glowTexture(64) }, uScale: { value: 1 }, uMove: { value: reducedMotion ? 0.15 : 1 }, uBlink: { value: reducedMotion ? 0 : 1 },
  };
  const motes = new THREE.Points(mg, new THREE.ShaderMaterial({
    uniforms: moteUniforms,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec4 seed; uniform float uTime; uniform float uScale; uniform float uMove; uniform float uBlink;
      varying float vA; varying float vWarm;
      void main() {
        vec3 p = position;
        float t = uTime * uMove;
        p.x += sin(t * (0.05 + seed.x * 0.12) + seed.y * 30.0) * 0.6;
        p.y += sin(t * (0.04 + seed.z * 0.1) + seed.w * 30.0) * 0.4 + mod(t * 0.02 * (0.3 + seed.x), 1.0) * 0.0;
        p.z += cos(t * (0.05 + seed.w * 0.1) + seed.x * 30.0) * 0.5;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float dist = -mv.z;
        // farther than about 3.5 units: small and crisp; nearer: wide and faint (out of focus)
        float focus = abs(dist - 3.6);
        float size = (0.8 + seed.y * 1.4) + focus * focus * 0.9;
        gl_PointSize = clamp(size * uScale * 10.0 / max(dist, 0.3), 1.0, 48.0);
        vA = (0.1 + 0.45 * seed.z) / (1.0 + focus * focus * 3.0) * (0.55 + 0.45 * sin(uTime * (0.4 + seed.w) + seed.x * 40.0));
        vWarm = seed.w;
        // the warm ones are fireflies: a slow glow that rises and fades (steady under reduced motion)
        if (seed.w > 0.8) {
          float blink = pow(max(0.0, sin(uTime * (0.3 + seed.x * 0.45) + seed.y * 50.0)), 6.0);
          vA *= mix(0.9, 0.35 + 2.6 * blink, uBlink);
        }
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform sampler2D uMap; varying float vA; varying float vWarm;
      void main() {
        float a = texture2D(uMap, gl_PointCoord).r;
        vec3 c = mix(vec3(0.75, 0.88, 0.86), vec3(1.0, 0.86, 0.62), step(0.8, vWarm));
        gl_FragColor = vec4(c * a * vA, 1.0);
      }`,
  }));
  motes.frustumCulled = false;
  scene.add(motes);

  return {
    update(t) { uniforms.uTime.value = t; moteUniforms.uTime.value = t; mistUniforms.uTime.value = t; },
    setMotion(isReduced) { moteUniforms.uMove.value = isReduced ? 0.15 : 1; moteUniforms.uBlink.value = isReduced ? 0 : 1; },
    setPixelScale(s) { moteUniforms.uScale.value = s; },
  };
}
