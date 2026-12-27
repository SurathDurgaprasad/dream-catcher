// Dreams: moods, made-up sample dreams, and storage in this browser only.

export const MOODS = [
  { id: 'joyful', name: 'Joyful', color: '#ffd27a' },
  { id: 'calm', name: 'Calm', color: '#8fd3e8' },
  { id: 'strange', name: 'Strange', color: '#c7a6ff' },
  { id: 'flying', name: 'Flying', color: '#a8f0c6' },
  { id: 'lost', name: 'Lost', color: '#f2a7bd' },
  { id: 'nightmare', name: 'Nightmare', color: '#ff7a50' },
];
export const moodById = Object.fromEntries(MOODS.map((m) => [m.id, m]));

// Made up for the demo, so the web is not empty on a first visit.
const SAMPLES = [
  ['I was swimming through my grandmother\u2019s kitchen and the steel tumblers were fish that knew my name.', 'strange'],
  ['Flew over the city at dawn holding an umbrella, and nobody looked up.', 'flying'],
  ['Found a door in the office that opened onto a beach. Everyone said it had always been there.', 'strange'],
  ['My old dog came back and we walked the whole evening without a lead.', 'calm'],
  ['Missed the train again and again. Every platform led to the same staircase.', 'lost'],
  ['A library where every book was a letter someone forgot to send.', 'calm'],
  ['The exam started and I realised I had never once been to that class.', 'nightmare'],
  ['Rain fell upward and the whole street went quiet to watch it.', 'calm'],
  ['I could breathe underwater, and the sea floor was lit up like a festival night.', 'joyful'],
  ['Someone kept knocking, but the door was only painted on the wall.', 'nightmare'],
  ['Danced at a wedding where the whole band was cats in silk kurtas.', 'joyful'],
  ['Ran down the corridor of my old school. Every classroom was empty and the bell would not stop.', 'lost'],
  ['Jumped off the water tank on our terrace and simply kept going, over the coconut trees.', 'flying'],
  ['Walked through a forest of glass trees that rang softly whenever the wind moved.', 'calm'],
  ['The moon came down to the gate and asked me for directions.', 'strange'],
  ['Cooked a meal for everyone I have ever known, and there was enough.', 'joyful'],
];

const KEY = 'dream-catcher.v1';

function read() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || !Array.isArray(data.dreams)) return null;
    return data;
  } catch { return null; }
}

function write(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ dreams: state.dreams.filter((d) => !d.sample), showSamples: state.showSamples, sound: state.sound, nextSlot: state.nextSlot }));
    return true;
  } catch { return false; }
}

function sampleDreams() {
  const base = Date.UTC(2026, 11, 1);
  return SAMPLES.map(([text, mood], i) => ({
    id: 'sample-' + (i + 1), text, mood, sample: true, slot: i, ts: base + i * 86400000 * 1.7,
  }));
}

export function createStore() {
  const saved = read();
  const state = {
    dreams: [],
    showSamples: saved ? saved.showSamples !== false : true,
    sound: saved ? !!saved.sound : false,
    nextSlot: saved && Number.isInteger(saved.nextSlot) ? saved.nextSlot : SAMPLES.length,
    persisted: true,
  };
  const mine = saved ? saved.dreams.filter((d) => d && typeof d.text === 'string' && moodById[d.mood]) : [];
  state.dreams = [...sampleDreams(), ...mine.map((d) => ({ ...d, sample: false }))];
  for (const d of mine) if (Number.isInteger(d.slot) && d.slot >= state.nextSlot) state.nextSlot = d.slot + 1;

  const listeners = new Set();
  const emit = (evt) => listeners.forEach((fn) => fn(evt));

  return {
    state,
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    visible() { return state.dreams.filter((d) => state.showSamples || !d.sample); },
    mine() { return state.dreams.filter((d) => !d.sample); },
    add(text, mood) {
      const dream = {
        id: 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
        text: text.trim().slice(0, 400), mood, sample: false, slot: state.nextSlot++, ts: Date.now(),
      };
      state.dreams.push(dream);
      state.persisted = write(state);
      emit({ type: 'add', dream });
      return dream;
    },
    remove(id) {
      const i = state.dreams.findIndex((d) => d.id === id && !d.sample);
      if (i < 0) return;
      const [dream] = state.dreams.splice(i, 1);
      state.persisted = write(state);
      emit({ type: 'remove', dream });
    },
    setShowSamples(v) {
      state.showSamples = v;
      write(state);
      emit({ type: 'samples', value: v });
    },
    setSound(v) { state.sound = v; write(state); },
  };
}
