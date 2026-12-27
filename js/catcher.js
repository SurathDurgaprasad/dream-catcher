// The dream catcher itself: a leather-wrapped hoop, a hand-knotted sinew web,
// woven beads, and strands of beads and feathers that hang and sway.
import * as THREE from 'three';
import { leatherWrap, featherTexture, rng } from './textures.js';

export const HOOP_R = 1;
const TUBE_R = 0.045;
const THREAD_R = 0.0032;
const PIVOT_Y = HOOP_R + 0.32; // where the hanging loop is tied

// Many straight thread pieces in one mesh: a thin cylinder per edge.
function threadGeometry(edges, radius, sides = 6) {
  const pos = [], nor = [], idx = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
  const u = new THREE.Vector3(), w = new THREE.Vector3(), up = new THREE.Vector3();
  for (const [p, q] of edges) {
    a.copy(p); b.copy(q);
    d.subVectors(b, a).normalize();
    up.set(0, 0, 1);
    if (Math.abs(d.dot(up)) > 0.9) up.set(1, 0, 0);
    u.crossVectors(d, up).normalize();
    w.crossVectors(d, u).normalize();
    const base = pos.length / 3;
    for (let s = 0; s < sides; s++) {
      const ang = (s / sides) * Math.PI * 2;
      const nx = u.x * Math.cos(ang) + w.x * Math.sin(ang);
      const ny = u.y * Math.cos(ang) + w.y * Math.sin(ang);
      const nz = u.z * Math.cos(ang) + w.z * Math.sin(ang);
      pos.push(a.x + nx * radius, a.y + ny * radius, a.z + nz * radius);
      pos.push(b.x + nx * radius, b.y + ny * radius, b.z + nz * radius);
      nor.push(nx, ny, nz, nx, ny, nz);
    }
    for (let s = 0; s < sides; s++) {
      const s2 = (s + 1) % sides;
      const i0 = base + s * 2, i1 = base + s * 2 + 1, j0 = base + s2 * 2, j1 = base + s2 * 2 + 1;
      idx.push(i0, j0, i1, i1, j0, j1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

// A rope whose points move every frame (fixed topology, positions rewritten).
class Rope {
  constructor(count, radius, material, sides = 5) {
    this.count = count; this.radius = radius; this.sides = sides;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(count * sides * 3);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * sides * 3), 3));
    const idx = [];
    for (let i = 0; i < count - 1; i++) {
      for (let s = 0; s < sides; s++) {
        const s2 = (s + 1) % sides;
        const a = i * sides + s, b = i * sides + s2, c = (i + 1) * sides + s, d = (i + 1) * sides + s2;
        idx.push(a, b, c, c, b, d);
      }
    }
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this._t = new THREE.Vector3(); this._u = new THREE.Vector3(); this._w = new THREE.Vector3();
  }
  update(points) {
    const { sides, radius, pos } = this;
    const t = this._t, u = this._u, w = this._w;
    const nor = this.mesh.geometry.attributes.normal.array;
    for (let i = 0; i < this.count; i++) {
      const p = points[i];
      const q = points[Math.min(i + 1, this.count - 1)], o = points[Math.max(i - 1, 0)];
      t.subVectors(q, o).normalize();
      u.set(0, 0, 1);
      if (Math.abs(t.z) > 0.9) u.set(1, 0, 0);
      u.cross(t).normalize();
      w.crossVectors(t, u);
      for (let s = 0; s < sides; s++) {
        const ang = (s / sides) * Math.PI * 2, c = Math.cos(ang), sn = Math.sin(ang);
        const k = (i * sides + s) * 3;
        const nx = u.x * c + w.x * sn, ny = u.y * c + w.y * sn, nz = u.z * c + w.z * sn;
        pos[k] = p.x + nx * radius; pos[k + 1] = p.y + ny * radius; pos[k + 2] = p.z + nz * radius;
        nor[k] = nx; nor[k + 1] = ny; nor[k + 2] = nz;
      }
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.normal.needsUpdate = true;
  }
}

// Make a standard material glow with travelling "ripples" of light.
// Each ripple is a ring that runs outward from where a dream landed.
export function addRipples(material, uniforms) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uRip = uniforms.uRip;
    shader.uniforms.uRipCol = uniforms.uRipCol;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        #ifdef USE_INSTANCING
          vWPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWPos; uniform float uTime; uniform vec4 uRip[4]; uniform vec3 uRipCol[4];`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        for (int i = 0; i < 4; i++) {
          float age = uTime - uRip[i].w;
          if (age > 0.0 && age < 3.0) {
            float dist = distance(vWPos, uRip[i].xyz);
            float front = age * 0.9;
            float ring = exp(-pow((dist - front) * 9.0, 2.0)) + exp(-dist * 14.0) * exp(-age * 2.5);
            totalEmissiveRadiance += uRipCol[i] * ring * (1.0 - age / 3.0) * 3.0;
          }
        }`);
  };
  material.customProgramCacheKey = () => 'ripples';
}

