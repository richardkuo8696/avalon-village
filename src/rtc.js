// 視訊與語音：每兩位玩家之間直接連線（WebRTC），畫面不經過任何伺服器。
const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] };

/**
 * 每一對玩家由 id 較小的一方當「主辦」，只有主辦能開新的一輪連線（epoch）。
 * 所有訊號都帶著輪次，過期的一律丟掉；任何一方重新整理或斷線都能從下一輪接回來。
 */
export class Calls {
  constructor({ me, signal, onStream }) {
    Object.assign(this, { me, onStream });
    this.peers = new Map();
    this.local = new MediaStream();
    this.want = new Set();
    this.epoch = 0;
    this.born = Date.now(); // 重新整理後會變大，對方就知道舊連線作廢
    this.known = new Map();
    this.signal = (to, d) => signal(to, { ...d, i: this.born });
    this.timer = setInterval(() => { for (const id of this.want) this.#ensure(id); }, 4000);
  }

  get mic() { return this.local.getAudioTracks()[0] ?? null; }
  get cam() { return this.local.getVideoTracks()[0] ?? null; }

  /** 更新目前在線的真人名單，離開的人就掛斷。 */
  roster(ids) {
    const old = this.want;
    this.want = new Set(ids.filter((id) => id !== this.me));
    for (const id of [...this.peers.keys()]) if (!this.want.has(id)) this.#drop(id);
    for (const id of this.want) {
      if (old.has(id)) continue;
      this.signal(id, { fresh: 1 });
      this.#ensure(id);
    }
  }

  #owns(id) { return this.me < id; }

  /** 我有開鏡頭或麥克風，就要和對方有連線。 */
  #ensure(id) {
    const p = this.peers.get(id);
    const st = p?.pc.connectionState;
    if (st === 'failed' || (p && st !== 'connected' && Date.now() - p.born > 9000)) this.#drop(id); // 接太久，重來
    else if (p) { if (p.pc.signalingState === 'have-local-offer' && Date.now() - p.offered > 3500) this.#say(id, p, { sdp: p.pc.localDescription }); return; }
    if (!this.local.getTracks().length) return;
    if (this.#owns(id)) this.#begin(id); else this.signal(id, { ask: 1 });
  }
  #begin(id) {
    this.#drop(id);
    this.epoch = Math.max(Date.now(), this.epoch + 1);
    const p = this.#peer(id, this.epoch);
    this.#say(id, p, { start: 1 });
  }
  #say(id, p, d) { if (d.sdp) p.offered = Date.now(); this.signal(id, { ...d, e: p.e }); }

  async toggle(kind) {
    if (this.busy) return; // 還在問權限時又點一次
    this.busy = true;
    try { await this.#toggle(kind); } finally { this.busy = false; }
  }

  async #toggle(kind) {
    const old = kind === 'audio' ? this.mic : this.cam;
    if (old) {
      old.stop();
      this.local.removeTrack(old);
      for (const p of this.peers.values()) {
        const s = p.pc.getSenders().find((x) => x.track === old);
        if (s) p.pc.removeTrack(s);
      }
      return;
    }
    const got = await navigator.mediaDevices.getUserMedia(kind === 'audio'
      ? { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }
      : { video: { width: { ideal: 320 }, height: { ideal: 320 }, frameRate: { ideal: 15, max: 20 }, facingMode: 'user' } });
    const track = got.getTracks()[0];
    this.local.addTrack(track);
    for (const p of this.peers.values()) this.#attach(p);
    for (const id of this.want) this.#ensure(id);
  }

  #attach(p) {
    for (const t of this.local.getTracks()) {
      if (p.pc.getSenders().some((s) => s.track === t)) continue;
      const s = p.pc.addTrack(t, this.local);
      if (t.kind !== 'video') continue;
      const q = s.getParameters();
      if (!q.encodings?.length) q.encodings = [{}];
      q.encodings[0].maxBitrate = this.want.size > 5 ? 90000 : 180000; // 人多時省頻寬
      s.setParameters(q).catch(() => {});
    }
  }

  #peer(id, e) {
    const pc = new RTCPeerConnection(ICE);
    const p = { pc, e, born: Date.now(), offered: 0, polite: !this.#owns(id), making: false, ignore: false, ice: [], early: [], stream: new MediaStream() };
    this.peers.set(id, p);
    pc.onnegotiationneeded = async () => {
      try { p.making = true; await pc.setLocalDescription(); this.#say(id, p, { sdp: pc.localDescription }); } catch { /* 下次再談 */ } finally { p.making = false; }
    };
    pc.onicecandidate = ({ candidate }) => {
      if (!candidate) return;
      p.ice.push(candidate);
      clearTimeout(p.iceTimer);
      p.iceTimer = setTimeout(() => this.#say(id, p, { ice: p.ice.splice(0) }), 150);
    };
    pc.ontrack = ({ track }) => {
      p.stream.getTracks().filter((t) => t.kind === track.kind).forEach((t) => p.stream.removeTrack(t));
      p.stream.addTrack(track);
      const tell = () => this.onStream(id, p.stream);
      track.onunmute = tell;
      track.onmute = tell;
      track.onended = tell;
      tell();
    };
    this.#attach(p);
    return p;
  }

  async signalIn(from, d) {
    if (!this.want.has(from) || !d) return;
    const last = this.known.get(from);
    if (d.i < last) return; // 對方重新整理前的訊號
    this.known.set(from, d.i);
    if (last && d.i > last) this.#drop(from);
    let p = this.peers.get(from);
    if (d.fresh) { if (p && Date.now() - p.born > 3500) this.#drop(from); this.#ensure(from); return; }
    if (d.ask) { if (this.#owns(from) && !(p && Date.now() - p.born < 3500)) this.#begin(from); return; }
    if (this.#owns(from)) { if (!p || d.e !== p.e) return; } else if (!p || d.e > p.e) { this.#drop(from); p = this.#peer(from, d.e); } else if (d.e < p.e) return;
    const { pc } = p;
    try {
      if (d.sdp) {
        const offer = d.sdp.type === 'offer';
        if (!offer && pc.signalingState !== 'have-local-offer') return; // 重複的回覆
        p.ignore = offer && !p.polite && (p.making || pc.signalingState !== 'stable');
        if (p.ignore) return;
        await pc.setRemoteDescription(d.sdp);
        for (const c of p.early.splice(0)) await pc.addIceCandidate(c).catch(() => {});
        if (offer) { await pc.setLocalDescription(); this.#say(from, p, { sdp: pc.localDescription }); }
      } else if (d.ice) {
        for (const c of d.ice) {
          if (!pc.remoteDescription) p.early.push(c);
          else await pc.addIceCandidate(c).catch(() => {});
        }
      }
    } catch (e) { console.warn('視訊協商失敗', e); }
  }

  #drop(id) {
    const p = this.peers.get(id);
    if (!p) return;
    clearTimeout(p.iceTimer);
    p.pc.close();
    this.peers.delete(id);
    this.onStream(id, null);
  }

  close() {
    clearInterval(this.timer);
    this.local.getTracks().forEach((t) => t.stop());
    [...this.peers.keys()].forEach((id) => this.#drop(id));
  }
}
