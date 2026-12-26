// 逐項檢查打字、聊天、語音、選人物、選角色。先執行 npm run build 與 node test/broker.mjs 9001。
import { chromium } from 'playwright';
import { preview } from 'vite';

const site = await preview({ base: '/avalon-village/', preview: { port: 5301 } });
const URL0 = 'http://localhost:5301/avalon-village/?broker=ws://localhost:9001';
let bad = 0;
const check = (name, ok, info = '') => { if (!ok) bad++; console.log(ok ? '通過' : '失敗', name, ok ? '' : JSON.stringify(info)); };
const errors = [];
const browsers = [];
async function person(name, viewport, touch) {
  const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=user-gesture-required'] });
  browsers.push(b);
  const ctx = await b.newContext({ viewport, hasTouch: touch, isMobile: touch, permissions: ['camera', 'microphone'] });
  await ctx.addInitScript(() => {
    localStorage.setItem('avl-eco', 'true');
    window.pcs = [];
    const O = RTCPeerConnection;
    window.RTCPeerConnection = class extends O { constructor(...a) { super(...a); window.pcs.push(this); } };
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.stack}`));
  page.on('dialog', () => errors.push(`${name}: 跳出對話框`));
  return page;
}
const loaded = (p) => p.waitForSelector('#load', { state: 'detached', timeout: 60000 });
const click = (p, s) => p.evaluate((q) => { const el = document.querySelector(q); if (!el || el.disabled) return false; el.click(); return true; }, s);
const names = (p) => p.$$eval('.tag .nm b', (l) => l.map((x) => x.textContent));
const until = (p, f, a) => p.waitForFunction(f, a, { timeout: 12000 }).then(() => true, () => false);
const heardBytes = (p) => p.evaluate(async () => { let n = 0; let e = 0; for (const c of window.pcs) for (const s of (await c.getStats()).values()) if (s.type === 'inbound-rtp' && s.kind === 'audio') { n += s.bytesReceived; e += s.totalAudioEnergy; } return [n, e]; });

const a = await person('手機', { width: 390, height: 844 }, true);
const b = await person('電腦', { width: 1280, height: 720 }, false);
await a.goto(URL0);
await loaded(a);

// 打字
check('輸入框沒有被設成不能選字（iPhone 會打不了字）', await a.$eval('#name', (e) => getComputedStyle(e).webkitUserSelect === 'text' && parseFloat(getComputedStyle(e).fontSize) >= 16));
await a.tap('#name');
await a.keyboard.type('小明🐻👨‍👩‍👧‍👦很長的名字會被切掉');
await a.tap('[data-act=avatar][data-d="1"]');
check('換人物時打好的名字還在', (await a.inputValue('#name')).startsWith('小明🐻'));
await a.keyboard.press('Enter');
await a.tap('[data-act=create]');
await a.waitForSelector('[data-act=start]');
check('名字留 8 個字而且表情符號完整', (await names(a))[0] === '小明🐻👨‍👩‍👧‍👦很長的名', await names(a));

const link = await (async () => { await click(a, '[data-act=invite]'); await a.waitForSelector('.qr svg'); await click(a, '[data-act=close]'); const u = new URL(a.url()); u.searchParams.set('openExternalBrowser', '1'); return u.href; })();
await b.goto(link);
await loaded(b);
await b.click('#name');
await b.keyboard.type('<b>壞壞</b>');
await b.keyboard.press('Enter');
await b.waitForSelector('.lobby');
check('按 Enter 就能進房間，奇怪符號不會弄壞畫面', (await until(a, () => document.querySelectorAll('.tag').length === 2)) && !(await a.$('.tag .nm b b')), await names(a));

await b.reload();
await loaded(b);
await b.fill('#name', '小華');
await click(b, '[data-act=enter]');
await b.waitForSelector('.lobby');
check('重新進來可以改名字，而且不會變成兩個人', await until(a, () => { const n = [...document.querySelectorAll('.tag .nm b')].map((x) => x.textContent); return n.length === 2 && n[1] === '小華'; }), await names(a));

// 聊天
await click(b, '[data-act=emotes]');
await b.keyboard.type('我是好人 <img src=x onerror=alert(1)>');
await b.keyboard.press('Enter');
check('電腦打字，手機看得到泡泡', await until(a, () => [...document.querySelectorAll('.talk')].some((x) => x.textContent.startsWith('我是好人 <img'))));
await b.dispatchEvent('#line', 'keydown', { key: 'Enter', keyCode: 229, isComposing: true });
await click(a, '[data-act=emotes]');
await a.tap('#line');
await a.keyboard.type('真的嗎？');
check('聊天視窗沒有超出畫面，送出鈕按得到', await a.evaluate(() => { const r = document.querySelector('[data-act=send]').getBoundingClientRect(); const p = document.querySelector('.paper'); return p.scrollWidth <= p.clientWidth && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('[data-act=send]') !== null; }));
await a.tap('[data-act=send]');
check('手機打字，電腦的對話紀錄看得到', await until(b, () => document.querySelector('.lines')?.textContent.includes('真的嗎？')));
await b.screenshot({ path: '/tmp/duo/chat-pc.jpg', type: 'jpeg', quality: 80 });
await a.screenshot({ path: '/tmp/duo/chat-phone.jpg', type: 'jpeg', quality: 80 });
await click(b, '[data-act=close]');
await click(a, '[data-act=close]');
await a.waitForTimeout(700);
await a.screenshot({ path: '/tmp/duo/bubble-phone.jpg', type: 'jpeg', quality: 80 });

// 語音
await click(a, '[data-act=mic]');
await b.waitForTimeout(3500);
const h1 = await heardBytes(b);
await b.waitForTimeout(1500);
const h2 = await heardBytes(b);
check('只有一個人開麥克風，另一人聽得到聲音', h2[0] > h1[0] && h2[1] > h1[1], [h1, h2]);
check('播放器真的在播，沒有被瀏覽器擋下', await b.evaluate(() => [...document.querySelectorAll('.tag:not(.me) video')].some((v) => v.srcObject?.getAudioTracks().length && !v.paused && !v.muted && getComputedStyle(v).display !== 'none')));
check('自己的聲音不會回放給自己', await a.$eval('.tag.me video', (v) => v.muted));
await click(b, '[data-act=mic]');
check('兩邊可以同時講話', await until(a, () => [...document.querySelectorAll('.tag:not(.me) video')].some((v) => v.srcObject?.getAudioTracks().length)));
await click(a, '[data-act=mic]');
check('關麥克風後對方就收不到', await until(b, () => ![...document.querySelectorAll('.tag:not(.me) video')].some((v) => v.srcObject?.getAudioTracks().length)));
await a.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('', 'NotReadableError'); }; });
await click(a, '[data-act=mic]');
check('麥克風被占用時會說清楚', await until(a, () => document.querySelector('#say').textContent.includes('別的程式')));

// 選人物
await click(b, '.tag.me');
await b.waitForSelector('[data-act=wear]');
const before = await b.$eval('.tag.me', (e) => getComputedStyle(e).getPropertyValue('--c'));
const choice = await b.evaluate(async () => { const l = [...document.querySelectorAll('[data-act=wear]')]; const free = l.filter((x) => !x.disabled); free.at(-1).click(); await new Promise((r) => setTimeout(r, 1500)); return [l.length, l.filter((x) => x.disabled).length, free.at(-1).dataset.i]; });
check('十個人物可以選，別人用的不能選', choice[0] === 10 && choice[1] === 1, choice);
const color = await b.$eval('.tag.me', (e) => getComputedStyle(e).getPropertyValue('--c'));
check('換人物後對方也看到新人物', color !== before && await until(a, (c) => getComputedStyle(document.querySelector('.tag:not(.me)')).getPropertyValue('--c') === c, color), [before, color]);

// 選角色
await click(a, '[data-act=setup]');
const cast = () => a.$$eval('.cast span', (l) => l.map((x) => x.querySelector('b').textContent + (x.querySelector('i')?.textContent ?? '')).join(' '));
const opt = async (k) => { await click(a, `[data-act=opt][data-k=${k}]`); return cast(); };
check('五人預設角色', await cast() === '梅林 派西維爾 亞瑟的忠臣 刺客 莫甘娜', await cast());
check('壞人名額滿時不能再加', await a.$eval('[data-act=opt][data-k=mordred]', (e) => e.disabled));
await opt('morgana');
check('換成莫德雷德', (await opt('mordred')).endsWith('刺客 莫德雷德'), await cast());
await opt('mordred');
check('換成奧伯倫', (await opt('oberon')).endsWith('刺客 奧伯倫'), await cast());
check('都不加就是莫德雷德的爪牙', (await opt('oberon')).endsWith('刺客 莫德雷德的爪牙'), await cast());
check('拿掉派西維爾', (await opt('percival')).startsWith('梅林 亞瑟的忠臣×2'), await cast());
await click(a, '[data-act=opt][data-k=lady]');
check('湖中女神可以打開', await a.$eval('[data-act=opt][data-k=lady]', (e) => e.getAttribute('aria-pressed') === 'true'));
await click(a, '[data-act=close]');
for (let i = 0; i < 3; i++) await click(a, '[data-act=bot]');
await click(a, '[data-act=start]');
await a.waitForSelector('.role', { timeout: 20000 });
await b.waitForSelector('.role', { timeout: 20000 });
check('發到的角色符合設定', (await Promise.all([a, b].map((p) => p.$eval('.role h2', (e) => e.textContent)))).every((r) => ['梅林', '亞瑟的忠臣', '刺客', '莫德雷德的爪牙'].includes(r)));

// 防呆
await click(a, '.role [data-act=ready]');
await click(a, '[data-act=menu]');
await click(a, '[data-act=again]');
check('遊戲中按重新開始會先問', !!(await a.$('#sheet [data-act=sure]')) && !!(await b.$('.game')));
await click(a, '[data-act=close]');
await a.close();
check('房主離開時，客人會看到提示', await b.waitForFunction(() => document.body.classList.contains('nohost'), null, { timeout: 25000 }).then(() => true, () => false));
check('沒有程式錯誤', !errors.length, errors.slice(0, 4));
await Promise.all(browsers.map((x) => x.close()));
await site.close();
process.exit(bad ? 1 : 0);
