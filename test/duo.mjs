// 用正式打包好的網站，開兩個獨立的瀏覽器互相玩完一整局，只透過畫面上的按鈕操作。先執行 npm run build 與 node test/broker.mjs 9001。
import { chromium } from 'playwright';
import { preview } from 'vite';
import fs from 'node:fs';

const OUT = process.env.OUT ?? '/tmp/duo';
fs.mkdirSync(OUT, { recursive: true });
const site = await preview({ base: '/avalon-village/', preview: { port: 5300 } });
const errors = [];
async function person(name, viewport, touch) {
  const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const ctx = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, permissions: ['camera', 'microphone'] });
  await ctx.addInitScript(() => localStorage.setItem('avl-eco', 'true'));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.stack}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/404|favicon/.test(m.text())) errors.push(`${name}: ${m.text()}`); });
  return { name, page, browser, seen: new Set() };
}
const click = (p, s) => p.page.evaluate((q) => { const el = document.querySelector(q); if (!el || el.disabled) return false; el.click(); return true; }, s);
const shot = (p, n) => p.page.screenshot({ path: `${OUT}/${n}-${p.name}.jpg`, type: 'jpeg', quality: 80 });
const loaded = (p) => p.page.waitForSelector('#load.done', { state: 'attached', timeout: 60000 }).catch(() => p.page.waitForSelector('#load', { state: 'detached', timeout: 1000 }));

const a = await person('phone', { width: 390, height: 844 }, true);
const b = await person('pc', { width: 1280, height: 720 }, false);
await a.page.goto('http://localhost:5300/avalon-village/?broker=ws://localhost:9001');
await loaded(a);
await a.page.fill('#name', '小明');
await click(a, '[data-act=create]');
await a.page.waitForSelector('[data-act=start]', { timeout: 20000 });
await b.page.goto(a.page.url());
await loaded(b);
await b.page.fill('#name', '小華');
await click(b, '[data-act=enter]');
await b.page.waitForSelector('.lobby', { timeout: 20000 });
console.log('用連結加入', true);

// 背景音樂開關：關掉後重新打開選單仍是關的
await click(b, '[data-act=menu]');
await click(b, '[data-act=pref][data-k=music]');
await click(b, '[data-act=close]');
await click(b, '[data-act=menu]');
const musicOff = await b.page.getAttribute('[data-act=pref][data-k=music]', 'aria-pressed') === 'false';
await shot(b, 'menu');
await click(b, '[data-act=close]');
console.log('背景音樂可以關掉', musicOff);

await Promise.all([a, b].map((p) => click(p, '[data-act=cam]')));
const video = (await Promise.all([a, b].map((p) => p.page.waitForFunction(() => [...document.querySelectorAll('.tag.live video')].filter((v) => v.videoWidth > 0).length === 2, null, { timeout: 30000 }).then(() => true, () => false)))).every(Boolean);
console.log('互相看得到視訊', video);
for (let i = 0; i < 3; i++) { await click(a, '[data-act=bot]'); await a.page.waitForTimeout(600); }
await Promise.all([a, b].map((p) => shot(p, 'lobby')));
await click(a, '[data-act=start]');

const t0 = Date.now();
async function play(p) {
  while (Date.now() - t0 < 420000) {
    if (await p.page.$('.board')) return true;
    const did = await p.page.evaluate(() => {
      const hit = (s) => { const el = document.querySelector(s); if (!el || el.disabled) return null; el.click(); return s; };
      const done = hit('.role [data-act=ready]') ?? hit('[data-act=propose]') ?? hit('button.card.yes') ?? hit('button.card.sun') ?? hit('[data-act=sure]');
      if (done) return done;
      const bug = document.querySelector('#night.shut .bug:not(.got)');
      if (bug) { bug.dispatchEvent(new PointerEvent('pointerdown')); return 'bug'; }
      const t = [...document.querySelectorAll('.tag.pickable')];
      if (t.length) { t[Math.floor(Math.random() * t.length)].click(); return 'pick'; }
      return null;
    });
    if (did && !p.seen.has(did)) { p.seen.add(did); await shot(p, `play${p.seen.size}`); }
    await p.page.waitForTimeout(700);
  }
  return false;
}
const ended = (await Promise.all([play(a), play(b)])).every(Boolean);
await Promise.all([a, b].map((p) => shot(p, 'end')));
console.log('兩邊都玩到結算', ended, `${Math.round((Date.now() - t0) / 1000)} 秒`, [...new Set([...a.seen, ...b.seen])].join(' '));
await click(a, '[data-act=again]');
const again = ended && await b.page.waitForSelector('.lobby', { timeout: 15000 }).then(() => true, () => false);
console.log('可以再玩一次', again);
console.log('天黑時抓得到螢火蟲', a.seen.has('bug') || b.seen.has('bug'));
console.log('錯誤', errors.length, errors.slice(0, 5).join('\n'));
await Promise.all([a.browser.close(), b.browser.close()]);
await site.close();
process.exit(musicOff && video && again && !errors.length ? 0 : 1);
