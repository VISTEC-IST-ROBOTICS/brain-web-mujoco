// Background music for the zoo, made on the fly with the Web Audio API (no
// audio files to download): a slow, easy-going loop of soft chords, a bass,
// a marimba-like melody that makes up new tunes as it goes, a shaker and,
// for the night-time garden, crickets.
//
// Browsers only let a page make sound after the visitor has interacted with
// it, so the music starts on the first click, tap, drag or key press (if it
// is on), and a button turns it on and off. The choice is remembered.
// It pauses while the tab is hidden.

const STORAGE_KEY = 'zoo:music';
const BPM = 84;
const STEP = 60 / BPM / 4; // s per 16th note
const LOOKAHEAD = 0.15; // s of notes scheduled ahead
const VOLUME = 0.6; // soft: about -25 dB on average, peaks near -6 dB

// A four-bar loop, C – Am – F – G: bass root and pad notes (MIDI numbers).
const CHORDS = [
  { root: 36, pad: [60, 64, 67], tones: [0, 4, 7] }, // C
  { root: 33, pad: [57, 60, 64], tones: [9, 0, 4] }, // Am
  { root: 29, pad: [57, 60, 65], tones: [5, 9, 0] }, // F
  { root: 31, pad: [55, 59, 62], tones: [7, 11, 2] }, // G
];
// The melody's notes: C major pentatonic, C5 to E6.
const SCALE = [72, 74, 76, 79, 81, 84, 86, 88];

const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

// button: toggles the music; it gets aria-pressed and a title.
export function createMusic(button) {
  let wanted = localStorage.getItem(STORAGE_KEY) !== 'off'; // on unless turned off
  let audio = null; // built on the first interaction

  const show = () => {
    button.setAttribute('aria-pressed', String(wanted));
    button.title = wanted ? 'Turn the music off' : 'Turn the music on';
  };
  const apply = () => {
    show();
    if (!audio) {
      if (!wanted) return;
      audio = createPlayer();
    }
    audio.setPlaying(wanted && !document.hidden);
  };

  button.addEventListener('click', () => {
    wanted = !wanted;
    try {
      localStorage.setItem(STORAGE_KEY, wanted ? 'on' : 'off');
    } catch { /* storage unavailable: just this visit */ }
    apply();
  });
  const firstInteraction = (event) => {
    if (button.contains(event.target)) return; // the button's own click decides
    ['pointerdown', 'keydown'].forEach((type) => removeEventListener(type, firstInteraction, true));
    apply();
  };
  ['pointerdown', 'keydown'].forEach((type) => addEventListener(type, firstInteraction, true));
  document.addEventListener('visibilitychange', () => audio && apply());
  show();
}

