// 房主：保管唯一的真實狀態，把每個人「可以看到的部分」分別送出去。
import { createGame, act, advance, viewFor, waitingFor, nightMs, isGood, MIN_PLAYERS, MAX_PLAYERS, DEFAULT_OPTIONS } from './engine.js';
import { botAction } from './bots.js';
import { clip } from './clip.js';

const BOT_NAMES = ['小麥', '阿福', '圓圓', '豆豆', '咕咕', '毛毛', '丸子', '栗子', '布丁'];
const AWAY_MS = 25000; // 遊戲中離線多久後由電腦代打
const GONE_MS = 20000; // 大廳裡離線多久後移除

export class Host {
  constructor({ id, name, avatar, saved, send, save = () => {}, rng = Math.random, speed = 1 }) {
    this.id = id;
    this.send = send;
    this.save = save;
    this.rng = rng;
    this.speed = speed;
    this.players = saved?.players ?? [{ id, name, avatar }];
    this.options = { ...DEFAULT_OPTIONS, ...saved?.options };
    this.game = saved?.game ?? null;
    this.stars = saved?.stars ?? {};
    this.round = saved?.round ?? 0;
    this.seen = {};
    this.ack = saved?.ack ?? {};
    this.banned = new Set(saved?.banned ?? []);
    this.think = {};
    this.due = null;
    this.dueStep = -1;
    const now = Date.now();
    for (const p of this.players) this.seen[p.id] = now;
    const me = saved && this.players.find((p) => p.id === id);
    if (me) { me.name = clean(name); if (!this.game) this.#wear(me, avatar); }
  }

  hasPlayer(id) { return this.players.some((p) => p.id === id); }
  online(p, now = Date.now()) { return p.bot || p.id === this.id || now - (this.seen[p.id] ?? 0) < 12000; }

  #freeAvatar(want) {
    const used = new Set(this.players.map((p) => p.avatar));
    if (Number.isInteger(want) && want >= 0 && want < MAX_PLAYERS && !used.has(want)) return want;
    return Array.from({ length: MAX_PLAYERS }, (_, i) => i).find((i) => !used.has(i)) ?? 0;
  }

  #wear(p, avatar) { if (Number.isInteger(avatar) && avatar >= 0 && avatar < MAX_PLAYERS && !this.players.some((x) => x.avatar === avatar)) p.avatar = avatar; }

  join(id, { name, avatar, fresh }) {
    if (this.banned.has(id)) return false;
    this.seen[id] = Date.now();
    const old = this.players.find((p) => p.id === id);
    if (old) { // 回來的人可能改了名字或人物
      if (!fresh) return true;
      const was = `${old.name}/${old.avatar}`;
      old.name = clean(name);
      if (!this.game) this.#wear(old, avatar);
      if (was !== `${old.name}/${old.avatar}`) this.sync();
      return true;
    }
    // 滿了就請一位電腦玩家讓位（遊戲進行中不動座位）
    if (this.players.length >= MAX_PLAYERS) {
      const bot = !this.game && this.players.findLast((p) => p.bot);
      if (!bot) return false;
      this.players = this.players.filter((p) => p !== bot);
    }
    this.players.push({ id, name: clean(name), avatar: this.#freeAvatar(avatar) });
    this.sync();
    return true;
  }

  leave(id) {
    if (this.game?.order.includes(id) && this.game.phase !== 'end') { this.seen[id] = 0; } else { this.players = this.players.filter((p) => p.id !== id); }
    this.sync();
  }

  /** 處理玩家送來的動作。seq 讓重送的動作只算一次。 */
  handle(pid, msg) {
    this.seen[pid] = Date.now();
    if (msg.t === 'acts' && Array.isArray(msg.q)) { for (const q of msg.q) this.handle(pid, q); return; }
    if (msg.t !== 'act') return;
    if (msg.seq <= (this.ack[pid] ?? 0)) return this.push(pid);
    this.ack[pid] = msg.seq;
    this.apply(pid, msg.a);
  }

  apply(pid, a) {
    const me = this.players.find((p) => p.id === pid);
    if (!me || !a) return;
    const lobby = !this.game;
    if (a.type === 'avatar' && lobby) this.#wear(me, a.avatar);
    else if (a.type === 'name') me.name = clean(a.name);
    else if (pid === this.id && this.#hostAction(a, lobby)) { /* 房主專用 */ } else if (this.game) {
      const next = act(this.game, pid, a);
      if (next === this.game) return this.push(pid);
      this.#set(next);
    }
    this.sync();
  }

  #hostAction(a, lobby) {
    switch (a.type) {
      case 'bot': if (lobby && this.players.length < MAX_PLAYERS) this.#addBot(); return true;
      case 'kick':
        if (!lobby || a.id === this.id) return true;
        if (!this.players.find((p) => p.id === a.id)?.bot) { this.banned.add(a.id); this.send(a.id, { t: 'kicked' }); }
        this.players = this.players.filter((p) => p.id !== a.id);
        return true;
      case 'nudge': // 有人發呆太久，房主請電腦幫他走這一步
        if (this.game) for (const id of waitingFor(this.game)) if (id !== this.id) this.#botStep(id);
        return true;
      case 'options': if (lobby) for (const k of Object.keys(DEFAULT_OPTIONS)) if (typeof a.options?.[k] === 'boolean') this.options[k] = a.options[k]; return true;
      case 'start':
        if (!lobby) return true;
        while (this.players.length < MIN_PLAYERS) this.#addBot();
        this.round++;
        this.#set(createGame(this.players.map((p) => p.id), this.options, this.rng));
        return true;
      case 'again': if (this.game) { this.game = null; this.due = null; } return true;
      default: return false;
    }
  }

  #addBot() {
    const used = new Set(this.players.map((p) => p.name));
    this.players.push({ id: 'bot' + Math.floor(this.rng() * 1e9).toString(36), name: BOT_NAMES.find((x) => !used.has(x)) ?? '機器人', avatar: this.#freeAvatar(), bot: true });
  }

  #set(next) {
    const ended = next.phase === 'end' && this.game?.phase !== 'end';
    this.game = next;
    if (ended) this.#award(next);
  }

  /** 贏的人 2 顆星，猜中魔王的好人再加 1 顆。 */
  #award(g) {
    const boss = g.order.find((id) => g.roles[id] === 'assassin');
    for (const id of g.order) {
      const n = (isGood(g.roles[id]) === (g.winner === 'good') ? 2 : 0) + (g.guesses[id] === boss ? 1 : 0);
      this.stars[id] = (this.stars[id] ?? 0) + n;
    }
  }

