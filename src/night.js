// 天黑請閉眼：每台裝置同時照著同一份台詞走，輪到自己才睜眼；其他人閉著眼抓螢火蟲，
// 所以大家的手指都在忙，旁人看不出誰是誰。
import { nightScript } from './engine.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const LINE = {
  close: ['天黑請閉眼', '天黑了，大家請閉眼。'],
  evil: ['壞人請睜眼', '壞人請睜眼，看看你的同伴。'],
  merlin: ['梅林請睜眼', '壞人請閉眼。梅林請睜眼，看看誰是壞人。'],
  percival: ['派西維爾請睜眼', '梅林請閉眼。派西維爾請睜眼，找找梅林。'],
  dawn: ['天亮了', '天亮了，大家請睜眼！'],
};
const MINE = { evil: '點一下同伴，偷偷打招呼', merlin: '紅光是壞人，點一下記住他', percival: '紫光有一位是梅林，點一下記住' };

/** 這個身分在哪一段睜眼。 */
export const wakesAt = (role) => ({ merlin: 'merlin', percival: 'percival', loyal: null, oberon: null, assassin: 'evil', morgana: 'evil', mordred: 'evil', minion: 'evil' })[role];

export class Night {
  /** @param {{el:HTMLElement, icon:object, world:object, sfx:Function, speak:Function, onTurn:Function}} o */
  constructor(o) { Object.assign(this, o, { count: 0, turn: null, on: false }); }

  async run(role, roleSet, alive) {
    const key = (this.key = {});
    const live = () => alive() && this.key === key;
    this.on = true;
    this.count = 0;
    this.el.innerHTML = `<div class="lid up"></div><div class="lid down"></div><div class="bugs"></div><div class="cap"><b></b><small></small></div><div class="jar">${this.icon.jar}<b>0</b></div>`;
    this.el.className = 'on';
    void this.el.offsetWidth;
    const mine = role ? wakesAt(role) : null;
    const extra = { evil: roleSet.includes('oberon') ? '奧伯倫不睜眼' : '', merlin: roleSet.includes('mordred') ? '莫德雷德不會發光' : '' };
    for (const { who, ms } of nightScript(roleSet)) {
      if (!live()) return;
      const [title, say] = LINE[who];
      const awake = who === 'dawn' || who === mine;
      this.speak(say);
      this.#caption(title, who === mine ? MINE[who] : who === 'dawn' ? '' : who === 'close' || !extra[who] ? '點一點，抓螢火蟲' : extra[who]);
      this.el.classList.toggle('shut', !awake);
      if (who === 'close') this.sfx('night');
      this.world.asleep = false;
      this.turn = who === mine ? who : null;
      this.onTurn(who, this.turn);
      const settle = Math.min(900, ms);
      await wait(settle);
      if (!live()) return;
      this.world.asleep = !awake; // 眼睛閉著就不用畫 3D，順便讓手機休息
      const bugs = awake ? null : setInterval(() => live() && this.#bug(), 520);
      await wait(ms - settle);
      clearInterval(bugs);
    }
  }
  #caption(a, b) { const c = this.el.querySelector('.cap'); c.classList.remove('in'); void c.offsetWidth; c.classList.add('in'); c.children[0].textContent = a; c.children[1].textContent = b; }

  #bug() {
    const box = this.el.querySelector('.bugs');
    if (!box || document.hidden || box.childElementCount > 7) return;
    const b = document.createElement('button');
    b.className = 'bug';
    b.setAttribute('aria-label', '螢火蟲');
    b.style.left = `${8 + Math.random() * 84}%`;
    b.style.top = `${36 + Math.random() * 50}%`;
    b.style.setProperty('--dx', `${(Math.random() - 0.5) * 34}vw`);
    b.style.setProperty('--dy', `${-6 - Math.random() * 20}vh`);
    b.addEventListener('animationend', (e) => { if (e.target === b) b.remove(); });
    b.addEventListener('pointerdown', () => {
      if (b.classList.contains('got')) return;
      b.classList.add('got');
      this.count++;
      this.el.querySelector('.jar b').textContent = this.count;
      this.sfx('plink');
      setTimeout(() => b.remove(), 350);
    });
    box.append(b);
  }

  end() {
    if (!this.on) return;
    this.key = null;
    this.on = false;
    this.turn = null;
    this.world.asleep = false;
    this.el.classList.remove('shut');
    this.el.classList.add('bye');
    setTimeout(() => { if (!this.on) { this.el.className = ''; this.el.innerHTML = ''; } }, 800);
  }
}
