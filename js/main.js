import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildCatcher } from './catcher.js';
import { buildSky, MOON_DIR } from './sky.js';
import { glowTexture } from './textures.js';
import { MOODS, moodById, createStore } from './dreams.js';
import { createAudio } from './audio.js';

{
  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = motionQuery.matches;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  // Phones and small or low-core devices take a lighter path: lower pixel ratio,
  // no multisampling, fewer motes, one mist band. Desktops get MSAA on the thin threads.
  const lite = coarse || Math.min(screen.width, screen.height) < 600 || (navigator.hardwareConcurrency || 8) <= 4;
  const store = createStore();

  let renderer = null;
  try {
    const probe = document.createElement('canvas');
    const gl = window.WebGL2RenderingContext && probe.getContext('webgl2');
    if (gl) {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    }
  } catch { renderer = null; }
  if (renderer) start(renderer); else noWebGL();

  // Without WebGL there is no night to draw: say so plainly and show the dreams that are kept.
  function noWebGL() {
    window.__dreamReady = true;
    root.classList.remove('booting'); root.classList.add('settled');
    document.body.classList.add('failed');
    $('stage').querySelector('.loading')?.remove();
    const el = $('err');
    el.classList.add('nogl');
    el.querySelector('h2').textContent = 'The night sky could not be drawn here';
    el.querySelector('.why').textContent = 'This browser has 3D graphics (WebGL) turned off or unavailable, so the dream catcher cannot appear.';
    el.querySelector('.detail').textContent = 'Try a recent Chrome, Edge, Safari or Firefox, or turn on hardware acceleration in the browser settings.';
    $('reloadBtn').hidden = true;
    const mine = store.mine();
    if (mine.length) {
      const fmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
      const ul = el.querySelector('.saved ul');
      for (const d of mine.slice().reverse()) {
        const li = document.createElement('li');
        li.style.setProperty('--c', moodById[d.mood].color);
        const q = document.createElement('span'); q.className = 'txt'; q.textContent = d.text;
        const m = document.createElement('span'); m.className = 'meta'; m.textContent = moodById[d.mood].name + ', ' + fmt.format(new Date(d.ts));
        li.append(q, m); ul.append(li);
      }
      el.querySelector('.saved').hidden = false;
    }
    el.hidden = false;
  }

  function start(renderer) {
  const audio = createAudio();

  // ---------------------------------------------------------------- renderer
  const stage = $('stage');
  let pr = Math.min(window.devicePixelRatio || 1, lite ? 1.5 : 2);
  renderer.setPixelRatio(pr);
  renderer.setSize(stage.clientWidth, stage.clientHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  stage.appendChild(renderer.domElement);
  renderer.domElement.setAttribute('aria-hidden', 'true');

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x0e1b1f, 0.018);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.16;

  const camera = new THREE.PerspectiveCamera(34, stage.clientWidth / stage.clientHeight, 0.05, 140);
  const HOME = { pos: new THREE.Vector3(0.5, -0.7, 7.2), target: new THREE.Vector3(0, -1.18, 0) };
  camera.position.copy(HOME.pos);
  if (!reduced) camera.position.multiplyScalar(1.28);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(HOME.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.minDistance = 1.3;
  controls.maxDistance = 9;
  controls.minPolarAngle = 0.35;
  controls.maxPolarAngle = 2.15;
  controls.zoomToCursor = true;
  controls.update();

  // ------------------------------------------------------------------ lights
  scene.add(new THREE.HemisphereLight(0x9fc3c6, 0x081012, 0.7));
  const moonLight = new THREE.DirectionalLight(0xd3e3e6, 1.9);
  moonLight.position.copy(MOON_DIR).multiplyScalar(10);
  scene.add(moonLight);
  const candle = new THREE.DirectionalLight(0xffd6a0, 0.55);
  candle.position.set(2.5, -1.2, 3.5);
  scene.add(candle);
  const dreamLight = new THREE.PointLight(0xffffff, 0, 3.2, 1.6);
  dreamLight.position.set(0, 0, 0.35);
  scene.add(dreamLight);

  const sky = buildSky(scene, reduced, { lite });
  const catcher = buildCatcher();
  catcher.addTo(scene);

  // a soft moonlit halo behind the web: the threads read against it, and it warms
  // toward the colours of the dreams caught so far. One additive sprite, no extra pass.
  const haloTex = glowTexture(128);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, color: 0x8fb8bb, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.1 }));
  halo.position.set(0, -0.02, -0.4);
  halo.scale.setScalar(4.4);
  halo.userData = { boost: 0, color: new THREE.Color(0x8fb8bb) };
  scene.add(halo);

  // ------------------------------------------------------------ post effects
  const canMSAA = !lite && renderer.extensions.has('EXT_color_buffer_float');
  const rtSize = renderer.getSize(new THREE.Vector2()).multiplyScalar(pr);
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(rtSize.x, rtSize.y, {
    type: THREE.HalfFloatType, samples: canMSAA ? (pr > 1.5 ? 2 : 4) : 0,
  }));
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(stage.clientWidth, stage.clientHeight), 0.9, 0.6, 0.78);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  // ----------------------------------------------------------- dream beads
  const glowTex = glowTexture(128);
  const coreGeo = new THREE.SphereGeometry(1, 20, 14);
  const hitGeo = new THREE.SphereGeometry(1, 8, 6);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const beads = new Map(); // id -> bead
  const clock = new THREE.Clock();
  let now = 0;

  function slotPosition(slot) {
    const list = catcher.slots;
    const p = list[slot % list.length].clone();
    const lap = Math.floor(slot / list.length);
    if (lap) { p.z += 0.012 * lap; p.x += Math.sin(slot * 7.1) * 0.012; p.y += Math.cos(slot * 3.7) * 0.012; }
    return p;
  }

  function makeBead(dream) {
    const mood = moodById[dream.mood];
    const color = new THREE.Color(mood.color);
    const group = new THREE.Group();
    const core = new THREE.Mesh(coreGeo, new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(2.4), transparent: true }));
    core.scale.setScalar(0.018);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.9 }));
    glow.scale.setScalar(0.15);
    const hit = new THREE.Mesh(hitGeo, hitMat);
    hit.scale.setScalar(coarse ? 0.085 : 0.055);
    hit.userData.dreamId = dream.id;
    group.add(core, glow, hit);
    const bead = { dream, group, core, glow, hit, color, phase: Math.random() * 6.28, appear: 0, hover: 0, selected: 0, flying: null, landed: -9 };
    beads.set(dream.id, bead);
    return bead;
  }

  function placeBead(bead) {
    bead.group.position.copy(slotPosition(bead.dream.slot));
    catcher.body.add(bead.group);
  }

  function removeBead(id) {
    const b = beads.get(id);
    if (!b) return;
    b.group.removeFromParent();
    b.core.material.dispose(); b.glow.material.dispose();
    beads.delete(id);
  }

  function syncBeads(intro) {
    const vis = new Set(store.visible().map((d) => d.id));
    for (const id of [...beads.keys()]) if (!vis.has(id)) removeBead(id);
    let i = 0;
    for (const d of store.visible()) {
      if (beads.has(d.id)) continue;
      const b = makeBead(d);
      placeBead(b);
      b.appear = intro && !reduced ? now + 1.2 + i * 0.16 : now;
      i++;
    }
    updateDreamLight();
    updateCount();
  }

  function updateDreamLight() {
    const c = new THREE.Color(0, 0, 0);
    let n = 0;
    for (const b of beads.values()) if (!b.flying) { c.add(b.color); n++; }
    if (n) c.multiplyScalar(1 / n);
    dreamLight.color.copy(n ? c : new THREE.Color(1, 1, 1));
    dreamLight.userData.target = Math.min(1.6, 0.25 + n * 0.06);
    halo.userData.color.set(0x8fb8bb).lerp(n ? c : halo.userData.color, Math.min(0.45, n * 0.03));
  }

  // ---------------------------------------------------------- release flight
  const trailGeo = new THREE.BufferGeometry();
  const TRAIL = 46;
  const trailPos = new Float32Array(TRAIL * 3);
  const trailA = new Float32Array(TRAIL);
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
  trailGeo.setAttribute('alpha', new THREE.BufferAttribute(trailA, 1));
  const trailMat = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: glowTex }, uColor: { value: new THREE.Color() }, uScale: { value: 1 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute float alpha; varying float vA; uniform float uScale;
      void main() { vA = alpha; vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = uScale * (6.0 + 26.0 * alpha) / max(-mv.z, 0.2); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform sampler2D uMap; uniform vec3 uColor; varying float vA;
      void main() { float a = texture2D(uMap, gl_PointCoord).r; gl_FragColor = vec4(uColor * a * vA * 0.9, 1.0); }`,
  });
  const trail = new THREE.Points(trailGeo, trailMat);
  trail.frustumCulled = false;
  trail.visible = false;
  scene.add(trail);
  const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }));
  flash.visible = false;
  scene.add(flash);
  let flashT = -1;

  const flights = [];
  function release(dream, origin = { x: 0, y: -0.78 }) {
    const b = makeBead(dream);
    b.appear = now;
    const start = new THREE.Vector3(origin.x, origin.y, 0.5).unproject(camera);
    const dir = start.clone().sub(camera.position).normalize();
    start.copy(camera.position).addScaledVector(dir, 3.2);
    scene.add(b.group);
    b.group.position.copy(start);
    const side = (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.5);
    b.flying = { start, t0: now, dur: reduced ? 1.1 : 3.6, side, local: slotPosition(dream.slot) };
    flights.push(b);
    trailMat.uniforms.uColor.value.copy(b.color);
    trailPos.fill(0); trailA.fill(0);
    for (let i = 0; i < TRAIL; i++) trailPos.set([start.x, start.y, start.z], i * 3);
    trail.visible = true;
    updateCount();
  }

  const tA = new THREE.Vector3(), tB = new THREE.Vector3(), tC = new THREE.Vector3(), tP = new THREE.Vector3();
  function stepFlights() {
    for (let i = flights.length - 1; i >= 0; i--) {
      const b = flights[i], f = b.flying;
      const target = tA.copy(f.local).applyMatrix4(catcher.body.matrixWorld);
      const raw = Math.min(1, (now - f.t0) / f.dur);
      const t = raw < 0.5 ? 4 * raw ** 3 : 1 - (-2 * raw + 2) ** 3 / 2;
      // a curved path that drifts up and to one side, with a little flutter
      tC.addVectors(f.start, target).multiplyScalar(0.5);
      tC.x += f.side; tC.y += 0.55; tC.z += 0.4;
      tP.copy(f.start).multiplyScalar((1 - t) ** 2).addScaledVector(tC, 2 * (1 - t) * t).addScaledVector(target, t * t);
      const wob = Math.sin(raw * Math.PI) * 0.06;
      tP.x += Math.sin(now * 5.3) * wob; tP.y += Math.cos(now * 4.1) * wob;
      b.group.position.copy(tP);
      // trail
      trailPos.copyWithin(3, 0, (TRAIL - 1) * 3);
      trailPos[0] = tP.x; trailPos[1] = tP.y; trailPos[2] = tP.z;
      for (let k = 0; k < TRAIL; k++) trailA[k] = (1 - k / TRAIL) ** 1.6 * (raw < 1 ? 1 : 0);
      trailGeo.attributes.position.needsUpdate = true;
      trailGeo.attributes.alpha.needsUpdate = true;
      if (raw >= 1) {
        b.flying = null;
        flights.splice(i, 1);
        b.group.removeFromParent();
        b.group.position.copy(f.local);
        catcher.body.add(b.group);
        catcher.ripple(f.local, b.color, now);
        catcher.nudge(reduced ? 0.3 : 1);
        audio.chime(0.9 + Math.random() * 0.25);
        flash.visible = true; flash.material.color.copy(b.color); flash.position.copy(target); flashT = now;
        trail.visible = flights.length > 0;
        b.landed = now;
        halo.userData.boost = 1;
        dreamLight.intensity += reduced ? 0.4 : 1.2;
        updateDreamLight();
        bumpCount();
        toast('Caught in the web. Tap its bead, or open Dreams, to read it again.');
      }
    }
    if (flashT >= 0) {
      const k = (now - flashT) / 0.9;
      if (k >= 1) { flash.visible = false; flashT = -1; }
      else { flash.scale.setScalar(0.1 + k * 0.7); flash.material.opacity = (1 - k) ** 2; }
    }
  }

  // ------------------------------------------------------------ picking
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let hovered = null, selected = null;
  function pick(clientX, clientY) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObjects([...beads.values()].filter((b) => !b.flying).map((b) => b.hit), false);
    if (hits.length) return beads.get(hits[0].object.userData.dreamId);
    const reach = coarse ? 30 : 14;
    let best = null, bestD = reach * reach;
    for (const b of beads.values()) {
      if (b.flying) continue;
      b.group.getWorldPosition(tP).project(camera);
      if (tP.z > 1) continue;
      const dx = (tP.x + 1) / 2 * r.width + r.left - clientX, dy = (1 - tP.y) / 2 * r.height + r.top - clientY;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = b; }
    }
    return best;
  }
  let downAt = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { downAt = { x: e.clientX, y: e.clientY }; });
  renderer.domElement.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const b = pick(e.clientX, e.clientY);
    if (b !== hovered) {
      hovered = b;
      renderer.domElement.style.cursor = b ? 'pointer' : '';
      const tip = $('tip');
      if (b) { tip.textContent = shorten(b.dream.text, 70); tip.hidden = false; }
      else tip.hidden = true;
    }
    if (hovered) { const tip = $('tip'); tip.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 12}px)`; }
  });
  renderer.domElement.addEventListener('pointerleave', () => { hovered = null; $('tip').hidden = true; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!downAt || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 6) return;
    const b = pick(e.clientX, e.clientY);
    if (b) { explored(); openCard(b.dream.id, false); }
    else if (selected) closeCard();
  });

  // ------------------------------------------------------------ camera moves
  let camTween = null;
  let introCancelled = false;
  function flyCamera(pos, target, dur = 1.4) {
    if (reduced) dur = 0.01;
    camTween = { p0: camera.position.clone(), t0: controls.target.clone(), p1: pos.clone(), t1: target.clone(), s: now, dur };
  }
  function focusBead(b) {
    const world = b.group.getWorldPosition(new THREE.Vector3());
    const target = world.clone().lerp(HOME.target, 0.35);
    const dir = camera.position.clone().sub(controls.target).normalize();
    flyCamera(target.clone().addScaledVector(dir, 2.0), target);
  }
  controls.addEventListener('start', () => { camTween = null; explored(); });

  // keyboard: arrow keys turn the view, + and - zoom, when no control has focus
  const sph = new THREE.Spherical(), off = new THREE.Vector3();
  function orbit(dTheta, dPhi, zoom) {
    camTween = null; introCancelled = true; explored();
    off.copy(camera.position).sub(controls.target);
    sph.setFromVector3(off);
    sph.theta += dTheta;
    sph.phi = THREE.MathUtils.clamp(sph.phi + dPhi, controls.minPolarAngle, controls.maxPolarAngle);
    sph.radius = THREE.MathUtils.clamp(sph.radius * zoom, controls.minDistance, controls.maxDistance);
    off.setFromSpherical(sph);
    camera.position.copy(controls.target).add(off);
  }
  window.addEventListener('keydown', (e) => {
    const a = document.activeElement;
    if (a && a !== document.body && a !== document.documentElement) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const step = e.shiftKey ? 0.3 : 0.12;
    const map = { ArrowLeft: [-step, 0, 1], ArrowRight: [step, 0, 1], ArrowUp: [0, -step * 0.6, 1], ArrowDown: [0, step * 0.6, 1], '+': [0, 0, 0.88], '=': [0, 0, 0.88], '-': [0, 0, 1.12] };
    const m = map[e.key];
    if (!m) return;
    e.preventDefault();
    orbit(m[0], m[1], m[2]);
  });

  // ------------------------------------------------------------------- UI
  const fmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  function shorten(s, n) { return s.length > n ? s.slice(0, n - 1).trimEnd() + '\u2026' : s; }

  const live = $('live');
  function say(msg) { live.textContent = ''; setTimeout(() => { live.textContent = msg; }, 30); }

  let wasExplored = false;
  function explored() {
    if (wasExplored) return;
    wasExplored = true;
    root.classList.add('explored');
  }

  function bumpCount() {
    const c = $('count');
    c.classList.remove('bump');
    void c.offsetWidth;
    if (!reduced) c.classList.add('bump');
  }

  let toastTimer = 0;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 3800);
  }

  // mood chips
  const moodWrap = $('moods');
  moodWrap.insertAdjacentHTML('beforeend', MOODS.map((m, i) => `
    <label class="mood" style="--c:${m.color}">
      <input type="radio" name="mood" value="${m.id}" ${i === 1 ? 'checked' : ''}>
      <span>${m.name}</span>
    </label>`).join(''));

  const form = $('composer');
  function setMoodColour() {
    const id = (form.querySelector('input[name="mood"]:checked') || {}).value || 'calm';
    form.style.setProperty('--c', moodById[id].color);
  }
  moodWrap.addEventListener('change', setMoodColour);
  setMoodColour();
  if (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)) $('keys').textContent = 'Cmd + Enter releases it.';

  // keep the composer's height in a CSS variable, so the toast can sit just above it on phones
  if ('ResizeObserver' in window) {
    new ResizeObserver(() => root.style.setProperty('--composer-h', form.offsetHeight + 'px')).observe(form);
  }

  const text = $('dreamText');
  const chars = $('chars');
  function grow() {
    text.style.height = 'auto';
    text.style.height = Math.min(text.scrollHeight, 160) + 'px';
    const left = 400 - text.value.length;
    chars.textContent = left < 80 ? `${left} left` : '';
  }
  text.addEventListener('input', () => { grow(); $('formErr').textContent = ''; text.removeAttribute('aria-invalid'); });
  text.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); $('composer').requestSubmit(); }
  });

  $('composer').addEventListener('submit', (e) => {
    e.preventDefault();
    const value = text.value.trim();
    if (value.length < 3) {
      $('formErr').textContent = 'Write a few words about your dream first.';
      text.setAttribute('aria-invalid', 'true');
      text.focus();
      return;
    }
    const mood = (new FormData(e.target).get('mood')) || 'calm';
    const dream = store.add(value, mood);
    const origin = releaseOrigin();
    ghost(value);
    text.value = '';
    grow();
    release(dream, origin);
    say('Released. Your ' + moodById[mood].name.toLowerCase() + ' dream is drifting into the web.');
    if (!store.state.persisted) toast('Caught, but this browser is not saving, so it will be gone after a reload.');
    renderList();
  });

  // where on screen the words were, so the bead of light leaves from there
  function releaseOrigin() {
    const r = text.getBoundingClientRect(), c = renderer.domElement.getBoundingClientRect();
    const x = ((r.left + r.width / 2 - c.left) / c.width) * 2 - 1;
    const y = -((r.top + r.height / 2 - c.top) / c.height) * 2 + 1;
    return { x: THREE.MathUtils.clamp(x, -0.9, 0.9), y: THREE.MathUtils.clamp(y, -0.95, 0.3) };
  }

  // the written words lift off the page and fade as the bead sets out
  function ghost(value) {
    if (reduced) return;
    const r = text.getBoundingClientRect();
    const g = document.createElement('p');
    g.className = 'ghost';
    g.setAttribute('aria-hidden', 'true');
    g.textContent = shorten(value, 160);
    g.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;max-height:${Math.max(r.height, 46)}px;font-size:${getComputedStyle(text).fontSize};--c:${getComputedStyle(form).getPropertyValue('--c')}`;
    document.body.append(g);
    const done = () => g.remove();
    g.addEventListener('animationend', done);
    setTimeout(done, 1600);
  }

  function updateCount() {
    $('count').textContent = String(store.visible().length);
  }

  // dream card
  let cardOpener = null;
  function openCard(id, focus, keepFocus) {
    const b = beads.get(id);
    if (!b) return;
    const card0 = $('card');
    if (card0.hidden) {
      const a = document.activeElement;
      cardOpener = a && a !== document.body && !card0.contains(a) ? a : null;
    }
    if (selected) selected.selected = 0;
    selected = b;
    b.selected = 1;
    const d = b.dream, mood = moodById[d.mood];
    const card = $('card');
    card.style.setProperty('--c', mood.color);
    $('cardMood').textContent = mood.name;
    $('cardWhen').textContent = d.sample ? 'Sample dream' : 'Dreamed on ' + fmt.format(new Date(d.ts));
    $('cardText').textContent = d.text;
    $('letGo').hidden = d.sample;
    $('confirm').hidden = true;
    const many = store.visible().length > 1;
    $('prevDream').hidden = !many; $('nextDream').hidden = !many;
    card.hidden = false;
    card.dataset.id = id;
    if (focus) focusBead(b);
    if (keepFocus) say(mood.name + ' dream. ' + d.text);
    else card.focus({ preventScroll: true });
  }
  function closeCard() {
    const card = $('card');
    const hadFocus = card.contains(document.activeElement);
    if (selected) selected.selected = 0;
    selected = null;
    card.hidden = true;
    if (hadFocus) {
      if (cardOpener && document.contains(cardOpener) && !cardOpener.closest('[hidden]')) cardOpener.focus({ preventScroll: true });
      else $('listBtn').focus({ preventScroll: true });
    }
    cardOpener = null;
  }
  function stepCard(dir) {
    const list = store.visible();
    if (!list.length) return;
    const i = list.findIndex((d) => d.id === $('card').dataset.id);
    const next = list[(i + dir + list.length) % list.length];
    openCard(next.id, true, true);
  }
  $('prevDream').addEventListener('click', () => stepCard(-1));
  $('nextDream').addEventListener('click', () => stepCard(1));
  $('cardClose').addEventListener('click', closeCard);
  $('letGo').addEventListener('click', () => { $('confirm').hidden = false; $('keepIt').focus(); });
  $('keepIt').addEventListener('click', () => { $('confirm').hidden = true; $('letGo').focus(); });
  $('confirmLetGo').addEventListener('click', () => {
    const id = $('card').dataset.id;
    $('listBtn').focus({ preventScroll: true });
    closeCard();
    store.remove(id);
    removeBead(id);
    updateDreamLight(); updateCount(); renderList();
    toast('Let go. It is no longer in this browser.');
  });

  // drawer of all dreams
  let filter = 'all';
  const drawer = $('drawer');
  function renderList() {
    const list = store.visible().filter((d) => filter === 'all' || d.mood === filter).slice().reverse();
    const ul = $('list');
    ul.replaceChildren();
    for (const d of list) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'row';
      btn.style.setProperty('--c', moodById[d.mood].color);
      const p = document.createElement('span'); p.className = 'txt'; p.textContent = d.text;
      const meta = document.createElement('span'); meta.className = 'meta';
      meta.textContent = moodById[d.mood].name + (d.sample ? ', sample' : ', ' + fmt.format(new Date(d.ts)));
      btn.append(p, meta);
      btn.addEventListener('click', () => { openCard(d.id, true); if (window.innerWidth < 760) toggleDrawer(false); });
      li.append(btn);
      ul.append(li);
    }
    const mine = store.mine().length;
    $('empty').hidden = list.length > 0;
    $('empty').textContent = filter === 'all'
      ? 'No dreams here yet. Write one below and release it into the web.'
      : `No ${moodById[filter].name.toLowerCase()} dreams yet.`;
    $('mineCount').textContent = mine === 0 ? 'You have not added a dream yet.' : mine === 1 ? 'You have added 1 dream.' : `You have added ${mine} dreams.`;
  }
  $('filters').insertAdjacentHTML('beforeend', [{ id: 'all', name: 'All', color: '#eef2ea' }, ...MOODS].map((m) => `
    <button type="button" class="chip" data-f="${m.id}" aria-pressed="${m.id === 'all'}" style="--c:${m.color}">${m.name}</button>`).join(''));
  $('filters').addEventListener('click', (e) => {
    const b = e.target.closest('[data-f]');
    if (!b) return;
    filter = b.dataset.f;
    for (const c of $('filters').querySelectorAll('[data-f]')) c.setAttribute('aria-pressed', String(c === b));
    renderList();
  });
  const samplesBox = $('samples');
  samplesBox.checked = store.state.showSamples;
  samplesBox.addEventListener('change', () => {
    store.setShowSamples(samplesBox.checked);
    if (selected && !store.visible().includes(selected.dream)) closeCard();
    syncBeads(false); renderList();
  });
  function toggleDrawer(open) {
    drawer.hidden = !open;
    $('listBtn').setAttribute('aria-expanded', String(open));
    if (open) { renderList(); $('drawerClose').focus(); }
  }
  $('listBtn').addEventListener('click', () => toggleDrawer(drawer.hidden));
  $('drawerClose').addEventListener('click', () => { toggleDrawer(false); $('listBtn').focus(); });

  // about
  const about = $('about');
  function setAbout(open) {
    about.hidden = !open;
    $('aboutBtn').setAttribute('aria-expanded', String(open));
    (open ? $('aboutClose') : $('aboutBtn')).focus();
  }
  $('aboutBtn').addEventListener('click', () => setAbout(about.hidden));
  $('aboutClose').addEventListener('click', () => setAbout(false));

  // view
  $('homeBtn').addEventListener('click', () => flyCamera(HOME.pos, HOME.target));

  // sound
  const soundBtn = $('soundBtn');
  function setSoundUI(on) { soundBtn.setAttribute('aria-pressed', String(on)); soundBtn.title = on ? 'Sound is on' : 'Sound is off'; }
  setSoundUI(false);
  soundBtn.addEventListener('click', async () => {
    const want = !audio.on;
    const ok = await audio.toggle(want);
    if (!ok && want) { toast('This browser would not play sound.'); return; }
    setSoundUI(audio.on);
    store.setSound(audio.on);
    toast(audio.on ? 'Sound on: a quiet night chord, wind, and a chime when a dream is caught.' : 'Sound off.');
  });

  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!about.hidden) setAbout(false);
    else if (!$('card').hidden) closeCard();
    else if (!drawer.hidden) { toggleDrawer(false); $('listBtn').focus(); }
  });

  // ----------------------------------------------------------------- resize
  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    renderer.setSize(w, h);
    composer.setSize(w, h);
    camera.aspect = w / h;
    // keep the whole hoop in view on tall phone screens
    camera.fov = w / h < 0.8 ? 50 : 34;
    camera.updateProjectionMatrix();
    sky.setPixelScale(pr * h / 900);
    trailMat.uniforms.uScale.value = pr * h / 900 * 2.6;
  }
  window.addEventListener('resize', resize);
  resize();

  motionQuery.addEventListener?.('change', (e) => { reduced = e.matches; sky.setMotion(reduced); if (reduced) introCancelled = true; });

  // ------------------------------------------------------------- first reveal
  // The night fades up, the camera settles in, the beads light one by one,
  // then the title and the writing box arrive (timings live in style.css).
  function reveal() {
    window.__dreamReady = true;
    root.classList.remove('booting');
    const err = $('err');
    if (err.dataset.kind === 'slow') err.hidden = true;
    setTimeout(() => root.classList.add('settled'), reduced ? 0 : 2600);
    setTimeout(() => stage.querySelector('.loading')?.remove(), 1200);
    if (window.matchMedia('(max-width: 760px)').matches) {
      setTimeout(() => { if (!wasExplored) toast('Drag to look around. Tap a glowing bead to read its dream.'); }, reduced ? 800 : 3600);
    }
  }

  // If frames keep running slow, lower the pixel ratio a step (at most twice).
  const quality = { sampled: 0, slow: 0, drops: 0 };
  function watchQuality(dt) {
    if (now < 5 || quality.drops >= 2 || pr <= 1) return;
    quality.sampled++;
    if (dt > 1 / 40) quality.slow++;
    if (quality.sampled < 120) return;
    if (quality.slow > 70) {
      pr = Math.max(1, pr - 0.5);
      renderer.setPixelRatio(pr);
      composer.setPixelRatio(pr);
      resize();
      quality.drops++;
    }
    quality.sampled = quality.slow = 0;
  }

  // ------------------------------------------------------------------- loop
  syncBeads(true);
  renderList();
  const introStart = { p: camera.position.clone() };
  let frames = 0;
  function frame() {
    const dt = Math.min(clock.getDelta(), 0.1);
    now += dt;
    frames++;
    if (frames === 2) reveal();
    watchQuality(dt);
    if (!reduced && now < 4.2 && !camTween && frames > 1 && introStart) {
      const k = Math.min(1, now / 4.2), e = 1 - (1 - k) ** 3;
      if (!introCancelled) camera.position.lerpVectors(introStart.p, HOME.pos, e);
    }
    if (camTween) {
      const k = Math.min(1, (now - camTween.s) / camTween.dur), e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      camera.position.lerpVectors(camTween.p0, camTween.p1, e);
      controls.target.lerpVectors(camTween.t0, camTween.t1, e);
      if (k >= 1) camTween = null;
    }
    controls.update();

    catcher.rippleUniforms.uTime.value = now;
    catcher.step(dt, now, reduced ? 0.3 : 1);
    sky.update(now);
    stepFlights();

    for (const b of beads.values()) {
      const a = Math.min(1, Math.max(0, (now - b.appear) / 0.9));
      const ease = a * a * (3 - 2 * a);
      b.hover += ((hovered === b ? 1 : 0) - b.hover) * Math.min(1, dt * 10);
      const pulse = reduced ? 1 : 1 + 0.12 * Math.sin(now * 1.4 + b.phase);
      const sinceLand = now - b.landed;
      const pop = sinceLand < 1.2 ? Math.sin(Math.min(1, sinceLand / 1.2) * Math.PI) * (reduced ? 0.2 : 0.7) : 0;
      const big = 1 + b.hover * 0.35 + b.selected * 0.6 + pop;
      b.core.scale.setScalar(0.018 * ease * big);
      b.glow.scale.setScalar(0.19 * ease * pulse * big * (b.flying ? 0.9 : 1));
      b.glow.material.opacity = 1.0 * ease;
    }
    dreamLight.intensity += ((dreamLight.userData.target || 0) - dreamLight.intensity) * Math.min(1, dt * 1.5);
    halo.userData.boost *= Math.exp(-dt * 1.6);
    halo.material.color.lerp(halo.userData.color, Math.min(1, dt * 0.8));
    halo.material.opacity = 0.1 + 0.14 * halo.userData.boost;
    composer.render(dt);
    requestAnimationFrame(frame);
  }
  controls.addEventListener('start', () => { introCancelled = true; });
  requestAnimationFrame(frame);

  // handy for tests
  window.__dream = { store, beads, catcher, camera, controls, renderer, stats: () => ({ beads: beads.size, flights: flights.length, frames, pixelRatio: pr, lite, ...catcher.stats }) };
  }
}