export function buildCatcher(opts = {}) {
  const rand = rng(opts.seed || 1913);
  const rippleUniforms = {
    uTime: { value: 0 },
    uRip: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 0, -99)) },
    uRipCol: { value: [0, 1, 2, 3].map(() => new THREE.Color(1, 1, 1)) },
  };

  // pivot swings like a pendulum from the tie point; body hangs below it
  const pivot = new THREE.Group();
  pivot.position.set(0, PIVOT_Y, 0);
  const body = new THREE.Group();
  body.position.set(0, -PIVOT_Y, 0);
  pivot.add(body);

  // ---- hoop --------------------------------------------------------------
  const leather = leatherWrap(150);
  const hoopMat = new THREE.MeshStandardMaterial({
    map: leather.map, bumpMap: leather.bump, bumpScale: 3.2, roughnessMap: leather.rough,
    roughness: 0.92, metalness: 0, color: 0xffffff,
  });
  const hoop = new THREE.Mesh(new THREE.TorusGeometry(HOOP_R, TUBE_R, 32, 600), hoopMat);
  hoop.name = 'hoop';
  body.add(hoop);

  // hanging loop and the cord it hangs from
  const sinewMat = new THREE.MeshStandardMaterial({ color: 0xd8c6a2, roughness: 0.85, metalness: 0 });
  addRipples(sinewMat, rippleUniforms);
  const cordMat = new THREE.MeshStandardMaterial({ color: 0x8a5a36, roughness: 0.9 });
  const loop = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.009, 10, 48), cordMat);
  loop.position.set(0, HOOP_R + TUBE_R + 0.07, 0);
  loop.scale.set(0.7, 1, 1);
  body.add(loop);
  const knotTop = new THREE.Mesh(new THREE.SphereGeometry(0.022, 14, 10), cordMat);
  knotTop.position.set(0, HOOP_R + TUBE_R * 0.6, 0);
  knotTop.scale.set(1.3, 0.8, 1);
  body.add(knotTop);
  const tie = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.18, 6), cordMat);
  tie.position.set(0, PIVOT_Y - 0.06 + 0.0, 0);
  body.add(tie);
  const hangCord = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 8, 5), cordMat);
  hangCord.position.set(0, 4, 0);
  pivot.add(hangCord);

  // ---- web ---------------------------------------------------------------
  // Round 0 is hitched on the hoop. Each later hitch is tied onto the middle of
  // a thread of the round before and pulls it inward, which bends that thread
  // into a V. That is how the diamond pattern forms.
  const N = 11;
  const rounds = [];
  const r0 = HOOP_R - TUBE_R * 0.55;
  const offset = Math.PI / 2; // first hitch at the top
  rounds.push(Array.from({ length: N }, (_, k) => {
    const a = offset + (k / N) * Math.PI * 2;
    return new THREE.Vector3(Math.cos(a) * r0, Math.sin(a) * r0, 0);
  }));
  const PULL = 0.9;
  while (true) {
    const prev = rounds[rounds.length - 1];
    const next = prev.map((p, k) => {
      const q = prev[(k + 1) % N];
      const m = new THREE.Vector3().addVectors(p, q).multiplyScalar(0.5 * PULL);
      const rr = Math.hypot(m.x, m.y);
      m.z = -0.012 * (1 - rr) + (rand() - 0.5) * 0.004; // the web sags a little
      return m;
    });
    rounds.push(next);
    if (Math.hypot(next[0].x, next[0].y) < 0.15) break;
  }
  const edges = [];
  for (let j = 0; j < rounds.length - 1; j++) {
    for (let k = 0; k < N; k++) {
      edges.push([rounds[j][k], rounds[j + 1][k]]);
      edges.push([rounds[j + 1][k], rounds[j][(k + 1) % N]]);
    }
  }
  const last = rounds[rounds.length - 1];
  for (let k = 0; k < N; k++) edges.push([last[k], last[(k + 1) % N]]);
  const web = new THREE.Mesh(threadGeometry(edges, THREAD_R, 6), sinewMat);
  web.name = 'web';
  body.add(web);

  // hitch knots
  const knots = [];
  for (let j = 0; j < rounds.length; j++) for (const p of rounds[j]) knots.push({ p, j });
  const knotMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), sinewMat, knots.length);
  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), s4 = new THREE.Vector3();
  knots.forEach((k, i) => {
    const s = k.j === 0 ? 0.0115 : 0.0068;
    s4.set(s, s, s * 0.8);
    m4.compose(k.p, q4.identity(), s4);
    knotMesh.setMatrixAt(i, m4);
  });
  body.add(knotMesh);

  // beads woven into the web
  const beadPalette = [0x2b9d96, 0xe8dcc0, 0x8f3324, 0x2a2a2e, 0x2b9d96, 0xc9a25a];
  const beadGeo = new THREE.SphereGeometry(1, 18, 14);
  const beadMats = beadPalette.map((c) => new THREE.MeshPhysicalMaterial({
    color: c, roughness: 0.28, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.25,
  }));
  const woven = [];
  for (let n = 0; n < 9; n++) {
    const j = 2 + Math.floor(rand() * (rounds.length - 4));
    const k = Math.floor(rand() * N);
    const a = rounds[j][k], b = rounds[j + 1][k];
    const p = new THREE.Vector3().lerpVectors(a, b, 0.5);
    const bead = new THREE.Mesh(beadGeo, beadMats[n % beadMats.length]);
    bead.position.copy(p);
    bead.scale.set(0.016, 0.016, 0.013);
    bead.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3().subVectors(b, a).normalize());
    body.add(bead);
    woven.push(bead);
  }
  // a turquoise bead tied in the centre hole
  const centreBead = new THREE.Mesh(beadGeo, beadMats[0]);
  centreBead.scale.set(0.03, 0.03, 0.026);
  centreBead.position.set(0, 0, -0.012);
  body.add(centreBead);
  for (let k = 0; k < 3; k++) {
    const e = last[k * 4 % N];
    edges.push([e, centreBead.position]);
  }
  const centreTies = new THREE.Mesh(threadGeometry(edges.slice(-3), THREAD_R * 0.9, 5), sinewMat);
  body.add(centreTies);

  // ---- slots where dreams can be caught ----------------------------------
  // hitches first (from the outside in, spiralling), then thread midpoints
  const slots = [];
  for (let j = 1; j < rounds.length; j++) for (let k = 0; k < N; k++) slots.push(rounds[j][k].clone());
  for (const [p, q] of edges) slots.push(new THREE.Vector3().lerpVectors(p, q, 0.5));
  for (const s of slots) s.z += 0.006;
  // order: a pleasing scatter rather than filling one round at a time
  const order = slots.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const slotList = order.map((i) => slots[i]);

  // ---- strands with beads and feathers -----------------------------------
  const strandMat = new THREE.MeshStandardMaterial({ color: 0xc9b48e, roughness: 0.9 });
  const strandDefs = [
    { ang: -90, len: 0.62, feather: 'hawk', fscale: 0.9, beads: [2, 3, 4], twist: 0 },
    { ang: -64, len: 0.48, feather: 'owl', fscale: 0.74, beads: [3, 4], twist: 0.4 },
    { ang: -116, len: 0.48, feather: 'owl', fscale: 0.74, beads: [3, 4], twist: -0.4 },
    { ang: -24, len: 0.34, feather: 'raven', fscale: 0.6, beads: [4], twist: 0.7 },
    { ang: -156, len: 0.34, feather: 'raven', fscale: 0.6, beads: [4], twist: -0.7 },
  ];
  const strands = strandDefs.map((def, si) => {
    const a = THREE.MathUtils.degToRad(def.ang);
    const anchor = new THREE.Vector3(Math.cos(a) * (HOOP_R + TUBE_R * 0.7), Math.sin(a) * (HOOP_R + TUBE_R * 0.7), 0);
    const count = 13;
    const seg = def.len / (count - 1);
    const nodes = [], prev = [];
    for (let i = 0; i < count; i++) {
      const p = new THREE.Vector3(anchor.x, anchor.y - seg * i, 0);
      nodes.push(p); prev.push(p.clone());
    }
    const rope = new Rope(count, 0.0045, strandMat);
    // beads threaded on it
    const beads = def.beads.map((ni, bi) => {
      const mat = beadMats[(si + bi * 2) % beadMats.length];
      const m = new THREE.Mesh(beadGeo, mat);
      m.scale.set(0.022, 0.019, 0.022);
      return { mesh: m, node: ni };
    });
    // feather
    const fw = 0.2 * def.fscale, fh = 0.5 * def.fscale;
    const fg = new THREE.PlaneGeometry(fw, fh, 8, 30);
    fg.translate(0, -fh / 2, 0);
    const pa = fg.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      const x = pa.getX(i), y = pa.getY(i);
      const s = -y / fh;
      pa.setZ(i, 0.07 * def.fscale * s * s - 0.35 * (x * x) / fw);
    }
    fg.computeVertexNormals();
    const ftex = featherTexture(def.feather, si + 1);
    const fmat = new THREE.MeshStandardMaterial({
      map: ftex, alphaTest: 0.2, transparent: true, side: THREE.DoubleSide, roughness: 0.82, metalness: 0,
    });
    const feather = new THREE.Group();
    const fmesh = new THREE.Mesh(fg, fmat);
    fmesh.position.y = 0.005;
    feather.add(fmesh);
    // red thread wrapped where the quill is tied
    const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.008, 0.05, 12), new THREE.MeshStandardMaterial({ color: 0x8e2b22, roughness: 0.75 }));
    wrap.position.y = -0.02;
    feather.add(wrap);
    return {
      anchor, nodes, prev, seg, rope, beads, feather,
      twist: def.twist, phase: rand() * 10, len: def.len,
    };
  });

  function addTo(scene) {
    scene.add(pivot);
    for (const s of strands) {
      scene.add(s.rope.mesh);
      scene.add(s.feather);
      for (const b of s.beads) scene.add(b.mesh);
    }
  }

  // ---- motion ------------------------------------------------------------
  const sway = { angX: 0, angZ: 0, velX: 0, velZ: 0, spin: 0, spinVel: 0 };
  const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), tmpD = new THREE.Vector3();
  const down = new THREE.Vector3(0, -1, 0);
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
  let acc = 0;

  function wind(t, out, k) {
    const gust = 0.6 + 0.4 * Math.sin(t * 0.21) * Math.sin(t * 0.13 + 1.7);
    out.set(
      (0.22 * Math.sin(t * 0.43) + 0.12 * Math.sin(t * 1.27 + k)) * gust,
      0.02 * Math.sin(t * 0.9 + k),
      (0.28 * Math.sin(t * 0.61 + 1.1) + 0.14 * Math.sin(t * 1.73 + k * 2)) * gust,
    );
    return out;
  }

  function step(dt, t, windScale) {
    // pendulum sway with a spring back to rest
    const kSpring = 2.2, damp = 0.9;
    const wX = 0.035 * Math.sin(t * 0.37) * windScale, wZ = 0.05 * Math.sin(t * 0.29 + 2) * windScale;
    sway.velX += (-kSpring * sway.angX + wX) * dt; sway.velX *= Math.pow(damp, dt * 6);
    sway.velZ += (-kSpring * sway.angZ + wZ) * dt; sway.velZ *= Math.pow(damp, dt * 6);
    sway.angX += sway.velX * dt; sway.angZ += sway.velZ * dt;
    sway.spinVel += (-0.6 * sway.spin + 0.05 * Math.sin(t * 0.17) * windScale) * dt;
    sway.spinVel *= Math.pow(0.92, dt * 6);
    sway.spin += sway.spinVel * dt;
    pivot.rotation.set(sway.angX, sway.spin, sway.angZ);
    pivot.updateMatrixWorld(true);

    // verlet strands in world space, fixed substeps
    acc += Math.min(dt, 0.05);
    const h = 1 / 120;
    while (acc >= h) {
      acc -= h;
      for (let si = 0; si < strands.length; si++) {
        const s = strands[si];
        tmpA.copy(s.anchor).applyMatrix4(body.matrixWorld);
        s.nodes[0].copy(tmpA); s.prev[0].copy(tmpA);
        for (let i = 1; i < s.nodes.length; i++) {
          const p = s.nodes[i], pr = s.prev[i];
          const vx = (p.x - pr.x) * 0.985, vy = (p.y - pr.y) * 0.985, vz = (p.z - pr.z) * 0.985;
          pr.copy(p);
          // the feather at the end catches far more wind than the thread
          const drag = i === s.nodes.length - 1 ? 3.2 : 0.35;
          wind(t + s.phase * 0.1, tmpD, si + i * 0.1).multiplyScalar(drag * windScale);
          p.x += vx + tmpD.x * h * h;
          p.y += vy + (-9.8 + tmpD.y) * h * h;
          p.z += vz + tmpD.z * h * h;
        }
        for (let it = 0; it < 6; it++) {
          for (let i = 1; i < s.nodes.length; i++) {
            const a = s.nodes[i - 1], b = s.nodes[i];
            tmpB.subVectors(b, a);
            const len = tmpB.length() || 1e-6;
            const diff = (len - s.seg) / len;
            if (i === 1) b.addScaledVector(tmpB, -diff);
            else { a.addScaledVector(tmpB, diff * 0.5); b.addScaledVector(tmpB, -diff * 0.5); }
          }
          s.nodes[0].copy(tmpA);
        }
      }
    }

    for (const s of strands) {
      s.rope.update(s.nodes);
      for (const b of s.beads) {
        const p = s.nodes[b.node], q = s.nodes[b.node + 1];
        b.mesh.position.copy(p).lerp(q, 0.5);
        tmpD.subVectors(q, p).normalize();
        b.mesh.quaternion.setFromUnitVectors(down, tmpD.negate()).premultiply(qa.identity());
      }
      const n = s.nodes.length;
      const end = s.nodes[n - 1];
      tmpD.subVectors(end, s.nodes[n - 3]).normalize();
      s.feather.position.copy(end);
      qa.setFromUnitVectors(down, tmpD);
      qb.setFromAxisAngle(down, s.twist + 0.5 * Math.sin(t * 0.9 + s.phase) + sway.spin);
      s.feather.quaternion.copy(qa).multiply(qb);
    }
  }

  // knock the catcher when a dream lands
  function nudge(strength = 1) {
    sway.velX += (Math.random() - 0.3) * 0.12 * strength;
    sway.velZ += (Math.random() - 0.5) * 0.08 * strength;
    sway.spinVel += (Math.random() - 0.5) * 0.08 * strength;
    for (const s of strands) {
      const end = s.nodes[s.nodes.length - 1];
      end.x += (Math.random() - 0.5) * 0.03 * strength;
      end.z += (Math.random() - 0.5) * 0.03 * strength;
    }
  }

  let ripIndex = 0;
  function ripple(localPos, color, time) {
    const world = localPos.clone().applyMatrix4(body.matrixWorld);
    const r = rippleUniforms.uRip.value[ripIndex];
    r.set(world.x, world.y, world.z, time);
    rippleUniforms.uRipCol.value[ripIndex].copy(color);
    ripIndex = (ripIndex + 1) % 4;
  }

  return {
    pivot, body, slots: slotList, addTo, step, nudge, ripple, rippleUniforms,
    pickables: [hoop, web],
    stats: { rounds: rounds.length, hitches: knots.length, threads: edges.length },
  };
}
