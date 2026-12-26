// 真的開好幾個瀏覽器連線玩完一整局。先執行 npx vite --port 5199 與 node test/broker.mjs 9001。
import { chromium } from 'playwright';
import fs from 'node:fs';

const OUT = process.env.OUT ?? '/tmp/e2e';
const BASE = process.env.BASE ?? 'http://localhost:5199/';
const Q = '?broker=ws://localhost:9001';
fs.mkdirSync(OUT, { recursive: true });
process.on('unhandledRejection', (e) => { console.log('測試中斷', String(e.message).split('\n')[0]); process.exit(1); });
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const errors = [];
async function person(name, viewport, touch) {
  const ctx = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, permissions: ['camera', 'microphone'] });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.stack}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/404|favicon/.test(m.text())) errors.push(`${name}: ${m.text()}`); });
  return { name, page };
}
// 測試機沒有顯示卡：每秒只畫幾格，動畫時間照走
const calm = (page) => page.evaluate(() => { window.world.fps = 5; window.world.maxStep = 0.4; window.world.ratio = 0.8; window.world.resize(); Object.defineProperty(window.world, 'lazy', { value: false, writable: false }); }).catch(() => {});
const tap = (page, s) => page.evaluate((q) => { const el = document.querySelector(q); if (!el || el.disabled) return false; el.click(); return true; }, s).catch(() => false);
const ready = async (page) => { await page.waitForFunction(() => window.world && !document.querySelector('#load:not(.done)'), null, { timeout: 60000 }); await calm(page); };
const shot = (p, n) => p.page.screenshot({ path: `${OUT}/${n}.jpg`, type: 'jpeg', quality: 80 });
const people = await Promise.all([person('phone', { width: 390, height: 844 }, true), person('pc', { width: 1280, height: 720 }, false), person('tablet', { width: 820, height: 1180 }, true)]);
const [host, pc, tab] = people;

await host.page.goto(BASE + Q);
await ready(host.page);
await shot(host, '01-home');
await host.page.fill('#name', '小明');
await tap(host.page, '[data-act=create]');
await host.page.waitForSelector('[data-act=start]', { timeout: 20000 });
const link = host.page.url();
await Promise.all([[pc, '小華'], [tab, '阿姨']].map(async ([p, n]) => {
  await p.page.goto(link);
  await ready(p.page);
  await p.page.fill('#name', n);
  await tap(p.page, '[data-act=enter]');
  await p.page.waitForSelector('.lobby', { timeout: 20000 });
}));
await host.page.waitForFunction(() => window.S().players.length === 3, null, { timeout: 20000 });
await Promise.all(people.map((p) => tap(p.page, '[data-act=cam]')));
const videoOk = await host.page.waitForFunction(() => [...document.querySelectorAll('.tag.live video')].filter((v) => v.videoWidth > 0).length === 3, null, { timeout: 25000 }).then(() => true, () => false);
console.log('三方視訊接通', videoOk);
await tap(host.page, '[data-act=bot]');
await host.page.waitForTimeout(1200);
await Promise.all([shot(host, '02-lobby-phone'), shot(pc, '02-lobby-pc')]);
await tap(host.page, '[data-act=invite]'); await shot(host, '03-invite'); await tap(host.page, '[data-act=close]');
await tap(host.page, '[data-act=setup]'); await shot(host, '04-setup'); await tap(host.page, '[data-act=close]');
await host.page.evaluate(() => { window.sess().host.speed = 0.25; }); // 電腦玩家想快一點
await tap(host.page, '[data-act=start]');

