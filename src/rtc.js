// 視訊與語音：每兩位玩家之間直接連線（WebRTC），畫面不經過任何伺服器。
const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] };

export class Calls {
  constructor({ me, signal, onStream }) {
    Object.assign(this, { me, signal, onStream });
    this.peers = new Map();
    this.local = new MediaStream();
    this.want = new Set();
  }

  get mic() { return this.local.getAudioTracks()[0] ?? null; }
  get cam() { return this.local.getVideoTracks()[0] ?? null; }

  /** 更新目前在線的真人名單，離開的人就掛斷。 */
  roster(ids) {
    this.want = new Set(ids.filter((id) => id !== this.me));
    for (const id of this.peers.keys()) if (!this.want.has(id)) this.#drop(id);
    if (this.local.getTracks().length) for (const id of this.want) this.#peer(id);
  }

  async toggle(kind) {
    const old = kind === 'audio' ? this.mic : this.cam;
    if (old) {
      old.stop();
      this.local.removeTrack(old);
      for (const p of this.peers.values()) {
        const s = p.pc.getSenders().find((x) => x.track === old);
        if (s) p.pc.removeTrack(s);
      }
      return false;
    }
    const got = await navigator.mediaDevices.getUserMedia(kind === 'audio'
      ? { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }
      : { video: { width: { ideal: 320 }, height: { ideal: 320 }, frameRate: { ideal: 15, max: 20 }, facingMode: 'user' } });
    const track = got.getTracks()[0];
    this.local.addTrack(track);
    for (const id of this.want) this.#peer(id);
    for (const p of this.peers.values()) this.#attach(p);
    return true;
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

  #peer(id) {
    let p = this.peers.get(id);
    if (p) return p;
    const pc = new RTCPeerConnection(ICE);
    p = { pc, polite: this.me > id, making: false, ignore: false, ice: [], stream: new MediaStream() };
    this.peers.set(id, p);
    pc.onnegotiationneeded = async () => {
      try { p.making = true; await pc.setLocalDescription(); this.signal(id, { sdp: pc.localDescription }); } catch { /* 下次再談 */ } finally { p.making = false; }
    };
    pc.onicecandidate = ({ candidate }) => {
      if (!candidate) return;
      p.ice.push(candidate);
      clearTimeout(p.iceTimer);
      p.iceTimer = setTimeout(() => this.signal(id, { ice: p.ice.splice(0) }), 150);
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
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') pc.restartIce();
    };
    this.#attach(p);
    return p;
  }

  async signalIn(from, d) {
    if (!this.want.has(from)) return;
    const p = this.#peer(from);
    const { pc } = p;
    try {
      if (d.sdp) {
        const clash = d.sdp.type === 'offer' && (p.making || pc.signalingState !== 'stable');
        p.ignore = !p.polite && clash;
        if (p.ignore) return;
        await pc.setRemoteDescription(d.sdp);
        for (const c of p.early?.splice(0) ?? []) await pc.addIceCandidate(c);
        if (d.sdp.type === 'offer') { await pc.setLocalDescription(); this.signal(from, { sdp: pc.localDescription }); }
      } else if (d.ice) {
        for (const c of d.ice) {
          if (!pc.remoteDescription) (p.early ??= []).push(c);
          else await pc.addIceCandidate(c).catch((e) => { if (!p.ignore) throw e; });
        }
      }
    } catch (e) { console.warn('視訊協商失敗', e); }
  }

  #drop(id) {
    const p = this.peers.get(id);
    p?.pc.close();
    this.peers.delete(id);
    this.onStream(id, null);
  }

  close() {
    this.local.getTracks().forEach((t) => t.stop());
    [...this.peers.keys()].forEach((id) => this.#drop(id));
  }
}
