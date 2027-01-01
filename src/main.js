import qrcode from 'qrcode-generator';
import { World, PLACES } from './world.js';
import { AVATARS, CAST } from './cast.js';
import { Session } from './session.js';
import { Calls } from './rtc.js';
import { oneWindow } from './gate.js';
import { clip } from './clip.js';
import { Night } from './night.js';
import { randomId } from './net.js';
import { isGood, EVIL_COUNT, MIN_PLAYERS, MAX_PLAYERS, buildRoles, failsNeeded, TEAM_SIZE } from './engine.js';
import { icon } from './icons.js';
import { ROLE, PLACE, GUIDE, PRIVATE } from './text.js';
import { sfx, speak, unlock, setMusic, sound, setPref, setTalking, audio } from './sound.js';
import './style.css';

const $ = (id) => document.getElementById(id);
const ui = $('ui');
const tagBox = $('tags');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const local = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 無痕模式 */ } },
};
const img = (n, c = '') => `<img src="img/${n}.webp" alt="" class="${c}" draggable="false">`;
const btn = (act, inner, c = '', label = '', extra = '') => `<button data-act="${act}" class="${c}" ${label ? `aria-label="${label}"` : ''} ${extra}>${inner}</button>`;

const world = new World($('world'));
const me = local.get('avl-me', { name: '', avatar: Math.floor(Math.random() * 10) });
let room = new URLSearchParams(location.hash.slice(1)).get('r');
if (room && !/^\d{4}$/.test(room)) room = null;
let session = null;
let calls = null;
let S = null; // 房主送來的最新狀態
let V = null; // S.view
let marks = {}; // 我自己偷偷貼的標記
let streams = new Map();
let roleOpen = false;
let shown = { step: -1, phase: null, round: -1 };
let resultStage = null; // 任務揭曉進行到第幾張
let online = false;

// 會洩漏身分的旁白只在自己練習時唸；大家坐在一起時，每支手機都說一樣的話
const secret = (mine, all) => speak(session.solo ? mine : all);
const win = oneWindow('avl-window', () => syncTags(true));
const hearing = () => sound.friends && win.active;
const refreshCalls = () => calls?.roster(S.players.filter((x) => !x.bot && x.on).map((x) => x.id));
const P = (id) => S.players.find((p) => p.id === id) ?? { id, name: '村民', avatar: 0 };
const myId = () => session?.id;
const amHost = () => !!session?.host;
const playing = () => V?.order.includes(myId());
const act = (a) => session.act(V ? { ...a, step: V.step } : a);
const face = (id, c = '') => `<span class="face ${c}" style="--c:${AVATARS[P(id).avatar].color}">${img('a' + P(id).avatar)}</span>`;

// ---------- 首頁 ----------

function home() {
  const joining = !!room;
  ui.className = 'home';
  ui.innerHTML = `
    <h1 class="logo"><span>阿</span><span>瓦</span><span>隆</span></h1>
    <div class="picker">
      ${btn('avatar', icon.left, 'round', '上一個', 'data-d="-1"')}
      <div class="hero" style="--c:${AVATARS[me.avatar].color}">${img('a' + me.avatar)}</div>
      ${btn('avatar', icon.right, 'round', '下一個', 'data-d="1"')}
    </div>
    <input id="name" maxlength="24" placeholder="你的名字" aria-label="你的名字" value="${esc(me.name)}" autocomplete="off" enterkeyhint="done">
    ${joining ? btn('enter', `${icon.play}<b>進村</b>`, 'big go') : `
      ${btn('create', `${icon.house}<b>開房間</b>`, 'big go')}
      <input id="code" inputmode="numeric" maxlength="4" placeholder="輸入 4 位數房號" aria-label="4 位數房號" autocomplete="off">
      ${btn('solo', `${icon.robot}<b>自己練習</b>`, 'big calm')}`}
    <div class="corner">${btn('guide', icon.help, 'round', '怎麼玩')}</div>`;
}

async function enter(asHost, solo = false) {
  me.name = clip($('name').value, 8) || '村民';
  local.set('avl-me', me);
  ui.innerHTML = `<div class="waiting">${img('a' + me.avatar, 'bob')}<b>進村中</b></div>`;
  room ??= solo ? randomId(8) : await Session.freeCode();
  history.replaceState(null, '', solo ? location.pathname + location.search : `#r=${room}`);
  session = new Session({ code: room, asHost, id: randomId(8), name: me.name, avatar: me.avatar });
  session.solo = solo;
  session.onStatus = (ok) => {
    const stop = { full: '房間滿了', kicked: '房主請你離開了', moved: '在別的分頁打開了' }[ok];
    if (stop) { night.end(); session.over = true; document.body.classList.remove('nohost', 'offline'); paint(`<div class="waiting">${img('a' + me.avatar)}<b>${stop}</b></div>`); if (ok !== 'full') { calls?.close(); S = V = null; tagBox.replaceChildren(); tags.clear(); } return; }
    online = ok;
    document.body.classList.toggle('offline', !ok && !session.solo);
  };
  session.onState = onState;
  session.onBugs = (from, n) => { if (Number.isInteger(n) && n > 0 && S?.players.some((p) => p.id === from)) caught += Math.min(n, 99); };
  session.onChat = (from, x) => heard(from, x);
  session.onEmote = (from, m) => showEmote(from, m.e, m.to);
  session.onSignal = (from, d) => calls?.signalIn(from, d);
  await session.open();
  calls = new Calls({
    me: session.id,
    signal: (to, d) => session.signal(to, d),
    onStream: (id, s) => { if (s) streams.set(id, s); else streams.delete(id); syncTags(true); },
    audio,
    hearing,
    active: () => win.active,
    onLost: () => { toast('麥克風或鏡頭停了，再按一次就好'); setTalking(!!calls.mic); syncTags(true); render(); },
  });
  if (!asHost && !solo && !session.host) setInterval(() => document.body.classList.toggle('nohost', !!S && !session.over && Date.now() - session.lastState > 13000), 2000);
  if (S) { refreshCalls(); render(); }
  keepAwake();
  if (solo) for (let i = 0; i < 4; i++) act({ type: 'bot' });
  setTimeout(() => { if (!S && !amHost()) ui.innerHTML = `<div class="waiting">${img('a' + me.avatar, 'bob')}<b>等房主開門</b><small>房號 ${room}，請房主打開遊戲</small>${btn('back', `${icon.left}<b>回首頁</b>`, 'pill')}</div>`; }, 9000);
}

let lock;
async function keepAwake() {
  try { lock = await navigator.wakeLock?.request('screen'); } catch { /* 不支援就算了 */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && session && lock?.released !== false) keepAwake(); });

// ---------- 狀態更新 ----------