// The synthesizer and its scheduler.
function createPlayer() {
  const ctx = new AudioContext();
  const master = ctx.createGain();
  master.gain.value = 0;
  const limiter = ctx.createDynamicsCompressor();
  master.connect(limiter).connect(ctx.destination);
  const reverb = ctx.createConvolver();
  reverb.buffer = impulse(ctx, 2.8);
  const wet = ctx.createGain();
  wet.gain.value = 0.35;
  reverb.connect(wet).connect(master);
  const noise = noiseBuffer(ctx);
  const random = Math.random;

  // A voice: its output goes to the mix and, by `send`, to the reverb.
  const out = (gain, send = 0.5) => {
    const g = ctx.createGain();
    g.gain.value = gain;
    g.connect(master);
    if (send) {
      const s = ctx.createGain();
      s.gain.value = send;
      g.connect(s).connect(reverb);
    }
    return g;
  };
  const padBus = out(1, 0.8);
  const padFilter = ctx.createBiquadFilter();
  padFilter.type = 'lowpass';
  padFilter.frequency.value = 1100;
  padFilter.connect(padBus);

  // An oscillator with an attack–decay envelope, started at t.
  const tone = (type, freq, t, { attack = 0.005, decay = 0.5, peak = 1, to, detune = 0 }) => {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    osc.detune.value = detune;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(peak, t + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    osc.connect(env).connect(to);
    osc.start(t);
    osc.stop(t + attack + decay + 0.05);
  };

  const marimbaOut = out(0.22, 0.45);
  const marimba = (midi, t, velocity) => {
    tone('sine', hz(midi), t, { decay: 0.55, peak: velocity, to: marimbaOut });
    tone('sine', hz(midi) * 4, t, { decay: 0.07, peak: velocity * 0.25, to: marimbaOut }); // the mallet's click
  };
  const bassOut = out(0.3, 0.1);
  const bass = (midi, t) => {
    tone('sine', hz(midi), t, { attack: 0.02, decay: 0.9, to: bassOut });
    tone('triangle', hz(midi), t, { attack: 0.02, decay: 0.35, peak: 0.4, to: bassOut });
  };
  const pad = (notes, t, length) => {
    for (const midi of notes) {
      for (const detune of [-7, 7]) {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = hz(midi);
        osc.detune.value = detune;
        const env = ctx.createGain();
        env.gain.setValueAtTime(0, t);
        env.gain.linearRampToValueAtTime(0.028, t + 0.6);
        env.gain.setValueAtTime(0.028, t + length - 0.3);
        env.gain.linearRampToValueAtTime(0, t + length + 0.5);
        osc.connect(env).connect(padFilter);
        osc.start(t);
        osc.stop(t + length + 0.6);
      }
    }
  };
  const shakerOut = out(1, 0.2);
  const shaker = (t, level) => {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.playbackRate.value = 0.9 + random() * 0.2;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 7000;
    band.Q.value = 1.2;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level, t + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    src.connect(band).connect(env).connect(shakerOut);
    src.start(t, random() * 0.5, 0.12);
  };
  const cricketOut = out(0.012, 0.6);
  const cricket = (t) => { // a few quick chirps, like crickets in the grass
    const pitch = 4200 + random() * 900;
    for (let i = 0, n = 2 + Math.floor(random() * 3); i < n; i++) {
      tone('sine', pitch, t + i * 0.07, { attack: 0.008, decay: 0.035, to: cricketOut });
    }
  };

  // The melody: a two-bar phrase (8th notes, as scale positions or rests),
  // played as A A B A over eight bars; new phrases every eight bars. On the
  // beat, a note moves to the nearest tone of the bar's chord.
  const phrase = () => {
    const notes = [];
    let at = Math.floor(random() * SCALE.length);
    for (let i = 0; i < 16; i++) {
      const onBeat = i % 2 === 0;
      if (random() < (onBeat ? 0.72 : 0.38)) {
        at = Math.min(SCALE.length - 1, Math.max(0, at + [-2, -1, -1, 0, 1, 1, 2][Math.floor(random() * 7)]));
        notes.push(at);
      } else {
        notes.push(null);
      }
    }
    notes[15] = null; // a breath before the next phrase
    return notes;
  };
  let phrases = [];
  const toChord = (midi, chord) => {
    for (let d = 0; d < 6; d++) {
      for (const m of [midi - d, midi + d]) if (chord.tones.includes(m % 12)) return m;
    }
    return midi;
  };

  let step = 0; // 16th notes since the start
  let nextTime = 0;
  let timer = null;
  const schedule = () => {
    while (nextTime < ctx.currentTime + LOOKAHEAD) {
      const bar = Math.floor(step / 16);
      const inBar = step % 16;
      const chord = CHORDS[bar % CHORDS.length];
      const t = nextTime;
      if (bar % 8 === 0 && inBar === 0) phrases = [phrase(), phrase()];
      if (inBar === 0) {
        pad(chord.pad, t, 16 * STEP);
        bass(chord.root, t);
      }
      if (inBar === 8) bass(chord.root + (random() < 0.5 ? 7 : 12), t);
      if (inBar % 4 === 2) shaker(t, 0.05);
      else if (inBar % 2 === 1 && random() < 0.5) shaker(t, 0.018);
      // The melody comes in after the first four bars.
      if (step >= 64 && inBar % 2 === 0) {
        const which = [0, 0, 1, 0][Math.floor(bar / 2) % 4];
        const pos = (bar % 2) * 8 + inBar / 2;
        const at = phrases[which][pos];
        if (at !== null) {
          const midi = inBar % 4 === 0 ? toChord(SCALE[at], chord) : SCALE[at];
          marimba(midi, t + (random() - 0.5) * 0.01, inBar % 8 === 0 ? 0.9 : 0.65);
        }
      }
      if (random() < 0.035) cricket(t + random() * STEP);
      nextTime += STEP;
      step++;
    }
  };

  return {
    setPlaying(on) {
      const now = ctx.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(master.gain.value, now);
      if (on) {
        ctx.resume();
        if (timer === null) {
          nextTime = Math.max(nextTime, ctx.currentTime + 0.05);
          timer = setInterval(schedule, 40);
          schedule();
        }
        master.gain.linearRampToValueAtTime(VOLUME, now + 1.5); // fade in
      } else if (timer !== null) {
        clearInterval(timer);
        timer = null;
        master.gain.linearRampToValueAtTime(0, now + 0.4); // fade out, then sleep
        setTimeout(() => timer === null && ctx.suspend(), 600);
      }
    },
  };
}

// A reverb's impulse response: stereo noise fading out over `seconds`.
function impulse(ctx, seconds) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3;
  }
  return buffer;
}

function noiseBuffer(ctx) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}