  /** 每半秒跑一次：推進動畫階段、讓電腦玩家行動、清掉離開的人。 */
  tick(now = Date.now()) {
    // 房主的手機剛睡醒：這段時間收不到任何人的消息，不能算他們離線
    const gap = now - (this.lastTick ?? now);
    this.lastTick = now;
    if (gap > 5000) for (const id in this.seen) this.seen[id] = Math.min(now, this.seen[id] + gap);
    if (!this.game) {
      const before = this.players.length;
      this.players = this.players.filter((p) => p.bot || p.id === this.id || now - (this.seen[p.id] ?? 0) < GONE_MS);
      if (this.players.length !== before) this.sync();
      return;
    }
    const g = this.game;
    if (this.dueStep !== g.step) {
      this.dueStep = g.step;
      const ms = { voteResult: 5200, questResult: 9500 + g.team.length * 1300, ladyResult: 6500, night: g.phase === 'night' ? nightMs(g) + 400 : 0 }[g.phase];
      this.due = ms ? now + ms : null;
      this.think = {};
    }
    if (this.due && now >= this.due) {
      this.due = null;
      this.#set(advance(g));
      this.sync();
      return;
    }
    for (const id of waitingFor(g)) {
      const p = this.players.find((x) => x.id === id);
      const away = !p || (id !== this.id && !p.bot && now - (this.seen[id] ?? 0) > AWAY_MS);
      if (!p?.bot && !away) continue;
      if (!this.think[id]) {
        const base = { reveal: 1500, team: g.team.length === viewFor(g, id).teamSize ? 6000 : 1100, vote: 1200, quest: 1600, lady: 3000, finale: 4000 }[g.phase];
        this.think[id] = now + (base + this.rng() * base) * this.speed;
      }
      if (now < this.think[id]) continue;
      this.think[id] = 0;
      if (this.#botStep(id)) { this.sync(); return; }
    }
  }

  #botStep(id) {
    const a = botAction(viewFor(this.game, id), id, this.rng);
    const next = a ? act(this.game, id, a) : this.game;
    if (next === this.game) return false;
    this.#set(next);
    return true;
  }

  payload(pid, now = Date.now()) {
    return {
      t: 'state', rev: (this.rev = Math.max(now, (this.rev ?? 0) + 1)), host: this.id, round: this.round, options: this.options, stars: this.stars, ack: this.ack[pid] ?? 0,
      players: this.players.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, bot: !!p.bot, on: this.online(p, now) })),
      view: this.game ? viewFor(this.game, pid) : null,
    };
  }
  push(pid) { this.send(pid, this.payload(pid)); }
  sync() {
    for (const p of this.players) if (!p.bot) this.push(p.id);
    this.save({ players: this.players, options: this.options, game: this.game, stars: this.stars, round: this.round, ack: this.ack, banned: [...this.banned] });
  }
}

const clean = (name) => clip(String(name ?? '').replace(/[<>]/g, ''), 8) || '村民';