let lastJson = '';
function onState(p) {
  S = p;
  V = p.view;
  const key = JSON.stringify({ ...p, ack: 0, rev: 0 });
  if (key === lastJson) return;
  lastJson = key;
  if (V && S.round !== shown.round) { marks = {}; roleOpen = false; }
  const seats = V ? V.order.map((id) => ({ id, avatar: P(id).avatar })) : S.players.map((x) => ({ id: x.id, avatar: x.avatar }));
  const sig = JSON.stringify(seats);
  if (sig !== onState.sig) { onState.sig = sig; world.ready = world.setPlayers(seats, seats.some((x) => x.id === myId()) ? myId() : seats[0]?.id); }
  refreshCalls();
  if (V && was && V.step === was.step && S.round === shown.round) follow(was);
  was = V;
  const fresh = !V || V.step !== shown.step || S.round !== shown.round;
  const prev = shown;
  shown = { step: V?.step ?? -1, phase: V?.phase ?? 'lobby', round: S.round, board: !fresh && prev.board, told: !fresh && prev.told };
  if (fresh && prev.phase !== null && !V && prev.phase !== 'lobby') { world.endFinale(); onState.sig = ''; lastJson = ''; return onState(p); }
  render();
  if (fresh && !sheet.querySelector('.guide, .menu') && !$('line')?.value) close();
  if (!V && amHost() && sheet.querySelector('.setup')) setupSheet(); // 有人進出，人數變了
  if (fresh) stage(prev);
  world.setChosen(V && ['team', 'vote', 'voteResult', 'quest'].includes(V.phase) ? V.team : []);
}

let was = null;
/** 同一階段裡的小變化：隊長選了誰、誰出了牌。只用大家本來就看得到的資訊。 */
function follow(old) {
  if (V.phase === 'team') for (const id of V.team) if (!old.team.includes(id)) { world.show.choose(V.leader, id); sfx('plink'); }
  if (V.phase === 'night') for (const id of (V.winks ?? []).slice(old.winks?.length ?? 0)) { world.show.comet(world.show.spot(id, 1.1), world.show.spot(myId(), 1.1), '#ff6b8b', { sec: 0.8 }); world.emote(id, 'Cheer'); sfx('pop'); }
  if (V.phase === 'quest') for (const id of V.carded) if (!old.carded.includes(id)) { world.show.offer(id, V.quest); sfx('whoosh'); }
}
/** 動漫速度線。 */
function rush(bad) {
  if (world.calm) return;
  const el = $('lines');
  el.className = '';
  void el.offsetWidth;
  el.className = `on ${bad ? 'bad' : ''}`;
}
let titleTimer;
function chapter(i) {
  const el = $('title');
  el.innerHTML = `<div class="band"></div><div class="in">${img('p-' + PLACES[i].key)}<b>${PLACE[PLACES[i].key]}</b><small>${icon.shield}${V.sizes[i]}</small></div>`;
  el.className = 'on';
  sfx('whoosh');
  clearTimeout(titleTimer);
  titleTimer = setTimeout(() => { el.className = ''; el.innerHTML = ''; }, 2350);
}
/** 天黑請閉眼。抓到的螢火蟲只公布大家的總數，不會透露誰在忙別的事。 */
let caught = 0;
let nightEyes = null; // 輪到我睜眼時是哪一段
const night = new Night({
  el: $('night'), icon, world, sfx, speak,
  onTurn: (who, mine) => {
    nightEyes = mine;
    if (mine) { world.sleep(false, Object.keys(V.sees)); sfx('sun'); }
    if (who === 'dawn') {
      caught += night.count;
      if (night.count) session.bugs(night.count);
      world.sleep(false);
      world.setMood({ night: 0 });
      sfx('rooster');
      setTimeout(() => { if (V?.phase !== 'night') return; world.fireflies(caught); if (caught) toast(`大家抓到 ${caught} 隻螢火蟲！`); }, 1100);
    }
    render();
  },
});
function nightTap(id) {
  if (!nightEyes || !V.sees[id]) return;
  const kind = V.sees[id];
  if (nightEyes === 'evil') {
    act({ type: 'wink', id });
    world.show.comet(world.show.spot(myId(), 1.1), world.show.spot(id, 1.1), '#ff6b8b', { sec: 0.8 });
    world.emote(myId(), 'Cheer');
  } else {
    marks[id] = kind === 'magic' ? 'merlin' : 'moon';
    world.show.wave(world.show.spot(id, 0.13), kind === 'magic' ? '#b25cff' : '#ff3b4e', 1.3);
  }
  sfx('pop');
  render();
}
const DUSK = [0, 0, 0.35, 0.75, 1];

