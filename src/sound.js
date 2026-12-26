// 音效與音樂全部即時合成；旁白用裝置內建的中文語音。
let ctx;
let bus;
let musicBus;

const pref = { music: true, voice: true, friends: true };
try { Object.assign(pref, JSON.parse(localStorage.getItem('avl-sound') ?? '{}')); } catch { /* 無痕模式 */ }
const save = () => { try { localStorage.setItem('avl-sound', JSON.stringify(pref)); } catch { /* 無痕模式 */ } };

let talking = false;
/** 開著麥克風時不放音樂和旁白、音效小聲，免得被收進去傳給大家。 */
function level() {
  if (!ctx) return;
  bus.gain.setTargetAtTime(talking ? 0.2 : 0.5, ctx.currentTime, 0.05);
  musicBus.gain.setTargetAtTime(pref.music && !talking ? 0.5 : 0, ctx.currentTime, 0.1);
}
export function setTalking(on) {
  if (talking === on) return;
  talking = on;
  if (on) globalThis.speechSynthesis?.cancel();
  level();
}
export const audio = () => { unlock(); return ctx; };

export function unlock() {
  if (!ctx) {
    ctx = new (window.AudioContext ?? window.webkitAudioContext)();
    bus = ctx.createGain();
    bus.gain.value = 0.5;
    bus.connect(ctx.destination);
    musicBus = ctx.createGain();
    musicBus.gain.value = 0;
    level();
    musicBus.connect(bus);
    song();
    document.addEventListener('visibilitychange', () => (document.hidden && !talking ? ctx.suspend() : ctx.resume().catch(() => {})));
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  if (!unlock.said && 'speechSynthesis' in window) { // iPhone 要在點擊當下先開過口，之後才能自動唸旁白
    unlock.said = true;
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    speechSynthesis.speak(u);
  }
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
  rooster: () => { const t = ctx.currentTime; tone(72, t, 0.16, { type: 'sawtooth', vol: 0.09, slide: 76 }); tone(76, t + 0.2, 0.14, { type: 'sawtooth', vol: 0.09, slide: 79 }); tone(79, t + 0.38, 0.75, { type: 'sawtooth', vol: 0.11, slide: 69 }); },
  whoosh: () => noise(ctx.currentTime, 0.45, { vol: 0.16, from: 500, to: 3200, type: 'bandpass' }),
  plink: () => tone(76 + Math.floor(Math.random() * 3) * 4, ctx.currentTime, 0.16, { vol: 0.13 }),
  clang: () => { run([96, 91], 0.02, { type: 'square', vol: 0.07, len: 0.5 }); noise(ctx.currentTime, 0.25, { vol: 0.3, from: 5000, to: 700, type: 'bandpass' }); },
  zap: () => { noise(ctx.currentTime, 0.35, { vol: 0.35, from: 3000, to: 90 }); tone(45, ctx.currentTime, 0.4, { type: 'sawtooth', vol: 0.12, slide: 30 }); },
  sun: () => run([76, 83, 88], 0.07, { vol: 0.2, len: 0.5 }),
  moon: () => { run([51, 50, 45], 0.13, { type: 'sawtooth', vol: 0.13, len: 0.6 }); noise(ctx.currentTime, 0.6, { vol: 0.25, from: 400, to: 60 }); },
  horn: () => { for (const m of [55, 62, 67]) tone(m, ctx.currentTime, 0.9, { type: 'sawtooth', vol: 0.06 }); run([67, 67, 74], 0.17, { type: 'sawtooth', vol: 0.08, len: 0.5 }); },
  win: () => { run([67, 72, 76, 79, 84, 79, 84, 88], 0.12, { vol: 0.24, len: 0.6 }); for (const m of [48, 55, 64]) tone(m, ctx.currentTime + 0.95, 1.6, { vol: 0.14 }); },
  roar: () => { noise(ctx.currentTime, 1.7, { vol: 0.65, from: 700, to: 70 }); tone(40, ctx.currentTime, 1.5, { type: 'sawtooth', vol: 0.25, slide: 27 }); },
  start: () => { run([62, 67, 71, 74], 0.1, { type: 'sawtooth', vol: 0.09, len: 0.7 }); drumroll(); },
  vote: () => run([74, 71, 74], 0.09, { vol: 0.16, len: 0.2 }),
  walk: () => { for (let i = 0; i < 12; i++) noise(ctx.currentTime + i * 0.17, 0.06, { vol: 0.09, from: 900 - (i % 2) * 300, to: 200 }); },
  water: () => { run([79, 84, 88, 91, 86, 83], 0.13, { type: 'sine', vol: 0.12, len: 0.8 }); noise(ctx.currentTime, 1.4, { vol: 0.06, from: 2400, to: 500, type: 'bandpass' }); },
  star: () => run([84, 88, 91, 96], 0.06, { type: 'sine', vol: 0.14, len: 0.5 }),
  lose: () => run([67, 63, 60, 55], 0.24, { type: 'triangle', vol: 0.2, len: 0.7 }),
  bang: () => { tone(90, ctx.currentTime, 0.35, { type: 'sine', vol: 0.05, slide: 70 }); noise(ctx.currentTime + 0.33, 0.5, { vol: 0.16, from: 2600, to: 160 }); },
  boom: () => { noise(ctx.currentTime, 0.5, { vol: 0.2, from: 1600, to: 100 }); },
  night: () => run([64, 67, 71, 74, 79], 0.2, { type: 'sine', vol: 0.15, len: 1.3 }),
};
const drumroll = () => { for (let i = 0; i < 14; i++) noise(ctx.currentTime + i * 0.05, 0.07, { vol: 0.04 + i * 0.008, from: 500, to: 120 }); };
export function sfx(name) { if (ctx && ctx.state === 'running') FX[name]?.(); }

// 五首會接著場景換的小曲：白天、夜晚、投票緊張、最後對決、慶祝。魯特琴、長笛、低音與手鼓。
const TUNES = {
  day: { beat: 0.27, scale: [62, 64, 65, 67, 69, 71, 72, 74, 76, 77], flute: 0.7, drum: 0.5,
    chords: [[50, 57, 62, 65], [48, 55, 60, 64], [53, 60, 65, 69], [48, 55, 64, 67], [50, 57, 62, 69], [55, 59, 62, 67], [53, 57, 60, 65], [45, 57, 61, 64]] },
  night: { beat: 0.42, scale: [64, 67, 69, 71, 74, 76, 79], flute: 0.4, drum: 0, soft: true,
    chords: [[40, 59, 64, 67], [45, 60, 64, 69], [43, 59, 62, 67], [47, 59, 62, 66]] },
  tense: { beat: 0.25, scale: [62, 63, 65, 67, 69, 70], flute: 0.25, drum: 1,
    chords: [[38, 57, 62, 65], [38, 57, 62, 65], [39, 58, 63, 67], [38, 57, 61, 64]] },
  duel: { beat: 0.2, scale: [62, 63, 66, 67, 69, 70, 74], flute: 0.55, drum: 1.4,
    chords: [[38, 50, 62, 65], [36, 48, 60, 63], [34, 46, 58, 62], [33, 45, 61, 64]] },
  joy: { beat: 0.19, scale: [67, 69, 71, 74, 76, 79, 81, 83], flute: 0.9, drum: 1.2,
    chords: [[43, 59, 62, 67], [48, 60, 64, 67], [43, 59, 62, 71], [50, 57, 62, 66]] },
};
let tune = 'day';
export function setMusic(name) { if (TUNES[name]) tune = name; }

function pluck(m, at, vol) {
  tone(m, at, 0.75, { vol, out: musicBus });
  tone(m + 12, at, 0.25, { type: 'square', vol: vol * 0.1, out: musicBus });
}
function flute(m, at, len) {
  const o = ctx.createOscillator();
  const v = ctx.createOscillator();
  const d = ctx.createGain();
  const g = ctx.createGain();
  o.type = 'sine';
  o.frequency.value = hz(m);
  v.frequency.value = 5.2;
  d.gain.value = hz(m) * 0.008; // 抖音
  v.connect(d).connect(o.frequency);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.linearRampToValueAtTime(0.13, at + Math.min(0.09, len / 3));
  g.gain.setValueAtTime(0.13, at + len * 0.65);
  g.gain.linearRampToValueAtTime(0.0001, at + len);
  o.connect(g).connect(musicBus);
  for (const x of [o, v]) { x.start(at); x.stop(at + len + 0.05); }
}
const drum = (at, vol, deep) => tone(deep ? 45 : 64, at, deep ? 0.22 : 0.07, { type: 'sine', vol, slide: deep ? 30 : 55, out: musicBus });

function song() {
  let next = ctx.currentTime + 0.2;
  let step = 0;
  let at = 3;
  let motif = [];
  let playing = tune;
  setInterval(() => {
    if (!pref.music || talking || ctx.state !== 'running') { next = ctx.currentTime + 0.2; return; }
    while (next < ctx.currentTime + 1.2) {
      const i = step % 8;
      if (i === 0 && playing !== tune) { playing = tune; step = 0; motif = []; at = 3; } // 在小節開頭換歌才順
      const T = TUNES[playing];
      const bar = Math.floor(step / 8);
      const c = T.chords[bar % T.chords.length];
      pluck(c[[0, 2, 1, 3, 2, 1, 3, 2][i]], next, T.soft ? 0.075 : 0.1);
      if (i === 0) tone(c[0] - (c[0] > 47 ? 12 : 0), next, T.beat * 7, { type: 'sine', vol: 0.13, out: musicBus });
      if (T.drum && (i === 0 || i === 4 || (T.drum >= 1 && i === 3))) drum(next, 0.22 * Math.min(1, T.drum), true);
      if (T.drum >= 0.5 && i % 4 === 2) drum(next, 0.05 * T.drum, false);
      // 旋律：前兩小節想一句，後兩小節重複，聽起來才像一首歌
      if (bar % 4 === 0 && i === 0) motif = [];
      if (bar % 4 < 2) {
        const go = [0, 2, 3, 4, 6].includes(i) && Math.random() < T.flute;
        if (go) at = Math.max(0, Math.min(T.scale.length - 1, at + [-2, -1, -1, 1, 1, 2][Math.floor(Math.random() * 6)]));
        motif.push(go ? T.scale[at] : null);
      }
      const m = motif[((bar % 2) * 8 + i) % 16];
      if (m) flute(m, next, T.beat * (i === 6 ? 2.1 : 1.6));
      next += T.beat;
      step++;
    }
  }, 500);
}

let zh;
function pickVoice() { zh = speechSynthesis.getVoices().filter((v) => /^zh|cmn/i.test(v.lang)).sort((a, b) => /TW|Hant/i.test(b.lang) - /TW|Hant/i.test(a.lang))[0]; }
if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.addEventListener?.('voiceschanged', pickVoice); }
export function speak(text) {
  if (!pref.voice || talking || !('speechSynthesis' in window) || !text) return;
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
  if (k === 'music') level();
  if (k === 'voice' && !v) globalThis.speechSynthesis?.cancel();
}
