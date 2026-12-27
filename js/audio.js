// Quiet night ambience made with Web Audio: a slow chord, wind in the pines,
// and a soft chime when a dream is caught. No sound files.
export function createAudio() {
  let ctx = null, master = null, on = false;

  function start() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);

    // pad: three soft sines that breathe at different rates
    const pad = ctx.createGain();
    pad.gain.value = 0.05;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 900;
    pad.connect(lp); lp.connect(master);
    [110, 164.81, 246.94, 329.63].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = 'sine'; o.frequency.value = f; o.detune.value = (i - 1.5) * 4;
      const g = ctx.createGain(); g.gain.value = 0.0;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.05 + i * 0.023;
      const lg = ctx.createGain(); lg.gain.value = 0.22;
      lfo.connect(lg); lg.connect(g.gain);
      g.gain.value = 0.25;
      o.connect(g); g.connect(pad);
      o.start(); lfo.start();
    });

    // wind: filtered noise whose colour drifts
    const len = ctx.sampleRate * 3;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; ch[i] = last * 3.5; }
    const noise = ctx.createBufferSource();
    noise.buffer = buf; noise.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 500; bp.Q.value = 0.6;
    const wl = ctx.createOscillator(); wl.frequency.value = 0.07;
    const wlg = ctx.createGain(); wlg.gain.value = 260;
    wl.connect(wlg); wlg.connect(bp.frequency);
    const wg = ctx.createGain(); wg.gain.value = 0.5;
    noise.connect(bp); bp.connect(wg); wg.connect(master);
    noise.start(); wl.start();
    return true;
  }

  return {
    get on() { return on; },
    async toggle(want) {
      try {
        if (want && !ctx && !start()) return false;
        if (!ctx) return false;
        if (want) await ctx.resume();
        const now = ctx.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setTargetAtTime(want ? 0.55 : 0, now, 0.6);
        on = want;
        return true;
      } catch { return false; }
    },
    chime(pitch = 1) {
      if (!ctx || !on) return;
      const now = ctx.currentTime;
      [1, 2.76, 5.4].forEach((h, i) => {
        const o = ctx.createOscillator();
        o.type = 'sine'; o.frequency.value = 660 * pitch * h;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, now);
        g.gain.linearRampToValueAtTime(0.12 / (i + 1), now + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 2.6 / (i + 1));
        o.connect(g); g.connect(master);
        o.start(now); o.stop(now + 3);
      });
    },
  };
}