/** 換階段時的鏡頭、動畫與旁白。 */
async function stage(prev) {
  const token = (stage.token = {});
  const same = () => stage.token === token;
  const fails = V?.results.filter((r) => !r.success).length ?? 0;
  const evil = fails * 0.24;
  world.lazy = ['team', 'vote', 'lobby', 'reveal'].includes(V?.phase ?? 'lobby');
  resultStage = null;
  if (V?.phase !== 'night' && night.on) { night.end(); world.sleep(false); }
  world.setMood({ dusk: V ? DUSK[V.quest] : 0 });
  setMusic(!V ? 'day' : { reveal: 'night', night: 'night', lady: 'night', ladyResult: 'night', vote: 'tense', voteResult: 'tense', quest: 'tense', questResult: 'tense', finale: 'duel', end: 'duel' }[V.phase] ?? (fails === 2 ? 'tense' : 'day'));
  if (!V) {
    world.setShot('table'); world.setMood({ night: 0, evil: 0 }); world.setResults([]); world.setAuras({}); world.comeHome();
    return;
  }
  if (prev.phase === null) { // 重新整理或中途加入：先等人物載好
    await world.ready;
    if (!same()) return;
    world.setShot('table');
    world.setMood({ night: 0, evil });
  }
  if (V.phase !== 'questResult') world.setResults(V.results.map((r) => r.success), prev.phase === null);
  const mine = playing();
  const boss = V.order[0] && V.leader === myId();
  switch (V.phase) {
    case 'reveal':
      world.endFinale();
      world.setMood({ night: 1, evil: 0 });
      world.setShot('sky');
      sfx('start');
      setTimeout(() => sfx('night'), 900);
      speak('天黑了。看看你是誰！');
      roleOpen = false;
      await wait(prev.phase === null ? 300 : 3000);
      if (!same()) return;
      world.setShot('table');
      if (mine) { roleOpen = true; sfx('flip'); secret(ROLE[V.role].say, PRIVATE.role); }
      render();
      break;
    case 'night':
      roleOpen = false;
      caught = 0;
      world.setShot('table');
      world.setMood({ night: 1, evil: 0 });
      world.sleep(true);
      night.run(mine ? V.role : null, V.roleSet, same);
      break;
    case 'team': {
      const back = prev.phase === 'questResult' || prev.phase === 'ladyResult' || prev.phase === 'night' || prev.phase === null;
      world.setMood({ night: 0, evil });
      world.setShot('table');
      world.comeHome();
      if (back || prev.phase === 'reveal' || prev.phase === 'voteResult') sfx('horn');
      const last = V.history.at(-1)?.leader;
      const first = back || prev.phase === 'reveal';
      if (first) { chapter(V.quest); await wait(1500); if (!same()) return; }
      world.show.crown(last, V.leader);
      world.emote(V.leader, 'Cheer');
      speak(boss ? `你是隊長！選 ${V.teamSize} 個人去${PLACE[PLACES[V.quest].key]}。` : `${P(V.leader).name}是隊長，正在選人。`);
      break;
    }
    case 'vote': speak('你同意這一隊嗎？'); sfx('vote'); break;
    case 'voteResult': {
      const ok = V.history.at(-1).approved;
      sfx('flip');
      if (prev.phase !== null) await world.show.votes(V.votes, ok, () => sfx('plink'), same);
      if (!same()) return;
      shown.told = true;
      render();
      sfx(ok ? 'yes' : 'zap');
      for (const id of V.order) world.emote(id, ok ? 'Cheer' : 'Hit_A');
      speak(ok ? '通過！出發！' : V.rejects === 4 ? '五次都沒通過，壞人贏了！' : '沒有通過，換下一位隊長。');
      break;
    }
    case 'quest':
      if (prev.phase === null) world.setShot(V.quest);
      else { world.setShot({ follow: V.quest }); setTimeout(() => { if (same()) world.setShot(V.quest); }, 2100); }
      world.travel(V.team, V.quest);
      sfx('walk');
      speak(V.team.includes(myId()) ? '選一張牌！' : `他們去${PLACE[PLACES[V.quest].key]}了！`);
      break;
    case 'questResult': {
      const r = V.results.at(-1);
      const at = V.results.length - 1;
      world.setShot(at);
      if (prev.phase === null) { world.setResults(V.results.map((x) => x.success)); return; }
      world.setResults(V.results.slice(0, -1).map((x) => x.success));
      const cards = [...Array(r.team.length - r.fails).fill(true), ...Array(r.fails).fill(false)];
      resultStage = { cards, open: 0 };
      render();
      await wait(1100);
      for (let i = 0; i < cards.length; i++) {
        if (!same()) return;
        resultStage.open = i + 1;
        sfx(cards[i] ? 'sun' : 'moon');
        world.show.card(at, cards[i]);
        render();
        await wait(cards[i + 1] === false ? 1150 : 850);
      }
      if (!same()) return;
      resultStage.done = true;
      render();
      rush(!r.success);
      if (r.success) {
        speak('任務成功！');
        sfx('win');
        r.team.forEach((id) => world.emote(id, 'Cheer', {}));
        world.triumph(at).then(() => sfx('boom'));
        await wait(300);
      } else {
        speak('糟糕！有壞人搗蛋！');
        world.setShot({ wide: at });
        world.setMood({ evil: Math.max(0.6, evil) });
        sfx('roar');
        world.disaster(at);
        await wait(1900);
        if (same()) { sfx('roar'); r.team.forEach((id) => world.emote(id, 'Hit_A')); }
      }
      if (same()) world.setResults(V.results.map((x) => x.success));
      break;
    }
    case 'lady':
      world.setShot('table'); world.comeHome(); world.setMood({ night: 0.5, evil });
      sfx('water');
      speak(V.lady.holder === myId() ? '湖中女神來了！你想查誰？' : '湖中女神來了！');
      break;
    case 'ladyResult':
      world.show.lady(V.lady.target);
      sfx('water');
      if (V.ladySaw) { sfx(session.solo ? (V.ladySaw.good ? 'sun' : 'moon') : 'flip'); secret(V.ladySaw.good ? '他是好人。' : '他是壞人！', PRIVATE.lady); }
      break;
    case 'finale': {
      world.setShot('table'); world.comeHome();
      world.setMood({ night: 0.75, evil: V.reason === 'quests-good' ? 0.25 : 0.9 });
      sfx('roar');
      if (V.role === 'assassin' && V.reason === 'quests-good') secret('刺客！誰是梅林？', PRIVATE.last);
      else if (V.role && isGood(V.role)) secret('誰是刺客？猜猜看！', PRIVATE.last);
      else secret('刺客正在找梅林。', PRIVATE.last);
      break;
    }
    case 'end': {
      const good = V.winner === 'good';
      world.setShot('table');
      world.setMood({ night: 0.75, evil: 0.3 });
      if (V.kill && prev.phase !== null) { // 刺客出手，全場最緊張的一刻
        await wait(500);
        if (!same()) return;
        const hit = V.roles[V.kill] === 'merlin';
        setTimeout(() => same() && sfx('whoosh'), 1300);
        setTimeout(() => { if (same()) { sfx(hit ? 'zap' : 'clang'); rush(hit); } }, 2330);
        await world.show.strike(V.boss, V.kill, hit, same);
        if (!same()) return;
        world.setShot('table');
        world.fallen(hit ? V.kill : null);
        await wait(500);
      }
      await world.unmask(V.roles).catch(console.error);
      if (!same()) return;
      shown.told = true;
      setMusic(good ? 'joy' : 'duel');
      world.setMood(good ? { night: 0, evil: 0, dusk: 0 } : { night: 0.35, evil: 1 });
      render();
      rush(!good);
      for (const id of V.order) if (id !== V.kill || V.reason !== 'merlin-found') world.emote(id, isGood(V.roles[id]) === good ? 'Cheer' : 'Hit_A', isGood(V.roles[id]) === good ? {} : { once: true });
      sfx(good ? 'win' : 'roar');
      if (!good) setTimeout(() => sfx('lose'), 1300);
      speak({ 'merlin-found': '刺客找到梅林了！壞人贏了！', 'merlin-safe': '梅林安全了！好人贏了！', 'last-hope': '大家找到刺客了！好人反敗為勝！' }[V.reason] ?? '壞人贏了！');
      world.setShot('sky');
      world.finale(good);
      await wait(3600);
      if (!same()) return;
      shown.board = true;
      sfx('star');
      render();
      break;
    }
    default:
  }
}

function auras() {
  const out = {};
  for (const [id, k] of Object.entries(V?.sees ?? {})) out[id] = k === 'evil' ? '#ff3b4e' : '#b25cff';
  return out;
}

// ---------- 畫面 ----------

function render() {
  if (!S) return;
  if (V) game(); else lobby();
  world.setAuras(V && playing() && (roleOpen ? !(V.options.night && ['reveal', 'night'].includes(V.phase)) : V.phase === 'night' && nightEyes) && V.phase !== 'end' ? auras() : {});
  syncTags();
}

const mediaButtons = () => `<div class="media">
    ${btn('mic', calls?.mic ? icon.mic : icon.micOff, `round ${calls?.mic ? 'on' : ''}`, '麥克風')}
    ${btn('cam', calls?.cam ? icon.cam : icon.camOff, `round ${calls?.cam ? 'on' : ''}`, '鏡頭')}
    ${btn('emotes', icon.chat, 'round', '說話')}
  </div>`;
const menuButton = () => `<div class="corner">${btn('menu', icon.menu, 'round', '選單')}</div>`;

