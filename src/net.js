// 連線層：用公開 MQTT 轉送站（WebSocket）傳遞加密訊息，不需要自己的伺服器。
// 同時連好幾個轉送站，任何一個通了就能玩；訊息以編號去除重複。
import mqtt from 'mqtt';

const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
const enc = new TextEncoder();
const dec = new TextDecoder();
const subtle = globalThis.crypto?.subtle;

export const randomId = (len = 8) => {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(len)), (b) => abc[b % abc.length]).join('');
};

/** 房號是 4 位數字，第一位不會是 0。 */
export const newCode = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 9000 + 1000);

/** 開發測試可用 ?broker=ws://localhost:port，只接受本機。 */
function brokerList() {
  const b = new URLSearchParams(globalThis.location?.search ?? '').get('broker');
  return b && /^ws:\/\/(localhost|127\.0\.0\.1):\d+/.test(b) ? [b] : BROKERS;
}

export async function newKeys() {
  const k = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveKey']);
  return { pub: await subtle.exportKey('jwk', k.publicKey), priv: await subtle.exportKey('jwk', k.privateKey) };
}

export class Net {
  /** @param {{code:string,id:string,keys:{pub:object,priv:object}}} o */
  constructor({ code, id, keys }) {
    Object.assign(this, { code, id, keys });
    this.pair = new Map();
    this.seen = new Set();
    this.clients = [];
    this.onRoom = () => {}; // 房間內公開訊息
    this.onPrivate = () => {}; // 只有我和對方解得開的訊息
    this.onStatus = () => {};
  }

  async open() {
    const hash = new Uint8Array(await subtle.digest('SHA-256', enc.encode('avalon-village-topic:' + this.code)));
    this.base = 'avlv1/' + Array.from(hash.slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('');
    const raw = await subtle.digest('SHA-256', enc.encode('avalon-village-key:' + this.code));
    this.roomKey = await subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
    this.priv = await subtle.importKey('jwk', this.keys.priv, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey']);
    for (const url of brokerList()) {
      const c = mqtt.connect(url, { clientId: 'av' + randomId(16), clean: true, keepalive: 25, reconnectPeriod: 2500, connectTimeout: 9000 });
      const status = () => this.onStatus(this.connected);
      c.on('connect', () => { c.subscribe([`${this.base}/all`, `${this.base}/p/${this.id}`]); status(); });
      c.on('close', status);
      c.on('error', () => {});
      c.on('message', (topic, buf) => this.#receive(topic, buf));
      this.clients.push(c);
    }
  }

  get connected() { return this.clients.some((c) => c.connected); }

  /** 記住對方的公鑰；同一個人之後不能換鑰匙，避免被冒名。 */
  async trust(id, pub) {
    const old = this.pair.get(id);
    if (old) return old.x === pub.x && old.y === pub.y;
    const k = await subtle.importKey('jwk', pub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const key = await subtle.deriveKey({ name: 'ECDH', public: k }, this.priv, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    if (!this.pair.has(id)) this.pair.set(id, { key, x: pub.x, y: pub.y });
    return true;
  }
  forget(id) { this.pair.delete(id); }

  room(msg) { return this.#send('/all', this.roomKey, msg); }
  private(to, msg) {
    const p = this.pair.get(to);
    return p ? this.#send(`/p/${to}`, p.key, msg) : Promise.resolve();
  }

  async #send(sub, key, msg) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const from = enc.encode(this.id.padEnd(8).slice(0, 8));
    const body = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: from }, key, enc.encode(JSON.stringify(msg))));
    const out = new Uint8Array(20 + body.length);
    out.set(iv); out.set(from, 12); out.set(body, 20);
    for (const c of this.clients) if (c.connected) c.publish(this.base + sub, out);
  }

  async #receive(topic, buf) {
    if (buf.length < 36) return;
    const iv = buf.slice(0, 12);
    const tag = iv.join('.');
    if (this.seen.has(tag)) return;
    this.seen.add(tag);
    if (this.seen.size > 4000) this.seen = new Set([...this.seen].slice(2000));
    const fromBytes = buf.slice(12, 20);
    const from = dec.decode(fromBytes).trim();
    if (from === this.id) return;
    const isPrivate = !topic.endsWith('/all');
    const key = isPrivate ? this.pair.get(from)?.key : this.roomKey;
    if (!key) return;
    try {
      const msg = JSON.parse(dec.decode(await subtle.decrypt({ name: 'AES-GCM', iv, additionalData: fromBytes }, key, buf.slice(20))));
      (isPrivate ? this.onPrivate : this.onRoom)(from, msg);
    } catch { /* 解不開就不是給我們的 */ }
  }

  close() { this.clients.forEach((c) => c.end(true)); }
}
