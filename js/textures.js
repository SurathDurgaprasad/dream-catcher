// Procedural canvas textures: leather wrap, feathers, glow, moon, treeline.
// Everything is drawn in code, so the site ships no image files.
import * as THREE from 'three';

export function rng(seed) {
  // mulberry32: small, fast, repeatable
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// Tileable value noise on a small grid, sampled bilinearly.
function noiseField(gw, gh, rand) {
  const g = new Float32Array(gw * gh);
  for (let i = 0; i < g.length; i++) g[i] = rand();
  return function (x, y) { // x, y in grid units, wraps
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const xi = ((x0 % gw) + gw) % gw, yi = ((y0 % gh) + gh) % gh;
    const x1 = (xi + 1) % gw, y1 = (yi + 1) % gh;
    const a = g[yi * gw + xi], b = g[yi * gw + x1], c = g[y1 * gw + xi], d = g[y1 * gw + x1];
    return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy;
  };
}

// Leather strip wound in a spiral around the hoop.
// u runs around the ring, v around the tube. A strap edge is where
// frac(u * wraps + v) = 0, so the stripes tile in both directions.
export function leatherWrap(wraps = 150) {
  const W = 4096, H = 96;
  const rand = rng(7);
  const n1 = noiseField(256, 6, rand);
  const n2 = noiseField(1024, 24, rand);
  const col = canvas(W, H), bmp = canvas(W, H), rgh = canvas(W, H);
  const ci = col.getContext('2d').createImageData(W, H);
  const bi = bmp.getContext('2d').createImageData(W, H);
  const ri = rgh.getContext('2d').createImageData(W, H);
  for (let y = 0; y < H; y++) {
    const v = y / H;
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const s = u * wraps + v;
      const t = s - Math.floor(s);
      const strap = Math.floor(s);
      // rounded strap profile, deep groove at the overlap
      const prof = Math.sin(Math.min(1, t * 1.08) * Math.PI);
      const groove = Math.pow(Math.max(0, prof), 0.45);
      const big = n1(u * 256, v * 6);
      const fine = n2(u * 1024, v * 24);
      const grain = rand();
      // each strap of hide is a slightly different tone
      const tone = 0.86 + 0.14 * Math.sin(strap * 12.9898) * Math.sin(strap * 4.1);
      const shade = (0.38 + 0.62 * groove) * tone * (0.82 + 0.28 * big) * (0.9 + 0.14 * fine) * (0.95 + 0.08 * grain);
      const i = (y * W + x) * 4;
      ci.data[i] = Math.min(255, 150 * shade);
      ci.data[i + 1] = Math.min(255, 101 * shade);
      ci.data[i + 2] = Math.min(255, 62 * shade);
      ci.data[i + 3] = 255;
      const b = Math.min(255, 255 * (0.15 + 0.75 * groove + 0.1 * fine));
      bi.data[i] = bi.data[i + 1] = bi.data[i + 2] = b; bi.data[i + 3] = 255;
      // worn tops are a little smoother
      const r = Math.min(255, 255 * (0.95 - 0.25 * groove + 0.1 * big));
      ri.data[i] = ri.data[i + 1] = ri.data[i + 2] = r; ri.data[i + 3] = 255;
    }
  }
  col.getContext('2d').putImageData(ci, 0, 0);
  bmp.getContext('2d').putImageData(bi, 0, 0);
  rgh.getContext('2d').putImageData(ri, 0, 0);
  const map = new THREE.CanvasTexture(col);
  map.colorSpace = THREE.SRGBColorSpace;
  const bump = new THREE.CanvasTexture(bmp);
  const rough = new THREE.CanvasTexture(rgh);
  for (const t of [map, bump, rough]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
  }
  return { map, bump, rough };
}