/** 內容沒變就不重畫，動畫才不會一直重播，也比較省電。 */
function paint(html) {
  if (paint.last === html && ui.firstElementChild) return;
  paint.last = html;
  ui.innerHTML = html;
}

function lobby() {
  const n = S.players.length;
  const need = Math.max(0, MIN_PLAYERS - n);
  ui.className = 'lobby';
  paint(`
    ${session.solo ? '' : btn('invite', `${icon.share}<b>邀請朋友</b>`, 'pill invite')}
    ${menuButton()}
    <div class="dock">
      ${mediaButtons()}
      ${amHost() ? `
        <div class="count"><b>${n}</b>人${need ? `<span>＋${need}${icon.robot}</span>` : ''}</div>
        <div class="row">
          ${btn('bot', `${icon.robot}<i>＋</i>`, 'round lg', '加入電腦玩家', n >= MAX_PLAYERS ? 'disabled' : '')}
          ${btn('start', `${icon.play}<b>開始</b>`, 'big go')}
          ${btn('setup', icon.gear, 'round lg', '角色設定')}
        </div>` : `
        <div class="count"><b>${n}</b>人</div>
        <div class="hint">${img('a' + P(S.host).avatar, 'mini')} 等房主開始</div>`}
    </div>`);
}

function track() {
  const n = V.order.length;
  const cur = V.phase === 'questResult' ? V.results.length - 1 : V.quest;
  const hideLast = V.phase === 'questResult' && !resultStage?.done && resultStage;
  return `<div class="track">${PLACES.map((p, i) => {
    const r = hideLast && i === V.results.length - 1 ? null : V.results[i];
    return `<button data-act="log" data-i="${i}" class="stop ${i === cur && V.phase !== 'end' ? 'now' : ''} ${r ? (r.success ? 'ok' : 'bad') : ''}" aria-label="${PLACE[p.key]}，${V.sizes[i]} 人">
      ${img('p-' + p.key)}${r ? `<em>${r.success ? icon.sun : icon.moon}</em>` : `<em class="n">${V.sizes[i]}</em>`}${failsNeeded(n, i) === 2 && !r ? `<u>${icon.moon}${icon.moon}</u>` : ''}</button>`;
  }).join('')}</div>
  <div class="storms" role="img" aria-label="連續否決 ${V.rejects} 次">${Array.from({ length: 5 }, (_, i) => `<i class="${i < V.rejects + (V.phase === 'voteResult' && !V.history.at(-1).approved ? 1 : 0) ? 'on' : ''}">${icon.storm}</i>`).join('')}</div>`;
}

const slots = () => `<div class="slots">${Array.from({ length: V.teamSize }, (_, i) => (V.team[i] ? face(V.team[i], 'in') : '<span class="face empty"></span>')).join('')}</div>`;
const pending = (ids) => {
  const left = V.order.filter((id) => !ids.includes(id));
  return `<div class="pending">${left.slice(0, 10).map((id) => face(id, 'xs')).join('')}</div>`;
};

function game() {
  ui.className = `game ph-${V.phase}`;
  const mine = playing();
  const bare = V.phase === 'end' && !shown.board;
  paint(`
    ${bare ? '' : track()}
    ${menuButton()}
    ${mine && !['end', 'night'].includes(V.phase) ? btn('role', icon.eye, 'mine', '看我的身分') : ''}
    ${V.phase === 'questResult' ? reveal() : ''}
    ${V.phase === 'end' ? (shown.board ? board() : shown.told ? banner() : '') : ''}
    <div class="dock">${mediaButtons()}${V.phase === 'end' ? '' : panel(mine)}</div>
    ${roleOpen && mine ? roleCard() : ''}`);
  flips();
}

function panel(mine) {
  const id = myId();
  switch (V.phase) {
    case 'reveal':
      return V.ready.includes(id) || !mine ? `<div class="hint">${icon.zzz} 等大家看完</div>${pending(V.ready)}` : '';
    case 'team': {
      const lead = V.leader === id;
      const full = V.team.length === V.teamSize;
      return `${slots()}${lead
        ? btn('propose', `${icon.check}<b>${full ? '就這一隊' : `點人物選 ${V.teamSize} 位`}</b>`, `big go ${full ? '' : 'soft'}`, '', full ? '' : 'disabled')
        : `<div class="hint">${icon.crown} ${esc(P(V.leader).name)} 選人中</div>`}`;
    }
    case 'vote':
      if (!mine || V.myVote !== null) return `${slots()}<div class="hint">${V.myVote === null ? '' : V.myVote ? icon.yes : icon.no} 等大家投票</div>${pending(V.voted)}`;
      return `${slots()}<div class="row two">${btn('vote', `${icon.yes}<b>贊成</b>`, 'card yes', '', 'data-v="1"')}${btn('vote', `${icon.no}<b>反對</b>`, 'card no', '', 'data-v=""')}</div>`;
    case 'voteResult': {
      if (!shown.told) return slots();
      const h = V.history.at(-1);
      const y = Object.values(h.votes).filter(Boolean).length;
      return `<div class="verdict ${h.approved ? 'ok' : 'bad'}"><span>${icon.yes}<b>${y}</b></span><strong>${h.approved ? '通過' : '不通過'}</strong><span><b>${V.order.length - y}</b>${icon.no}</span></div>`;
    }
    case 'quest':
      if (!V.team.includes(id) || V.myCard !== null) return `<div class="hint">${icon.zzz} 等隊員出牌</div><div class="pending">${V.team.filter((x) => !V.carded.includes(x)).map((x) => face(x, 'xs')).join('')}</div>`;
      return `<div class="row two">${btn('card', `${icon.sun}<b>成功</b>`, 'card sun', '', 'data-v="1"')}${isGood(V.role)
        ? `<div class="card moon locked" aria-label="好人不能出失敗">${icon.moon}<b>失敗</b><i>${icon.lock}</i></div>`
        : btn('card', `${icon.moon}<b>失敗</b>`, 'card moon', '', 'data-v=""')}</div>`;
    case 'lady':
      return V.lady.holder === id ? ask(icon.lady, '你想查誰？') : `<div class="hint">${icon.lady} ${esc(P(V.lady.holder).name)} 問湖中女神</div>`;
    case 'ladyResult':
      return V.ladySaw ? `<div class="verdict ${V.ladySaw.good ? 'ok' : 'bad'}">${face(V.ladySaw.id)}<strong>${V.ladySaw.good ? '好人' : '壞人'}</strong>${V.ladySaw.good ? icon.sun : icon.moon}</div>`
        : `<div class="hint">${icon.lady}${face(V.lady.target, 'xs')} 被查過了</div>`;
    case 'finale':
      if (V.role === 'assassin' && V.reason === 'quests-good' && !V.killed) return ask(img('f-merlin', 'who'), '誰是梅林？');
      if (V.role && isGood(V.role) && !V.myGuess) return ask(img('f-assassin', 'who'), '誰是刺客？');
      return `<div class="hint">${V.reason === 'quests-good' && !V.killed ? `${img('f-assassin', 'mini')} 刺客正在找梅林` : '大家猜刺客中'}</div>`;
    default: return '';
  }
}
const ask = (pic, text) => `<div class="ask">${pic}<b>${text}</b><small>點一個人物</small></div>`;

