// 把 Net 與 Host 接起來：對畫面來說，當房主和當客人用起來一模一樣。
import { Net, newCode, newKeys, randomId } from './net.js';
import { Host } from './host.js';

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 無痕模式 */ } },
};
const tabGet = (k) => { try { return sessionStorage.getItem(k); } catch { return null; } };
const tabSet = (k, v) => { try { sessionStorage.setItem(k, v); } catch { /* 無痕模式 */ } };

/** 重新整理或關掉再打開都認得回來；同一台裝置同時開兩個分頁則算兩個人。 */
function recall(code) {
  const key = `avl:${code}`;
  const all = store.get(key) ?? {};
  const mine = tabGet(key);
  if (mine && all[mine]) return all[mine];
  return Object.values(all).find((r) => Date.now() - r.at > 9000 && Date.now() - r.at < 6 * 3600e3) ?? null;
}
function remember(code, rec) {
  const key = `avl:${code}`;
  store.set(key, { ...(store.get(key) ?? {}), [rec.id]: { ...rec, at: Date.now() } });
  tabSet(key, rec.id);
}

/** 這個房號現在有沒有房主在。連不上轉送站時不等，照樣開房間。 */
async function taken(code, keys) {
  const net = new Net({ code, id: randomId(8), keys });
  let found = false;
  net.onRoom = (_, m) => { if (m.t === 'here' || (m.t === 'hi' && m.host)) found = true; };
  const until = async (done, ms) => { for (const end = Date.now() + ms; !done() && Date.now() < end;) await new Promise((r) => setTimeout(r, 60)); };
  await net.open();
  await until(() => net.connected, 5000);
  for (let i = 0; i < 3 && !found; i++) { net.room({ t: 'who' }); await until(() => found, 400); }
  net.close();
  return found;
}

export class Session {
  constructor({ code, asHost, id, name, avatar }) {
    Object.assign(this, { code, id, name, avatar, asHost });
    this.state = null;
    this.hostId = null;
    this.seq = 0;
    this.queue = [];
    this.peers = {};
    this.onState = () => {};
    this.onStatus = () => {};
    this.onEmote = () => {};
    this.onSignal = () => {};
    this.onChat = () => {};
    this.onBugs = () => {};
  }

  /** 找一個沒有人在用的房號。轉送站不會檢查重複，所以先進去問一聲，有房主回答就換一個。 */
  static async freeCode() {
    const keys = await newKeys();
    for (let tries = 0; tries < 8; tries++) {
      const code = newCode();
      if (!recall(code) && !(await taken(code, keys))) return code;
    }
    return newCode();
  }
  static wasHost(code) { return !!recall(code)?.host; }

