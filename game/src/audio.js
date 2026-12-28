// Procedural arena audio: stone rumble, granite clacks, sweeping swishes
// and a low crowd murmur, all synthesized with WebAudio. Nothing starts
// until the player makes a gesture (browser autoplay rules), and M or the
// speaker button mutes everything.

let ctx = null;
let master = null;
let rumbleGain = null;
let rumbleFilter = null;
let crowdGain = null;
let muted = false;

function noiseBuffer(seconds) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    // Pinkish noise: white noise through a one-pole lowpass sounds like ice.
    const white = Math.random() * 2 - 1;
    last = last * 0.72 + white * 0.28;
    data[i] = last * 2.4;
  }
  return buf;
}

export function initAudio() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume();
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.9;
  master.connect(ctx.destination);

  // The travelling stone: looped ice noise through a lowpass, gain driven
  // by stone speed each frame.
  const rumbleSrc = ctx.createBufferSource();
  rumbleSrc.buffer = noiseBuffer(2.5);
  rumbleSrc.loop = true;
  rumbleFilter = ctx.createBiquadFilter();
  rumbleFilter.type = 'lowpass';
  rumbleFilter.frequency.value = 420;
  rumbleGain = ctx.createGain();
  rumbleGain.gain.value = 0;
  rumbleSrc.connect(rumbleFilter).connect(rumbleGain).connect(master);
  rumbleSrc.start();

  // Crowd murmur: very quiet band-passed noise with slow swells.
  const crowdSrc = ctx.createBufferSource();
  crowdSrc.buffer = noiseBuffer(4);
  crowdSrc.loop = true;
  const crowdFilter = ctx.createBiquadFilter();
  crowdFilter.type = 'bandpass';
  crowdFilter.frequency.value = 900;
  crowdFilter.Q.value = 0.4;
  crowdGain = ctx.createGain();
  crowdGain.gain.value = 0.016;
  crowdSrc.connect(crowdFilter).connect(crowdGain).connect(master);
  crowdSrc.start();
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.07;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 0.006;
  lfo.connect(lfoGain).connect(crowdGain.gain);
  lfo.start();
}

export function setMuted(m) {
  muted = m;
  if (master) master.gain.value = m ? 0 : 0.9;
}

export function isMuted() {
  return muted;
}

// speed: fastest stone on the ice (m/s); sweeping adds a brighter hiss.
export function updateRumble(speed, sweeping) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const level = Math.min(0.5, speed * 0.055) + (sweeping ? 0.05 : 0);
  rumbleGain.gain.setTargetAtTime(level, t, 0.08);
  rumbleFilter.frequency.setTargetAtTime(320 + speed * 130 + (sweeping ? 500 : 0), t, 0.1);
}

// Granite meeting granite: a short bright crack over a low thunk, scaled by
// impact force. Takeouts at peel weight should make you wince a little.
export function clack(force) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const vol = Math.min(0.85, 0.12 + force * 0.16);
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(0.12);
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 1800;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
  src.connect(hp).connect(g).connect(master);
  src.start(t);

  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(210 + force * 22, t);
  osc.frequency.exponentialRampToValueAtTime(90, t + 0.16);
  const og = ctx.createGain();
  og.gain.setValueAtTime(vol * 0.7, t);
  og.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
  osc.connect(og).connect(master);
  osc.start(t);
  osc.stop(t + 0.22);
}

// A soft broom swish while sweeping is active.
let lastSwish = 0;
export function swish() {
  if (!ctx) return;
  const now = performance.now();
  if (now - lastSwish < 260) return;
  lastSwish = now;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(0.3);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(1400, t);
  bp.frequency.exponentialRampToValueAtTime(700, t + 0.24);
  bp.Q.value = 0.8;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.11, t + 0.07);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.27);
  src.connect(bp).connect(g).connect(master);
  src.start(t);
}

// Little two-note chime for scoring an end; a falling one when the AI does.
export function chime(good) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const notes = good ? [659, 880] : [440, 330];
  notes.forEach((freq, i) => {
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    const g = ctx.createGain();
    const start = t + i * 0.16;
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(0.16, start + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, start + 0.55);
    osc.connect(g).connect(master);
    osc.start(start);
    osc.stop(start + 0.6);
  });
}

// Crowd reaction swell after a big shot.
export function crowdSwell(big) {
  if (!ctx || !crowdGain) return;
  const t = ctx.currentTime;
  crowdGain.gain.cancelScheduledValues(t);
  crowdGain.gain.setValueAtTime(crowdGain.gain.value, t);
  crowdGain.gain.linearRampToValueAtTime(big ? 0.075 : 0.04, t + 0.35);
  crowdGain.gain.exponentialRampToValueAtTime(0.016, t + 2.6);
}