function reveal() {
  if (!resultStage) return '';
  return `<div class="flips">${resultStage.cards.map((ok) => `<div class="flip ${ok ? 'sun' : 'moon'}"><span></span><span>${ok ? icon.sun : icon.moon}</span></div>`).join('')}</div>
    ${resultStage.done ? `<div class="big-word ${V.results.at(-1).success ? 'ok' : 'bad'}">${V.results.at(-1).success ? '成功' : '失敗'}</div>` : ''}`;
}
/** 只切換樣式，翻牌動畫才會順。 */
function flips() {
  if (!resultStage) return;
  const box = ui.querySelector('.flips');
  box?.classList.toggle('dealt', resultStage.open > 0);
  box?.querySelectorAll('.flip').forEach((el, i) => {
    el.classList.toggle('open', i < resultStage.open);
    el.classList.toggle('just', i === resultStage.open - 1 && !resultStage.done);
  });
}

function roleCard() {
  const r = V.role;
  const good = isGood(r);
  const seen = V.options.night && V.phase === 'reveal' ? [] : Object.entries(V.sees);
  return `<div class="veil" data-act="ready"><div class="role ${good ? 'good' : 'evil'}">
    <div class="art">${img('r-' + r)}</div>
    <h2>${ROLE[r].name}${btn('tell', icon.voice, 'tell', '唸給我聽')}</h2>
    <p>${good ? icon.sun : icon.moon}${ROLE[r].tip}</p>
    ${seen.length ? `<div class="seen">${seen.map(([id, k]) => `<span class="${k}">${face(id)}<small>${esc(P(id).name)}</small></span>`).join('')}</div>` : ''}
    ${btn('ready', `${icon.check}<b>${V.phase === 'reveal' && !V.ready.includes(myId()) ? '記住了' : '蓋起來'}</b>`, 'big go')}
  </div></div>`;
}

const banner = () => `<div class="big-word ${V.winner === 'good' ? 'ok' : 'bad'}">${V.winner === 'good' ? '好人贏了' : '壞人贏了'}</div>`;

function board() {
  const good = V.winner === 'good';
  const cell = (id) => {
    const r = V.roles[id];
    const hit = V.guesses[id] === V.boss;
    return `<li class="${isGood(r) ? 'good' : 'evil'} ${V.kill === id ? 'hit' : ''}">
      ${img('f-' + r)}${face(id, 'xs')}<b>${ROLE[r].name}</b><small>${esc(P(id).name)}</small>
      <span class="stars">${icon.star}${S.stars[id] ?? 0}${hit ? `<i title="猜中刺客">${icon.target}</i>` : ''}</span></li>`;
  };
  const ids = [...V.order].sort((a, b) => isGood(V.roles[b]) - isGood(V.roles[a]));
  const my = playing() ? (V.role && isGood(V.role) === good) : null;
  const why = { 'merlin-found': `刺客猜中梅林`, 'merlin-safe': '刺客沒猜中梅林', 'quests-evil': '三個任務失敗', rejects: '連續五次不通過', 'last-hope': '大家抓到刺客' }[V.reason];
  return `<div class="board ${good ? 'good' : 'evil'}"><h2>${good ? icon.sun : icon.moon}${good ? '好人贏了' : '壞人贏了'}</h2>
    <p>${why}${my === null ? '' : my ? '，你贏了！' : ''}</p>
    <ul class="n${ids.length}">${ids.map(cell).join('')}</ul>
    ${amHost() ? btn('again', `${icon.play}<b>再玩一次</b>`, 'big go') : `<div class="hint">${img('a' + P(S.host).avatar, 'mini')} 等房主再開一局</div>`}</div>`;
}

// ---------- 名牌（跟著 3D 人物走） ----------

const tags = new Map();
const extra = new Map();
function syncTags(mediaChanged) {
  if (!S) return;
  const ids = V ? V.order : S.players.map((p) => p.id);
  for (const [id, t] of tags) if (!ids.includes(id)) { t.el.remove(); tags.delete(id); }
  const h = V?.phase === 'voteResult' ? V.votes : null;
  for (const id of ids) {
    const p = P(id);
    let t = tags.get(id);
    if (!t) {
      const el = document.createElement('button');
      el.className = 'tag';
      el.dataset.id = id;
      el.innerHTML = '<span class="talk"></span><video playsinline autoplay></video><span class="vote"></span><span class="nm"></span><span class="mark"></span>';
      tagBox.append(el);
      t = { el, video: el.querySelector('video'), html: '' };
      tags.set(id, t);
    }
    t.el.style.setProperty('--c', AVATARS[p.avatar].color);
    const lead = V && V.leader === id && !['lobby', 'end', 'finale', 'reveal'].includes(V.phase);
    const lady = V?.lady?.holder === id && V.phase !== 'end';
    const done = V && ((V.phase === 'vote' && V.voted.includes(id)) || (V.phase === 'quest' && V.carded.includes(id)) || (V.phase === 'reveal' && V.ready.includes(id)) || (V.phase === 'finale' && V.guessed.includes(id)));
    const nm = `${lead ? `<i class="crown">${icon.crown}</i>` : ''}${lady ? `<i>${icon.lady}</i>` : ''}${p.bot ? `<i>${icon.robot}</i>` : ''}<b>${esc(p.name)}</b>${done ? `<i class="ok">${icon.check}</i>` : ''}${!V && amHost() && id !== myId() ? '<i class="kick">✕</i>' : ''}`;
    const mark = V && V.phase !== 'end' && marks[id] ? markPic(marks[id]) : '';
    const vote = h && id in h ? icon[h[id] ? 'yes' : 'no'] : '';
    const html = nm + mark + vote;
    if (html !== t.html) {
      t.html = html;
      t.el.querySelector('.nm').innerHTML = nm;
      t.el.querySelector('.mark').innerHTML = mark;
      t.el.querySelector('.vote').innerHTML = vote;
    }
    t.el.classList.toggle('off', !p.on);
    t.el.classList.toggle('me', id === myId());
    t.el.classList.toggle('pickable', canPick(id) || (V?.phase === 'night' && !!nightEyes && id in V.sees));
    t.el.setAttribute('aria-label', p.name);
    if (mediaChanged || !t.media) {
      t.media = true;
      const s = id === myId() ? calls?.local : streams.get(id);
      const live = s?.getVideoTracks().some((x) => x.readyState === 'live' && !x.muted);
      t.el.classList.toggle('live', !!live);
      t.video.muted = id === myId() || !hearing();
      if (s && t.video.srcObject !== s) t.video.srcObject = s;
      if (!s) t.video.srcObject = null;
      if (s) t.video.play().catch(() => {});
      measure(t);
    }
  }
  for (const [id, a] of extra) if (ids.includes(id) || !streams.has(id)) { a.srcObject = null; extra.delete(id); }
  for (const [id, s] of streams) { // 旁觀的朋友沒有座位，還是要聽得到聲音
    if (ids.includes(id)) continue;
    const a = extra.get(id) ?? extra.set(id, new Audio()).get(id);
    a.muted = !hearing();
    if (a.srcObject !== s) { a.srcObject = s; a.play().catch(() => {}); }
  }
}
/** 有視訊或泡泡的名牌比較大，要整個留在畫面裡。 */
function measure(t) {
  const big = t.el.classList.contains('live') || t.talking;
  t.tall = big ? t.el.offsetHeight + 4 : 0;
  t.half = t.talking ? Math.max(34, t.el.offsetWidth / 2 + 4) : 34;
}
const spot = {};
world.onFrame = () => {
  for (const [id, t] of tags) {
    const ok = world.headAt(id, spot) && !document.body.classList.contains('board-open');
    const vis = ok && spot.x > -40 && spot.x < world.w + 40 && spot.y > 0 && spot.y < world.h;
    if (vis) {
      const x = Math.min(world.w - (t.half ?? 34), Math.max(t.half ?? 34, spot.x)).toFixed(1);
      const tr = `translate(${x}px,${Math.max(spot.y, t.tall ?? 0).toFixed(1)}px) translate(-50%,-100%)`;
      if (tr !== t.tr) { t.tr = tr; t.el.style.transform = tr; t.el.style.zIndex = Math.round(1000 - spot.z * 900); }
    }
    if (vis !== t.vis) { t.vis = vis; t.el.style.visibility = vis ? 'visible' : 'hidden'; }
  }
};

