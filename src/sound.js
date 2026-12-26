// 音效與音樂全部即時合成；旁白用裝置內建的中文語音。
let ctx;
let bus;
let musicBus;

const pref = { music: true, voice: true };
try { Object.assign(pref, JSON.parse(localStorage.getItem('avl-sound') ?? '{}')); } catch { /* 無痕模式 */ }
const save = () => { try { localStorage.setItem('avl-sound', JSON.stringify(pref)); } catch { /* 無痕模式 */ } };

export function unlock() {
  if (!ctx) {
    ctx = new (window.AudioContext ?? window.webkitAudioContext)();
    bus = ctx.createGain();
    bus.gain.value = 0.5;
    bus.connect(ctx.destination);
    musicBus = ctx.createGain();
    musicBus.gain.value = pref.music ? 0.5 : 0;
    musicBus.connect(bus);
    song();
    document.addEventListener('visibilitychange', () => (document.hidden ? ctx.suspend() : ctx.resume()));
  }
  if (ctx.state === 'suspended') ctx.resume();
}

const hz = (m) => 440 * 2 ** ((m - 69) / 12);
function tone(m, at, len, { type = 'triangle', vol = 0.2, to, out = bus, slide } = {}) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(hz(m), at);
  if (slide) o.frequency.exponentialRampToValueAtTime(hz(slide), at + len);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.012);
  g.gain.exponentialRampToValueAtTime(to ?? 0.0001, at + len);
  o.connect(g).connect(out);
  o.start(at);
  o.stop(at + len + 0.05);
}
function noise(at, len, { vol = 0.3, from = 900, to = 120, type = 'lowpass' } = {}) {
  const b = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * len), ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = ctx.createBufferSource();
  s.buffer = b;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(from, at);
  f.frequency.exponentialRampToValueAtTime(to, at + len);
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  s.connect(f).connect(g).connect(bus);
  s.start(at);
}
const run = (notes, gap, o) => notes.forEach((m, i) => tone(m, ctx.currentTime + i * gap, o?.len ?? 0.35, o));

const FX = {
  tap: () => tone(79, ctx.currentTime, 0.09, { vol: 0.14 }),
  pop: () => tone(67, ctx.currentTime, 0.14, { vol: 0.2, slide: 84 }),
  yes: () => run([72, 79], 0.08, { vol: 0.2 }),
  no: () => run([60, 55], 0.1, { vol: 0.2 }),
  flip: () => { noise(ctx.currentTime, 0.12, { vol: 0.16, from: 4000, to: 900, type: 'bandpass' }); },
  sun: () => run([76, 83, 88], 0.07, { vol: 0.2, len: 0.5 }),
  moon: () => { run([51, 50, 45], 0.13, { type: 'sawtooth', vol: 0.13, len: 0.6 }); noise(ctx.currentTime, 0.6, { vol: 0.25, from: 400, to: 60 }); },
  horn: () => { for (const m of [55, 62, 67]) tone(m, ctx.currentTime, 0.9, { type: 'sawtooth', vol: 0.06 }); run([67, 67, 74], 0.17, { type: 'sawtooth', vol: 0.08, len: 0.5 }); },
  win: () => { run([67, 72, 76, 79, 84, 79, 84, 88], 0.12, { vol: 0.24, len: 0.6 }); for (const m of [48, 55, 64]) tone(m, ctx.currentTime + 0.95, 1.6, { vol: 0.14 }); },
  roar: () => { noise(ctx.currentTime, 1.7, { vol: 0.65, from: 700, to: 70 }); tone(40, ctx.currentTime, 1.5, { type: 'sawtooth', vol: 0.25, slide: 27 }); },
  boom: () => { noise(ctx.currentTime, 0.5, { vol: 0.2, from: 1600, to: 100 }); },
  night: () => run([64, 67, 71, 74, 79], 0.2, { type: 'sine', vol: 0.15, len: 1.3 }),
};
export function sfx(name) { if (ctx && ctx.state === 'running') FX[name]?.(); }

// 魯特琴風的小曲：多利安調式，四小節和弦輪替，旋律隨機但只走和弦附近的音
function song() {
  const chords = [[50, 57, 62, 65], [48, 55, 60, 64], [53, 60, 65, 69], [48, 55, 64, 67], [50, 57, 62, 69], [55, 59, 62, 67], [53, 57, 60, 65], [45, 57, 61, 64]];
  const scale = [62, 64, 65, 67, 69, 71, 72, 74, 76, 77];
  let next = ctx.currentTime + 0.2;
  let step = 0;
  let at = 4;
  setInterval(() => {
    if (!pref.music || ctx.state !== 'running') { next = ctx.currentTime + 0.2; return; }
    while (next < ctx.currentTime + 1.2) {
      const c = chords[Math.floor(step / 8) % chords.length];
      const i = step % 8;
      tone(c[[0, 2, 1, 3, 2, 1, 3, 2][i]], next, 0.7, { vol: 0.1, out: musicBus });
      if ([0, 3, 4, 6].includes(i) && Math.random() < 0.72) {
        at = Math.max(0, Math.min(9, at + Math.floor(Math.random() * 5) - 2));
        tone(scale[at], next, 0.9, { type: 'sine', vol: 0.13, out: musicBus });
      }
      next += 0.27;
      step++;
    }
  }, 500);
}

let zh;
function pickVoice() { zh = speechSynthesis.getVoices().filter((v) => /^zh|cmn/i.test(v.lang)).sort((a, b) => /TW|Hant/i.test(b.lang) - /TW|Hant/i.test(a.lang))[0]; }
if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.addEventListener?.('voiceschanged', pickVoice); }
export function speak(text) {
  if (!pref.voice || !('speechSynthesis' in window) || !text) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'zh-TW';
  if (zh) u.voice = zh;
  u.rate = 1;
  u.pitch = 1.2;
  speechSynthesis.speak(u);
}
export const sound = pref;
export function setPref(k, v) {
  pref[k] = v;
  save();
  if (k === 'music' && ctx) musicBus.gain.setTargetAtTime(v ? 0.5 : 0, ctx.currentTime, 0.1);
  if (k === 'voice' && !v) globalThis.speechSynthesis?.cancel();
}