// A feather drawn barb by barb. Quill at the top of the canvas, tip at the bottom.
// kind: 'hawk' (rufous, barred), 'owl' (cream, soft bars), 'raven' (dark, white tip)
export function featherTexture(kind = 'hawk', seed = 1) {
  const W = 256, H = 1024;
  const c = canvas(W, H);
  const g = c.getContext('2d');
  const rand = rng(seed * 101 + 3);
  const cx = W / 2;
  const quillTop = 18, downStart = 170, vaneStart = 250, tip = H - 24;
  const palettes = {
    hawk: { base: [176, 104, 58], dark: [64, 36, 22], light: [226, 196, 160], bars: 7, tipLight: false },
    owl: { base: [214, 190, 150], dark: [118, 86, 56], light: [244, 234, 214], bars: 9, tipLight: false },
    raven: { base: [44, 44, 52], dark: [20, 20, 26], light: [228, 226, 220], bars: 0, tipLight: true },
  };
  const P = palettes[kind] || palettes.hawk;
  const lerp = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

  // vane half-width as a function of position from vane start (0) to tip (1)
  function half(t) {
    const shoulder = Math.min(1, t / 0.08);
    const taper = t > 0.62 ? Math.cos(((t - 0.62) / 0.38) * Math.PI / 2) : 1;
    return (cx - 14) * Math.sqrt(shoulder) * (0.78 + 0.22 * Math.sin(t * Math.PI)) * Math.pow(taper, 0.8);
  }
  function colourAt(t, side) {
    let col = P.base;
    if (P.bars) {
      const band = Math.sin(t * P.bars * Math.PI * 2 + side * 0.35);
      if (band > 0.35) col = lerp(P.base, P.dark, Math.min(1, (band - 0.35) * 2.2));
    }
    if (P.tipLight && t > 0.86) col = lerp(col, P.light, Math.min(1, (t - 0.86) * 9));
    if (t < 0.12) col = lerp(P.light, col, t / 0.12); // pale near the quill
    return col;
  }

  // down fluff near the quill
  for (let i = 0; i < 260; i++) {
    const y = downStart + rand() * (vaneStart - downStart + 30);
    const side = rand() < 0.5 ? -1 : 1;
    const len = 30 + rand() * 70;
    g.strokeStyle = `rgba(${P.light.join(',')},${0.18 + rand() * 0.25})`;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(cx, y);
    g.bezierCurveTo(cx + side * len * 0.4, y - 10 - rand() * 20, cx + side * len * 0.8, y + rand() * 30, cx + side * len, y + 20 + rand() * 30);
    g.stroke();
  }

  // barbs, with a few natural splits
  let skip = 0;
  for (let y = vaneStart; y < tip; y += 1.35) {
    const t = (y - vaneStart) / (tip - vaneStart);
    for (const side of [-1, 1]) {
      if (skip > 0 && side === 1) continue;
      const hw = half(t) * (0.94 + rand() * 0.08);
      if (hw < 2) continue;
      const col = colourAt(t, side);
      const k = 0.85 + rand() * 0.3;
      g.strokeStyle = `rgba(${Math.round(col[0] * k)},${Math.round(col[1] * k)},${Math.round(col[2] * k)},${0.85 + rand() * 0.15})`;
      g.lineWidth = 1.25;
      const dropY = hw * (0.55 + 0.2 * t); // barbs sweep toward the tip
      g.beginPath();
      g.moveTo(cx + side * 2, y);
      g.quadraticCurveTo(cx + side * hw * 0.55, y + dropY * 0.2, cx + side * hw, y + dropY);
      g.stroke();
    }
    if (skip > 0) skip--;
    else if (rand() < 0.012) skip = 4 + Math.floor(rand() * 6);
  }

  // rachis (shaft): pale and tapering
  const grad = g.createLinearGradient(0, quillTop, 0, tip);
  grad.addColorStop(0, 'rgba(238,228,206,1)');
  grad.addColorStop(1, `rgba(${P.dark.join(',')},0.9)`);
  g.strokeStyle = grad;
  for (let y = quillTop; y < tip; y += 2) {
    const t = (y - quillTop) / (tip - quillTop);
    g.lineWidth = 7 * (1 - t) + 1;
    g.beginPath(); g.moveTo(cx, y); g.lineTo(cx, y + 2.5); g.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// Soft round glow for sprites and points.
export function glowTexture(size = 128) {
  const c = canvas(size, size);
  const g = c.getContext('2d');
  const r = size / 2;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.18, 'rgba(255,255,255,0.65)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.16)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function moonTexture() {
  const S = 512, c = canvas(S, S), g = c.getContext('2d');
  const r = S / 2, disk = S * 0.17;
  const halo = g.createRadialGradient(r, r, disk * 0.9, r, r, r);
  halo.addColorStop(0, 'rgba(220,232,226,0.55)');
  halo.addColorStop(0.25, 'rgba(170,196,190,0.16)');
  halo.addColorStop(1, 'rgba(120,150,150,0)');
  g.fillStyle = halo; g.fillRect(0, 0, S, S);
  g.save();
  g.beginPath(); g.arc(r, r, disk, 0, Math.PI * 2); g.clip();
  const face = g.createRadialGradient(r - disk * 0.3, r - disk * 0.3, disk * 0.1, r, r, disk);
  face.addColorStop(0, '#fbfbf3'); face.addColorStop(1, '#d9dccf');
  g.fillStyle = face; g.fillRect(r - disk, r - disk, disk * 2, disk * 2);
  const rand = rng(42);
  // maria and craters
  for (let i = 0; i < 26; i++) {
    const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * disk * 0.85;
    const cr = disk * (0.06 + rand() * (i < 7 ? 0.32 : 0.1));
    g.fillStyle = `rgba(150,160,150,${i < 7 ? 0.28 : 0.2})`;
    g.beginPath(); g.arc(r + Math.cos(a) * d, r + Math.sin(a) * d, cr, 0, Math.PI * 2); g.fill();
  }
  g.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// A band of pine silhouettes for the horizon. Solid below, jagged tree tops above.
export function treelineTexture(seed = 5, density = 1) {
  const W = 4096, H = 512, c = canvas(W, H), g = c.getContext('2d');
  const rand = rng(seed);
  g.fillStyle = '#fff';
  const ground = H * 0.62;
  g.fillRect(0, ground, W, H - ground);
  const count = Math.round(260 * density);
  for (let i = 0; i < count; i++) {
    const x = rand() * W;
    const h = (0.12 + Math.pow(rand(), 1.6) * 0.42) * H;
    const w = h * (0.22 + rand() * 0.12);
    const tiers = 6 + Math.floor(rand() * 5);
    g.beginPath();
    g.moveTo(x, ground - h);
    for (let k = 1; k <= tiers; k++) {
      const ty = ground - h + (h * k) / tiers;
      const tw = (w * k) / tiers * (0.75 + rand() * 0.4);
      g.lineTo(x + tw, ty);
      g.lineTo(x + tw * 0.45, ty - h / tiers * 0.25);
    }
    for (let k = tiers; k >= 1; k--) {
      const ty = ground - h + (h * k) / tiers;
      const tw = (w * k) / tiers * (0.75 + rand() * 0.4);
      g.lineTo(x - tw * 0.45, ty - h / tiers * 0.25);
      g.lineTo(x - tw, ty);
    }
    g.closePath();
    g.fill();
    // wrap trees across the seam so the band tiles
    if (x < w) { g.save(); g.translate(W, 0); g.fill(); g.restore(); }
    if (x > W - w) { g.save(); g.translate(-W, 0); g.fill(); g.restore(); }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}