function canPick(id) {
  if (!V || !playing()) return false;
  const m = myId();
  if (V.phase === 'team') return V.leader === m && (V.team.includes(id) || V.team.length < V.teamSize);
  if (V.phase === 'lady') return V.lady.holder === m && id !== m && !V.lady.past.includes(id);
  if (V.phase === 'finale') return id !== m && ((V.role === 'assassin' && V.reason === 'quests-good' && !V.killed) || (isGood(V.role) && !V.myGuess));
  return false;
}

function tapPlayer(id) {
  if (!S || !id) return;
  if (!V) {
    if (id === myId()) return wardrobe();
    if (!amHost()) return;
    sfx('pop');
    if (P(id).bot) act({ type: 'kick', id }); else confirmPick(id, '請他離開？', () => act({ type: 'kick', id }));
    return;
  }
  if (V.phase === 'end') return;
  if (V.phase === 'night') return nightTap(id);
  if (canPick(id)) {
    if (V.phase === 'team') { sfx('pop'); return act({ type: 'pick', id }); }
    const kill = V.phase === 'finale' && V.role === 'assassin';
    return confirmPick(id, V.phase === 'lady' ? '查這個人？' : kill ? '他是梅林？' : '他是刺客？', () => act({ type: V.phase === 'lady' ? 'lady' : kill ? 'kill' : 'guess', id }));
  }
  if (id !== myId()) markSheet(id); else if (playing()) { roleOpen = true; render(); }
}

// ---------- 彈出選單 ----------

const sheet = $('sheet');
function open(html, cls = '') { sheet.className = cls; sheet.innerHTML = `<div class="paper">${btn('close', icon.close, 'round x', '關閉')}${html}</div>`; sheet.hidden = false; }
function close() { sheet.hidden = true; sheet.innerHTML = ''; }

function confirmPick(id, text, yes) {
  open(`<div class="center">${face(id, 'xl')}<h2>${esc(P(id).name)}</h2><p>${text}</p><div class="row">${btn('sure', `${icon.check}<b>對！</b>`, 'big go')}</div></div>`);
  confirmPick.yes = yes;
}

function askSure(text, yes) {
  open(`<div class="center"><h2>${text}</h2><div class="row">${btn('close', `${icon.close}<b>不要</b>`, 'big calm')}${btn('sure', `${icon.check}<b>對！</b>`, 'big go')}</div></div>`);
  confirmPick.yes = yes;
}

const MARKS = ['sun', 'moon', 'merlin', 'assassin'];
const markPic = (m) => (icon[m] ? icon[m] : img('f-' + m));
function markSheet(id) {
  open(`<div class="center">${face(id, 'xl')}<h2>${esc(P(id).name)}</h2><p>我猜他是…（只有你看得到）</p>
    <div class="row marks">${MARKS.map((m) => btn('mark', markPic(m), `chip ${marks[id] === m ? 'on' : ''}`, { sun: '好人', moon: '壞人', merlin: '梅林', assassin: '刺客' }[m], `data-m="${m}" data-id="${esc(id)}"`)).join('')}</div>
    <p>對他說</p><div class="row marks">${['heart', 'think', 'angry'].map((e) => btn('emote', icon[e], 'chip', { heart: '我相信你', think: '嗯…', angry: '你是壞人' }[e], `data-e="${e}" data-to="${esc(id)}"`)).join('')}</div></div>`);
}

function wardrobe() {
  const used = new Set(S.players.filter((p) => p.id !== myId()).map((p) => p.avatar));
  open(`<div class="grid">${AVATARS.map((a, i) => btn('wear', `<span class="face" style="--c:${a.color}">${img('a' + i)}</span>`, P(myId()).avatar === i ? 'on' : '', `造型 ${i + 1}`, `data-i="${i}" ${used.has(i) ? 'disabled' : ''}`)).join('')}</div>`);
}

/** LINE 內建的瀏覽器常常不給用麥克風；這個參數會讓 LINE 改用手機的瀏覽器打開。 */
function inviteUrl() {
  const u = new URL(location.href);
  u.searchParams.set('openExternalBrowser', '1');
  return u.href;
}
function inviteSheet() {
  const url = inviteUrl();
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  open(`<div class="center"><div class="qr">${qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true })}</div><p>掃一下，或傳連結給朋友</p>${btn('copy', `${icon.share}<b>傳連結</b>`, 'big go')}</div>`);
}
async function shareLink() {
  const url = inviteUrl();
  try {
    if (navigator.share && world.mobile) return await navigator.share({ title: '阿瓦隆', text: '來玩阿瓦隆！', url });
    await navigator.clipboard.writeText(url);
    toast('連結複製好了');
  } catch (e) { if (e.name !== 'AbortError') toast(url); }
}