  async open() {
    const old = recall(this.code);
    this.rec = old ?? { id: this.id, keys: await newKeys(), host: this.asHost, pubs: {}, seq: 0 };
    this.id = this.rec.id;
    this.asHost = this.rec.host;
    this.seq = this.rec.seq ?? 0;
    remember(this.code, this.rec);
    this.tab = randomId(12); // 同一個身分只讓最新的分頁操作
    store.set('avl-own:' + this.id, this.tab);
    this.net = new Net({ code: this.code, id: this.id, keys: this.rec.keys });
    this.net.onStatus = (ok) => { this.onStatus(ok); if (ok && !this.state) this.#hello(); };
    this.net.onRoom = (from, m) => this.#room(from, m);
    this.net.onPrivate = (from, m) => this.#private(from, m);
    await this.net.open();
    if (this.asHost) await this.#startHost(); else {
      if (this.rec.hostPub) { await this.net.trust(this.rec.hostId, this.rec.hostPub); this.hostId = this.rec.hostId; }
      this.#hello();
    }
    this.beat = setInterval(() => this.#tick(), 2000);
    this.#tick();
  }

  async #startHost() {
    this.hostId = this.id;
    for (const [id, pub] of Object.entries(this.rec.pubs)) await this.net.trust(id, pub);
    this.host = new Host({
      id: this.id, name: this.name, avatar: this.avatar, saved: this.rec.saved,
      send: (pid, p) => (pid === this.id ? this.#take(structuredClone(p)) : this.net.private(pid, p)),
      save: (saved) => { this.rec.saved = saved; remember(this.code, this.rec); },
    });
    this.hostTimer = setInterval(() => { if (this.#owned()) this.host.tick(); }, 400);
    this.host.sync();
    this.#hello();
  }

  #hello() { this.net.room({ t: 'hi', pk: this.rec.keys.pub, host: !!this.asHost, need: !this.hostId, name: this.name, avatar: this.avatar, fresh: !this.state }); }

  #owned() {
    const own = store.get('avl-own:' + this.id);
    if (!own || own === this.tab) return true;
    this.#stop('moved');
    return false;
  }
  #stop(why) {
    clearInterval(this.beat);
    clearInterval(this.hostTimer);
    this.net.close();
    this.onStatus(why);
  }

  #tick() {
    if (!this.#owned()) return;
    this.beats = (this.beats ?? 0) + 1;
    if (this.host) {
      if (this.beats % 2 === 0) for (const p of this.host.players) if (!p.bot) this.host.push(p.id);
      if (this.beats % 4 === 0) this.#hello();
    } else if (!this.state || Date.now() - this.lastState > 9000) this.#hello();
    else this.net.private(this.hostId, { t: 'hb' });
    this.#flush();
    if (this.beats % 2 === 0) remember(this.code, this.rec);
  }

  async #room(from, m) {
    if (m.t === 'hi') {
      if (!m.pk || !(await this.net.trust(from, m.pk))) return;
      if (this.host) {
        if (m.host) return;
        this.rec.pubs[from] = m.pk;
        if (m.need) this.#hello(); // 他還沒有房主的鑰匙，馬上給他
        if (this.host.join(from, m)) this.host.push(from); else this.net.private(from, { t: this.host.banned.has(from) ? 'kicked' : 'full' });
      } else if (m.host && (!this.hostId || this.hostId === from)) {
        const first = !this.hostId;
        this.hostId = from;
        Object.assign(this.rec, { hostId: from, hostPub: m.pk });
        remember(this.code, this.rec);
        if (first || !this.state) this.#hello();
      }
    } else if (m.t === 'who') { if (this.host) this.net.room({ t: 'here' }); }
    else if (m.t === 'emote') this.onEmote(from, m);
    else if (m.t === 'chat') this.onChat(from, m.x);
    else if (m.t === 'bugs') this.onBugs(from, m.n);
    else if (m.t === 'sig' && m.to === this.id) this.onSignal(from, m.d);
  }

  #private(from, m) {
    if (this.host) {
      if (m.t === 'bye') return this.host.leave(from);
      if (!this.host.hasPlayer(from)) return;
      this.host.handle(from, m);
      this.host.tick(); // 房主分頁在背景時計時器會變慢，靠客人的訊息推動
      return;
    }
    if (from !== this.hostId) return;
    if (m.t === 'state') this.#take(m);
    if (m.t === 'full') this.onStatus('full');
    if (m.t === 'kicked') this.#stop('kicked');
  }

  #take(p) {
    if (p.t !== 'state' || p.rev <= (this.rev ?? 0)) return; // 慢到的舊狀態不要
    this.rev = p.rev;
    this.lastState = Date.now();
    this.queue = this.queue.filter((q) => q.seq > p.ack);
    this.state = p;
    this.onState(p);
  }

  /** 送出動作；沒收到房主確認就一直重送。 */
  act(a) {
    if (this.host) return this.host.apply(this.id, a);
    this.rec.seq = ++this.seq;
    remember(this.code, this.rec);
    this.queue.push({ t: 'act', seq: this.seq, a });
    this.#flush();
  }
  #flush() { if (this.hostId && !this.host && this.queue.length) this.net.private(this.hostId, { t: 'acts', q: this.queue }); }

  emote(e, to = null) { this.net.room({ t: 'emote', e, to }); }
  bugs(n) { this.net.room({ t: 'bugs', n }); }
  chat(x) { this.net.room({ t: 'chat', x }); }
  signal(to, d) { this.net.room({ t: 'sig', to, d }); }

  close() {
    clearInterval(this.beat);
    clearInterval(this.hostTimer);
    if (!this.host && this.hostId) this.net.private(this.hostId, { t: 'bye' });
    setTimeout(() => this.net.close(), 300);
  }
}