const done = new Set();
const snap = async (p, tag) => { const k = `${tag}-${p.name}`; if (done.has(k)) return; done.add(k); await shot(p, `1-${k}`); };
let reloaded = false;
const t0 = Date.now();
const winner = async () => host.page.evaluate(() => window.S().view?.winner);
while (!(await winner()) && Date.now() - t0 < 560000) {
  await Promise.all(people.map(async (p) => {
    const { page } = p;
    const info = await page.evaluate(() => { const v = window.V?.(); return v && { phase: v.phase, step: v.step, me: window.sess().id, leader: v.leader, team: v.team, size: v.teamSize, order: v.order, role: v.role, voted: v.myVote, card: v.myCard, guess: v.myGuess, killed: v.killed, reason: v.reason, open: !!document.querySelector('.veil'), n: v.results.length }; }).catch(() => null);
    if (!info) return;
    const click = (s) => tap(page, s);
    if (info.phase === 'reveal' && info.open) { await page.waitForTimeout(700); await snap(p, 'role'); await click('.role [data-act=ready]'); }
    if (info.phase === 'team') {
      await snap(p, info.leader === info.me ? 'lead' : 'team');
      if (info.leader === info.me) {
        const next = info.order.find((x) => !info.team.includes(x));
        if (info.team.length < info.size) await page.evaluate((id) => window.tapPlayer(id), next); else { await snap(p, 'ready'); await click('[data-act=propose]'); }
      }
    }
    if (info.phase === 'vote' && info.voted === null) { await snap(p, 'vote'); await click('.card.yes'); }
    if (info.phase === 'voteResult') await snap(p, 'voteResult');
    if (info.phase === 'quest') { if (info.team.includes(info.me) && info.card === null) { await page.waitForTimeout(1500); await snap(p, 'quest'); await click('.card.sun'); } }
    if (info.phase === 'questResult') { const stage = await page.evaluate(() => document.querySelectorAll('.flip.open').length + (document.querySelector('.big-word') ? 10 : 0)); if (stage === 2) await snap(p, 'flip'); if (stage >= 10) { await snap(p, `result${info.n}a`); await page.waitForTimeout(1400); await snap(p, `result${info.n}b`); } }
    if (info.phase === 'finale' && !info.guess) { await snap(p, 'finale'); const t = info.order.find((x) => x !== info.me); await page.evaluate((id) => window.tapPlayer(id), t); await click('[data-act=sure]'); }
  }));
  // 中途重新整理，房主和客人都要能回到同一局
  if (!reloaded && await host.page.evaluate(() => window.S().view.phase === 'team' && window.S().view.results.length === 1)) {
    reloaded = true;
    for (const p of [pc, host]) {
      const before = await p.page.evaluate(() => [window.sess().id, window.V().role]);
      await p.page.reload();
      await p.page.waitForSelector('[data-act=enter]', { timeout: 30000 });
      await ready(p.page);
      await tap(p.page, '[data-act=enter]');
      await p.page.waitForFunction(() => window.V?.(), null, { timeout: 30000 });
      const after = await p.page.evaluate(() => [window.sess().id, window.V().role]);
      console.log(`${p.name} 重新整理後回到原位`, JSON.stringify(before) === JSON.stringify(after));
    }
  }
  await host.page.waitForTimeout(150);
}
console.log('勝方', await winner(), `${Math.round((Date.now() - t0) / 1000)} 秒`);
await pc.page.waitForTimeout(6000);
await Promise.all(people.map((p) => shot(p, `2-end-${p.name}`)));
await host.page.waitForSelector('.board', { timeout: 40000 }).catch(() => {});
await pc.page.waitForSelector('.board', { timeout: 40000 }).catch(() => {});
await Promise.all(people.map((p) => shot(p, `3-board-${p.name}`)));
const same = await Promise.all(people.map((p) => p.page.evaluate(() => window.V().winner)));
console.log('三台裝置結果一致', new Set(same).size === 1);
await tap(host.page, '[data-act=again]');
await pc.page.waitForSelector('.lobby', { timeout: 15000 });
console.log('可以再玩一次', true);
console.log('錯誤', errors.length, errors.slice(0, 6).join('\n'));
await browser.close();
process.exit(videoOk && !errors.length && new Set(same).size === 1 ? 0 : 1);