const OPT = [['percival', 'percival'], ['morgana', 'morgana'], ['mordred', 'mordred'], ['oberon', 'oberon']];
function setupSheet() {
  const n = Math.max(MIN_PLAYERS, S.players.length);
  const o = S.options;
  const roles = buildRoles(n, o);
  const uniq = [...new Set(roles)];
  const slotsLeft = EVIL_COUNT[n] - 1;
  const evilOn = ['morgana', 'mordred', 'oberon'].filter((r) => o[r]).length;
  open(`<div class="setup"><h2>${n} 人這樣玩</h2>
    <div class="cast">${uniq.map((r) => { const c = roles.filter((x) => x === r).length; return `<span class="${isGood(r) ? 'good' : 'evil'}">${img('f-' + r)}<b>${ROLE[r].name}</b>${c > 1 ? `<i>×${c}</i>` : ''}</span>`; }).join('')}</div>
    <div class="opts">${OPT.map(([k, r]) => btn('opt', `${img('f-' + r)}<b>${ROLE[r].name}</b><i class="sw"></i>`, `opt ${roles.includes(r) ? 'on' : ''}`, '', `data-k="${k}" aria-pressed="${roles.includes(r)}" ${!roles.includes(r) && !isGood(r) && evilOn >= slotsLeft ? 'disabled' : ''}`)).join('')}
      ${btn('opt', `${icon.lady}<b>湖中女神</b><i class="sw"></i>`, `opt ${o.lady ? 'on' : ''}`, '', `data-k="lady" aria-pressed="${o.lady}"`)}
      ${btn('opt', `${icon.moon}<b>天黑請閉眼</b><i class="sw"></i>`, `opt ${o.night ? 'on' : ''}`, '', `data-k="night" aria-pressed="${o.night}"`)}
      ${btn('opt', `${icon.target}<b>抓到刺客就逆轉</b><i class="sw"></i>`, `opt ${o.lastHope ? 'on' : ''}`, '', `data-k="lastHope" aria-pressed="${o.lastHope}"`)}
    </div></div>`, 'wide');
}

function menuSheet() {
  open(`<div class="menu">
    ${btn('guide', `${icon.help}<b>怎麼玩</b>`, 'opt')}
    ${btn('pref', `${icon.note}<b>背景音樂</b><i class="sw"></i>`, `opt ${sound.music ? 'on' : ''}`, '', `data-k="music" aria-pressed="${sound.music}"`)}
    ${btn('pref', `${icon.voice}<b>旁白</b><i class="sw"></i>`, `opt ${sound.voice ? 'on' : ''}`, '', `data-k="voice" aria-pressed="${sound.voice}"`)}
    ${session?.solo ? '' : btn('pref', `${icon.chat}<b>朋友的聲音</b><i class="sw"></i>`, `opt ${sound.friends ? 'on' : ''}`, '', `data-k="friends" aria-pressed="${sound.friends}"`)}
    ${btn('eco', `${icon.leaf}<b>省電</b><i class="sw"></i>`, `opt ${local.get('avl-eco', false) ? 'on' : ''}`, '', `aria-pressed="${local.get('avl-eco', false)}"`)}
    ${session && !session.solo ? btn('invite', `${icon.share}<b>邀請朋友</b>`, 'opt') : ''}
    ${amHost() && V && V.phase !== 'end' ? btn('nudge', `${icon.robot}<b>有人發呆？電腦幫忙</b>`, 'opt') + btn('again', `${icon.play}<b>結束這局，重新開始</b>`, 'opt') : ''}
    ${session ? btn('leave', `${icon.house}<b>離開</b>`, 'opt') : ''}</div>`);
}

let page = 0;
function guide() {
  const g = GUIDE[page];
  const pics = [...(g.img ?? []).map((n) => img(n)), ...(g.icon ?? []).map((n) => icon[n])];
  open(`<div class="guide"><div class="pics">${g.badge ? `<i class="badge">${icon[g.badge]}</i>` : ''}${pics.join('')}${g.icon2 ? `<i class="mid">${icon[g.icon2]}</i>` : ''}</div>
    <h2>${g.text}</h2><p>${g.sub}</p>
    <div class="row">${btn('page', icon.left, 'round lg', '上一頁', `data-d="-1" ${page ? '' : 'disabled'}`)}<span class="dots">${GUIDE.map((_, i) => `<i class="${i === page ? 'on' : ''}"></i>`).join('')}</span>
    ${page < GUIDE.length - 1 ? btn('page', icon.right, 'round lg go', '下一頁', 'data-d="1"') : btn('close', icon.check, 'round lg go', '懂了')}</div></div>`);
  speak(`${g.text}${g.sub}`);
}

/** 點任務圖示：看誰去過、誰投了什麼。 */
function logSheet(i) {
  const rows = V.history.filter((h) => h.quest === i);
  const r = V.results[i];
  open(`<div class="log"><h2>${img('p-' + PLACES[i].key)}${PLACE[PLACES[i].key]}</h2>
    ${r ? `<div class="score">${icon.sun}<b>${r.team.length - r.fails}</b>${icon.moon}<b>${r.fails}</b></div>` : `<p>要 ${V.sizes[i]} 個人${failsNeeded(V.order.length, i) === 2 ? '，兩個月亮才算失敗' : ''}</p>`}
    ${rows.map((h) => `<div class="try ${h.approved ? 'ok' : ''}"><div><i class="cr">${icon.crown}</i>${face(h.leader, 'xs')}<span>▸</span>${h.team.map((id) => face(id, 'xs')).join('')}</div>
      <div class="votes">${icon.yes}${V.order.filter((id) => h.votes[id]).map((id) => face(id, 'xxs')).join('')}</div><div class="votes">${icon.no}${V.order.filter((id) => !h.votes[id]).map((id) => face(id, 'xxs')).join('')}</div></div>`).join('')}</div>`, 'wide');
}

const lines = []; // 最近說過的話
const lineRows = () => lines.map((l) => `<p>${face(l.id, 'xxs')}<b>${esc(l.name)}</b><span>${esc(l.x)}</span></p>`).join('');
function emoteSheet() {
  open(`<div class="chat"><div class="lines">${lineRows()}</div>
    <div class="send"><input id="line" maxlength="60" placeholder="說句話" aria-label="說句話" autocomplete="off" enterkeyhint="send">${btn('send', icon.play, 'round go', '送出')}</div>
    <div class="faces">${['heart', 'laugh', 'think', 'cry', 'angry'].map((e) => btn('emote', icon[e], 'chip', { heart: '愛心', laugh: '大笑', think: '想一想', cry: '哭', angry: '生氣' }[e], `data-e="${e}"`)).join('')}</div></div>`);
  sheet.querySelector('.lines').scrollTop = 1e6;
  if (!world.mobile) $('line').focus();
}
function say() {
  const x = clip($('line')?.value, 40);
  if (!x) return;
  $('line').value = '';
  session.chat(x);
  heard(myId(), x);
}
function heard(id, raw) {
  const x = clip(raw, 40);
  if (!x || !S?.players.some((p) => p.id === id)) return;
  lines.push({ id, name: P(id).name, x });
  if (lines.length > 40) lines.shift();
  const box = sheet.querySelector('.lines');
  if (box) { box.innerHTML = lineRows(); box.scrollTop = 1e6; }
  if (id !== myId()) sfx('pop');
  const t = tags.get(id);
  if (!t?.vis) { if (id !== myId()) toast(`${P(id).name}：${x}`); return; }
  t.el.querySelector('.talk').textContent = x;
  t.talking = true;
  measure(t);
  clearTimeout(t.hush);
  t.hush = setTimeout(() => { t.el.querySelector('.talk').textContent = ''; t.talking = false; measure(t); }, 4000 + x.length * 160);
}
const MOVES = { heart: 'Cheer', laugh: 'Jump_Full_Short', think: 'Interact', cry: 'Hit_A', angry: 'Unarmed_Idle' };
function showEmote(from, e, to) {
  if (!icon[e] || !S || !['heart', 'laugh', 'think', 'cry', 'angry'].includes(e)) return;
  const a = {};
  if (!world.headAt(from, a)) return;
  const x0 = a.x; const y0 = a.y - 30;
  const has = to && world.headAt(to, a);
  const el = document.createElement('i');
  el.className = 'emo';
  el.innerHTML = icon[e];
  $('fly').append(el);
  sfx('pop');
  world.emote(from, MOVES[e]);
  const end = has ? `translate(${a.x}px,${a.y - 20}px) scale(1.5)` : `translate(${x0}px,${y0 - 120}px) scale(1.7)`;
  el.animate([{ transform: `translate(${x0}px,${y0}px) scale(.2)` }, { transform: `translate(${x0}px,${y0 - 40}px) scale(1.6)`, offset: 0.25 }, { transform: end, offset: 0.85 }, { transform: end, opacity: 0 }], { duration: 1900, easing: 'ease-in-out' }).onfinish = () => el.remove();
}

