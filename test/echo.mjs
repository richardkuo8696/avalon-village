// 模擬不戴耳機：乙的喇叭聲會被乙的麥克風收回去，量甲收到多少自己的回音。先執行 npm run build 與 node test/broker.mjs 9001。
import { chromium } from 'playwright';
import { preview } from 'vite';

const site = await preview({ base: '/avalon-village/', preview: { port: 5302 } });
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
async function pair(guarded) {
  const open = async (url, name) => {
    const ctx = await browser.newContext({ viewport: { width: 500, height: 400 } });
    await ctx.addInitScript((on) => {
      localStorage.setItem('avl-eco', 'true');
      window.pcs = [];
      const O = RTCPeerConnection;
      window.RTCPeerConnection = class extends O { constructor(...a) { super(...a); window.pcs.push(this); } };
      const make = AudioContext.prototype.createAnalyser;
      if (!on) AudioContext.prototype.createAnalyser = () => { throw new Error('關掉閘門做對照'); };
      window.fakeMic = () => {
        const x = new AudioContext();
        const out = x.createMediaStreamDestination();
        const voice = x.createGain(); voice.gain.value = 0;
        const o = x.createOscillator(); o.frequency.value = 300; o.connect(voice).connect(out); o.start();
        window.talk = (v) => { voice.gain.value = v; };
        window.leak = (v) => { // 喇叭 → 房間 → 麥克風
          const el = document.querySelector('.tag:not(.me) video');
          const d = x.createDelay(); d.delayTime.value = 0.12;
          const g = x.createGain(); g.gain.value = v;
          x.createMediaStreamSource(el.srcObject).connect(d).connect(g).connect(out);
        };
        window.make = make;
        return out.stream;
      };
      navigator.mediaDevices.getUserMedia = async () => window.fakeMic();
    }, guarded);
    const p = await ctx.newPage();
    await p.goto(url);
    await p.waitForSelector('#load', { state: 'detached', timeout: 60000 });
    await p.fill('#name', name);
    return p;
  };
  const a = await open('http://localhost:5302/avalon-village/?broker=ws://localhost:9001', '甲');
  await a.click('[data-act=create]');
  await a.waitForSelector('[data-act=start]');
  const b = await open(a.url(), '乙');
  await b.click('[data-act=enter]');
  await b.waitForSelector('.lobby');
  for (const p of [a, b]) await p.evaluate(() => document.querySelector('[data-act=mic]').click());
  for (const p of [a, b]) await p.waitForFunction(() => document.querySelector('.tag:not(.me) video')?.srcObject?.getAudioTracks().length, null, { timeout: 15000 });
  await b.evaluate(() => window.leak(0.35));
  const energy = () => a.evaluate(async () => { let e = 0; for (const c of window.pcs) for (const s of (await c.getStats()).values()) if (s.type === 'inbound-rtp' && s.kind === 'audio') e += s.totalAudioEnergy; return e; });
  const during = async (f, ms = 3000) => { const e = await energy(); await f(); await a.waitForTimeout(ms); return (await energy()) - e; };
  const echo = await during(async () => { for (let i = 0; i < 4; i++) { await a.evaluate(() => window.talk(0.5)); await a.waitForTimeout(700); await a.evaluate(() => window.talk(0)); await a.waitForTimeout(400); } }, 300);
  await a.waitForTimeout(700);
  const solo = await during(() => b.evaluate(() => window.talk(0.5)), 2000);
  const both = await during(() => a.evaluate(() => window.talk(0.5)), 2000);
  await Promise.all([a.context().close(), b.context().close()]);
  return { echo, solo, both };
}
const [off, on] = [await pair(false), await pair(true)];
console.log('沒有閘門', off, '有閘門', on);
const less = 10 * Math.log10(on.echo / off.echo);
console.log(`回音變化 ${less.toFixed(1)} dB；乙單獨說話 ${(on.solo / off.solo * 100).toFixed(0)}%；兩人同時說話 ${(on.both / off.both * 100).toFixed(0)}%`);
await browser.close();
await site.close();
process.exit(less < -10 && on.solo > off.solo * 0.8 && on.both > off.both * 0.6 ? 0 : 1);
