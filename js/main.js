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
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const store = createStore();
  const audio = createAudio();

  // ---------------------------------------------------------------- renderer
  const stage = $('stage');
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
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

  const sky = buildSky(scene, reduced);
  const catcher = buildCatcher();
  catcher.addTo(scene);

  // ------------------------------------------------------------ post effects
  const composer = new EffectComposer(renderer);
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
    hit.scale.setScalar(0.05);
    hit.userData.dreamId = dream.id;
    group.add(core, glow, hit);
    const bead = { dream, group, core, glow, hit, color, phase: Math.random() * 6.28, appear: 0, hover: 0, selected: 0, flying: null };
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
  function release(dream) {
    const b = makeBead(dream);
    b.appear = now;
    const start = new THREE.Vector3(0, -0.78, 0.5).unproject(camera);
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
        updateDreamLight();
        toast('Caught. Tap its glowing bead to read it again.');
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
    return hits.length ? beads.get(hits[0].object.userData.dreamId) : null;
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
    if (b) openCard(b.dream.id, false);
    else if (selected) closeCard();
  });

  // ------------------------------------------------------------ camera moves
  let camTween = null;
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
  controls.addEventListener('start', () => { camTween = null; });

  // ------------------------------------------------------------------- UI
  const fmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  function shorten(s, n) { return s.length > n ? s.slice(0, n - 1).trimEnd() + '\u2026' : s; }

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

  const text = $('dreamText');
  const chars = $('chars');
  function grow() {
    text.style.height = 'auto';
    text.style.height = Math.min(text.scrollHeight, 160) + 'px';
    const left = 400 - text.value.length;
    chars.textContent = left < 80 ? `${left} left` : '';
  }
  text.addEventListener('input', () => { grow(); $('formErr').textContent = ''; });
  text.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); $('composer').requestSubmit(); }
  });

  $('composer').addEventListener('submit', (e) => {
    e.preventDefault();
    const value = text.value.trim();
    if (value.length < 3) {
      $('formErr').textContent = 'Write a few words about your dream first.';
      text.focus();
      return;
    }
    const mood = (new FormData(e.target).get('mood')) || 'calm';
    const dream = store.add(value, mood);
    text.value = '';
    grow();
    release(dream);
    if (!store.state.persisted) toast('Caught, but this browser is not saving, so it will be gone after a reload.');
    renderList();
  });

  function updateCount() {
    $('count').textContent = String(store.visible().length);
  }

  // dream card
  function openCard(id, focus) {
    const b = beads.get(id);
    if (!b) return;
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
    card.hidden = false;
    card.dataset.id = id;
    if (focus) focusBead(b);
    $('cardClose').focus({ preventScroll: true });
  }
  function closeCard() {
    if (selected) selected.selected = 0;
    selected = null;
    $('card').hidden = true;
  }
  $('cardClose').addEventListener('click', closeCard);
  $('letGo').addEventListener('click', () => { $('confirm').hidden = false; $('keepIt').focus(); });
  $('keepIt').addEventListener('click', () => { $('confirm').hidden = true; $('letGo').focus(); });
  $('confirmLetGo').addEventListener('click', () => {
    const id = $('card').dataset.id;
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
  $('aboutBtn').addEventListener('click', () => { about.hidden = false; $('aboutClose').focus(); });
  $('aboutClose').addEventListener('click', () => { about.hidden = true; $('aboutBtn').focus(); });

  // view
  $('homeBtn').addEventListener('click', () => flyCamera(HOME.pos, HOME.target));

  // sound
  const soundBtn = $('soundBtn');
  function setSoundUI(on) { soundBtn.setAttribute('aria-pressed', String(on)); soundBtn.textContent = on ? 'Sound on' : 'Sound off'; }
  setSoundUI(false);
  soundBtn.addEventListener('click', async () => {
    const want = !audio.on;
    const ok = await audio.toggle(want);
    if (!ok && want) { toast('This browser would not play sound.'); return; }
    setSoundUI(audio.on);
    store.setSound(audio.on);
  });

  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!about.hidden) { about.hidden = true; $('aboutBtn').focus(); }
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
    const pr = renderer.getPixelRatio();
    sky.setPixelScale(pr * h / 900);
    trailMat.uniforms.uScale.value = pr * h / 900 * 2.6;
  }
  window.addEventListener('resize', resize);
  resize();

  // ------------------------------------------------------------------- loop
  syncBeads(true);
  renderList();
  const introStart = { p: camera.position.clone() };
  let frames = 0;
  function frame() {
    const dt = Math.min(clock.getDelta(), 0.1);
    now += dt;
    frames++;
    if (!reduced && now < 4.2 && !camTween && frames > 1 && introStart) {
      const k = Math.min(1, now / 4.2), e = 1 - (1 - k) ** 3;
      if (!introStart.cancelled) camera.position.lerpVectors(introStart.p, HOME.pos, e);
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
      const big = 1 + b.hover * 0.35 + b.selected * 0.6;
      b.core.scale.setScalar(0.018 * ease * big);
      b.glow.scale.setScalar(0.19 * ease * pulse * big * (b.flying ? 0.9 : 1));
      b.glow.material.opacity = 1.0 * ease;
    }
    dreamLight.intensity += ((dreamLight.userData.target || 0) - dreamLight.intensity) * Math.min(1, dt * 1.5);
    composer.render(dt);
    requestAnimationFrame(frame);
  }
  controls.addEventListener('start', () => { introStart.cancelled = true; });
  requestAnimationFrame(frame);
  stage.querySelector('.loading')?.remove();

  // handy for tests
  window.__dream = { store, beads, catcher, camera, controls, renderer, stats: () => ({ beads: beads.size, flights: flights.length, frames, ...catcher.stats }) };
}