let toastTimer;
function toast(t) { $('say').textContent = t; $('say').className = 'on'; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('say').className = ''; }, 2600); }

// ---------- 操作 ----------

async function media(kind) {
  try {
    await calls.toggle(kind);
    if (kind === 'audio' && calls.mic && !media.told) { media.told = true; toast('坐在一起就不用開麥克風'); }
  } catch (e) {
    const what = kind === 'audio' ? '麥克風' : '鏡頭';
    toast(!navigator.mediaDevices ? '請改用 Chrome 或 Safari 打開' : { NotAllowedError: `請允許瀏覽器使用${what}`, NotFoundError: `這台裝置沒有${what}`, NotReadableError: `${what}正被別的程式使用` }[e.name] ?? `${what}打不開，再試一次`);
  }
  setTalking(!!calls?.mic);
  syncTags(true);
  render();
}

const does = {
  avatar: (d) => { me.name = $('name').value; me.avatar = (me.avatar + +d.d + 10) % 10; home(); },
  create: () => { room = null; enter(true); },
  solo: () => { room = null; enter(true, true); },
  enter: () => enter(Session.wasHost(room)),
  back: () => { history.replaceState(null, '', location.pathname + location.search); location.reload(); },
  guide: () => { page = 0; guide(); },
  page: (d) => { page += +d.d; guide(); },
  close, menu: menuSheet, setup: setupSheet, invite: inviteSheet, copy: shareLink, emotes: emoteSheet,
  bot: () => act({ type: 'bot' }),
  start: () => { close(); act({ type: 'start' }); },
  again: () => { if (V && V.phase !== 'end') return askSure('這局不玩了，重新開始？', () => act({ type: 'again' })); close(); act({ type: 'again' }); },
  send: say,
  nudge: () => { close(); act({ type: 'nudge' }); },
  tell: () => (calls?.mic ? toast('先關麥克風，不然大家會聽到') : speak(ROLE[V.role].say)),
  opt: (d) => { act({ type: 'options', options: { [d.k]: !S.options[d.k] } }); setupSheet(); },
  wear: (d) => { act({ type: 'avatar', avatar: +d.i }); me.avatar = session.avatar = +d.i; local.set('avl-me', me); close(); },
  pref: (d) => { setPref(d.k, !sound[d.k]); syncTags(true); menuSheet(); },
  eco: () => { const v = !local.get('avl-eco', false); local.set('avl-eco', v); world.setEco(v); menuSheet(); },
  leave: () => askSure('要離開房間嗎？', () => { session.close(); calls.close(); history.replaceState(null, '', location.pathname + location.search); setTimeout(() => location.reload(), 350); }),
  mic: () => media('audio'),
  cam: () => media('video'),
  role: () => { roleOpen = true; sfx('flip'); render(); },
  ready: () => { roleOpen = false; if (V.phase === 'reveal' && !V.ready.includes(myId())) act({ type: 'ready' }); render(); },
  propose: () => act({ type: 'propose' }),
  vote: (d) => { sfx(d.v ? 'yes' : 'no'); act({ type: 'vote', yes: !!d.v }); },
  card: (d) => { sfx('flip'); act({ type: 'card', ok: !!d.v }); },
  sure: () => { const f = confirmPick.yes; close(); f?.(); },
  mark: (d) => { if (marks[d.id] === d.m) delete marks[d.id]; else marks[d.id] = d.m; close(); syncTags(); },
  emote: (d) => { close(); showEmote(myId(), d.e, d.to); session.emote(d.e, d.to ?? null); },
  log: (d) => logSheet(+d.i),
};

document.addEventListener('click', (e) => {
  unlock();
  for (const m of [...[...tags.values()].map((t) => t.video), ...extra.values()]) if (m.srcObject && m.paused) m.play().catch(() => {});
  const b = e.target.closest('[data-act]');
  if (b) { if (b.disabled) return; if (!['vote', 'card'].includes(b.dataset.act)) sfx('tap'); does[b.dataset.act]?.(b.dataset); return; }
  if (e.target === sheet) return close();
  const t = e.target.closest('.tag');
  if (t) return tapPlayer(t.dataset.id);
  if (e.target === $('world') || e.target === ui || e.target === tagBox) { const id = world.pick(e.clientX, e.clientY); if (id && S) tapPlayer(id); else if (world.show) { const p = world.poke(e.clientX, e.clientY); if (p) sfx(p === 'place' ? 'pop' : 'plink'); } }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !sheet.hidden) return close();
  if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return; // 注音選字時的 Enter 不算
  if (e.target.id === 'line') { e.preventDefault(); say(); }
  if (e.target.id === 'name') { e.target.blur(); if (room) does.enter(); }
});
addEventListener('hashchange', () => { const r = new URLSearchParams(location.hash.slice(1)).get('r'); if (r && r !== room) location.reload(); });

// 房號：只留數字，打滿 4 位就直接進去
ui.addEventListener('input', (e) => {
  if (e.target.id !== 'code') return;
  e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4);
  if (e.target.value.length === 4) { room = e.target.value; does.enter(); }
});

// ---------- 啟動 ----------

home();
world.setShot('intro');
world.onBang = () => sfx('bang');
world.load().then(() => {
  if (local.get('avl-eco', false)) world.setEco(true);
  $('load').classList.add('done');
  setTimeout(() => $('load').remove(), 700);
}).catch((e) => { console.error(e); $('load').innerHTML = '<b>這台裝置打不開 3D 畫面</b>'; });
if (import.meta.env.DEV) Object.assign(window, { world, S: () => S, V: () => V, does, sess: () => session, getCalls: () => calls, tapPlayer });
