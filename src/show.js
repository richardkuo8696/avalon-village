// 表演：把每一步連起來的小特效。光球、震波、石中劍、任務水晶、刺客的飛刀。
// 所有東西都是先做好再重複使用，不會邊玩邊長出新的模型。
import * as THREE from 'three';
import { toon, outline } from './toon.js';
import { glowTexture } from './fx.js';

const SWORD = new THREE.Vector3(0, 1.75, 0);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const GOOD = '#ffd75e';
const EVIL = '#b14dff';

export class Show {
  constructor(world) {
    this.w = world;
    const add = new THREE.Group();
    world.scene.add(add);
    this.rings = Array.from({ length: 6 }, () => {
      const m = new THREE.Mesh(WAVE, new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
        uniforms: { c: { value: new THREE.Color() }, t: { value: 1 } },
        vertexShader: 'varying vec2 p; void main(){ p=position.xz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader: 'varying vec2 p; uniform vec3 c; uniform float t; void main(){ float r=length(p); float w=smoothstep(t-.28,t,r)*smoothstep(t+.015,t-.01,r); gl_FragColor=vec4(c,w*(1.-t)*1.3); }',
      }));
      m.visible = false;
      m.renderOrder = 3;
      add.add(m);
      return m;
    });
    this.orbs = Array.from({ length: 14 }, () => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
      s.visible = false;
      add.add(s);
      return s;
    });
    this.sigils = world.places.map((p) => {
      const g = new THREE.Group();
      const sun = new THREE.Mesh(starShape(), toon({ color: 0xffd23d, emissive: 0xa86400, emissiveIntensity: 0.6 }));
      const moon = new THREE.Mesh(new THREE.OctahedronGeometry(0.34, 0).scale(0.72, 1.25, 0.72), toon({ color: 0xa24dff, emissive: 0x4a0a90, emissiveIntensity: 0.8 }));
      outline(sun, 0.035);
      outline(moon, 0.035);
      g.add(sun, moon);
      g.position.copy(p.pos).setY(p.h + 0.75);
      g.visible = false;
      add.add(g);
      return { g, sun, moon, y: p.h + 0.75, state: null };
    });
    this.knife = new THREE.Group();
    const blade = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.62, 4).rotateX(Math.PI / 2).translate(0, 0, 0.3), toon({ color: 0xf1f6ff, emissive: 0xff4058, emissiveIntensity: 0.25 }));
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.26, 8).rotateX(Math.PI / 2).translate(0, 0, -0.13), toon({ color: 0xc22b3d }));
    outline(blade, 0.02); outline(grip, 0.02);
    this.knife.add(blade, grip);
    this.knife.scale.setScalar(1.3);
    this.knife.visible = false;
    add.add(this.knife);
  }

  spot(id, y = 0.75) { const s = this.w.actors.get(id); return s?.actor ? s.actor.root.position.clone().setY(y) : null; }

  /** 往外擴散的光圈。 */
  wave(at, color = GOOD, size = 2.4, sec = 0.9) {
    const m = this.rings.find((x) => !x.visible) ?? this.rings[0];
    m.visible = true;
    m.position.copy(at).setY(Math.max(0.13, at.y));
    m.scale.setScalar(size);
    m.material.uniforms.c.value.set(color);
    const key = (m.userData.key = {});
    return this.w.tween(sec, (t) => { if (m.userData.key === key) m.material.uniforms.t.value = t; }, (t) => 1 - (1 - t) ** 2).then(() => { if (m.userData.key === key) m.visible = false; });
  }

  /** 拖著尾巴的光球，從一處飛到另一處。 */
  comet(from, to, color, { sec = 0.7, arc = 1.4, size = 0.75 } = {}) {
    const s = this.orbs.find((x) => !x.visible);
    if (!s || !from || !to) return Promise.resolve();
    s.visible = true;
    s.material.color.set(color);
    s.scale.setScalar(size);
    const p = new THREE.Vector3();
    let n = 0;
    return this.w.tween(sec, (t) => {
      p.lerpVectors(from, to, t);
      p.y += Math.sin(t * Math.PI) * arc;
      s.position.copy(p);
      if (n++ % 2 === 0) this.w.fx.burst(p, { n: 1, color, speed: 0.15, size: size * 0.28, life: 0.5 });
    }, (t) => t * t * (3 - 2 * t)).then(() => { s.visible = false; });
  }

  /** 隊長點名：金光從隊長飛到隊員身上。 */
  async choose(leader, id) {
    const to = this.spot(id);
    if (!to) return;
    if (leader !== id) { this.w.emote(leader, 'Interact'); await this.comet(this.spot(leader), to, GOOD, { sec: 0.45, arc: 0.9 }); }
    this.wave(to.setY(0.13), GOOD, 1.1, 0.6);
    this.w.fx.burst(to.setY(0.8), { n: 10, color: GOOD, speed: 1.3, size: 0.14, life: 0.6 });
    this.w.emote(id, 'Jump_Full_Short');
  }

  /** 皇冠交接：上一位隊長把光傳給下一位。 */
  async crown(from, to) {
    if (from && from !== to) await this.comet(this.spot(from, 1.4), this.spot(to, 1.4), GOOD, { sec: 0.9, arc: 1.6, size: 1 });
    const at = this.spot(to);
    if (!at) return;
    this.wave(at.clone().setY(0.13), GOOD, 1.5);
    this.w.fx.burst(at.setY(1.3), { n: 16, color: GOOD, speed: 1.2, size: 0.15, life: 0.9, up: 0.7 });
  }

  /** 投票：每個人把自己的一票丟進石中劍，劍再告訴大家結果。 */
  async votes(votes, ok, onHit = () => {}, alive = () => true) {
    await Promise.all(Object.entries(votes).map(async ([id, yes], i) => {
      await wait(i * 90);
      if (!alive()) return;
      this.w.emote(id, 'Throw');
      await this.comet(this.spot(id, 1), SWORD, yes ? '#5be87a' : '#ff6257', { sec: 0.6, arc: 1.1 });
      if (!alive()) return;
      this.w.fx.burst(SWORD, { n: 5, color: yes ? '#5be87a' : '#ff6257', speed: 1.4, size: 0.13, life: 0.45 });
      onHit(yes);
    }));
    await wait(260);
    if (!alive()) return;
    if (ok) {
      this.w.swordGlow(1.6);
      this.w.beam.show(new THREE.Vector3(0, 0.6, 0), '#ffe08a', 0.55);
      setTimeout(() => this.w.beam.hide(), 1700);
      this.wave(new THREE.Vector3(0, 0.14, 0), GOOD, 4.4, 1.2);
      this.w.fx.burst(SWORD, { n: 34, color: GOOD, speed: 3, size: 0.18, life: 1, up: 1.4 });
    } else {
      const top = new THREE.Vector3(0, 3.1, 0);
      this.wave(new THREE.Vector3(0, 0.14, 0), '#ff6257', 3, 0.7);
      this.w.fx.burst(top, { n: 14, color: '#5a4a78', speed: 0.9, size: 1.1, life: 1.7 });
      this.w.shake = this.w.calm ? 0 : 0.12;
      for (let k = 0; k < 2; k++) { this.comet(top, SWORD, '#fff3a0', { sec: 0.16, arc: 0, size: 1 }); await wait(230); }
    }
  }

  /** 有人出牌了：不說是什麼牌，只看到一顆白光飛進任務地點。 */
  async offer(id, i) {
    const p = this.w.places[i];
    const to = p.pos.clone().setY(p.h * 0.55);
    this.w.emote(id, 'Throw');
    await this.comet(this.spot(id, 1), to, '#dff3ff', { sec: 0.65, arc: 1.2, size: 0.9 });
    this.w.bounce(i, 0.07);
    this.w.fx.burst(to, { n: 14, color: '#dff3ff', speed: 1.8, size: 0.2, life: 0.7 });
  }

  /** 翻牌時，任務地點跟著亮一下。 */
  card(i, ok) {
    const p = this.w.places[i];
    const at = p.pos.clone().setY(p.h * 0.7);
    this.w.bounce(i, ok ? 0.06 : 0.12);
    this.w.fx.burst(at, { n: 18, color: ok ? '#ffe27a' : EVIL, speed: ok ? 2.2 : 1.7, size: ok ? 0.2 : 0.42, life: 0.9, up: 0.8 });
    this.wave(p.pos.clone().setY(0.13), ok ? GOOD : EVIL, 3, 0.8);
    if (!ok) this.w.shake = this.w.calm ? 0 : 0.16;
  }

  /** 每個完成的任務上方，留下一顆太陽星或月亮水晶。 */
  setSigils(results, quiet = false) {
    this.sigils.forEach((s, i) => {
      const st = results[i] ?? null;
      if (s.state === st) return;
      s.state = st;
      s.g.visible = st !== null;
      if (st === null) return;
      s.sun.visible = st;
      s.moon.visible = !st;
      if (quiet) { s.g.scale.setScalar(1); return; }
      this.w.tween(0.9, (t) => s.g.scale.setScalar(Math.max(0.01, t * (1 + Math.sin(t * Math.PI) * 0.7))));
      this.w.fx.burst(s.g.position, { n: 22, color: st ? GOOD : EVIL, speed: 1.9, size: 0.2, life: 0.9 });
    });
  }

  /** 湖中女神：水柱與漣漪圍著被查的人。 */
  async lady(id) {
    const at = this.spot(id, 0.13);
    if (!at) return;
    this.w.beam.show(at, '#62c8ff', 0.6);
    for (let k = 0; k < 4; k++) {
      this.wave(at, '#62c8ff', 1.9, 1.1);
      this.w.fx.burst(at.clone().setY(0.3), { n: 12, color: k % 2 ? '#bfeaff' : '#4fb8ff', speed: 1.1, size: 0.2, life: 1.2, up: 1.7 });
      await wait(420);
    }
    this.w.beam.hide();
  }

  /** 刺客出手：飛刀射向他猜的人。猜中就倒下，猜錯被光盾彈開。 */
  async strike(from, to, hit, alive = () => true) {
    const a = this.spot(from, 0.85);
    const b = this.spot(to, 0.85);
    if (!a || !b) return;
    this.w.setShot({ duel: [a, b] });
    this.w.face(from, b); this.w.face(to, a);
    await wait(900);
    if (!alive()) return;
    this.w.emote(from, 'Throw');
    await wait(380);
    if (!alive()) return;
    this.knife.visible = true;
    const p = new THREE.Vector3();
    await this.w.tween(1.05, (t) => {
      p.lerpVectors(a, b, t * (hit ? 1 : 0.86));
      p.y += Math.sin(t * Math.PI) * 0.75;
      this.knife.position.copy(p);
      this.knife.lookAt(b.x, p.y, b.z);
      this.knife.rotateZ(t * 26);
      this.w.fx.burst(p, { n: 1, color: '#ff4058', speed: 0.2, size: 0.2, life: 0.5 });
    }, (t) => (t < 0.72 ? t * 0.55 : 0.396 + (t - 0.72) * 2.157)); // 先慢動作，再一口氣射過去
    if (!alive()) { this.knife.visible = false; return; }
    this.w.shake = this.w.calm ? 0 : 0.3;
    if (hit) {
      this.knife.visible = false;
      this.wave(b.clone().setY(0.13), '#ff4058', 3.4, 1);
      this.w.fx.burst(b, { n: 40, color: '#ff4058', speed: 3, size: 0.24, life: 1 });
      this.w.emote(to, 'Death_A', { hold: true });
    } else {
      this.w.emote(to, 'Block');
      this.wave(b.clone().setY(0.13), '#6fc3ff', 3.4, 1);
      this.w.fx.burst(p, { n: 40, color: '#8fd6ff', speed: 3, size: 0.22, life: 1 });
      const q = p.clone();
      this.w.tween(0.8, (t) => { this.knife.position.set(q.x + (a.x - q.x) * t * 0.4, q.y + Math.sin(t * Math.PI) * 1.3 - t * 0.7, q.z + (a.z - q.z) * t * 0.4); this.knife.rotateX(0.5); }, (t) => t).then(() => { this.knife.visible = false; });
    }
    await wait(1300);
  }

  update(dt, time) {
    this.sigils.forEach((s, i) => {
      if (!s.g.visible) return;
      s.g.position.y = s.y + Math.sin(time * 1.6 + i) * 0.1;
      s.g.rotation.y = time * 0.9 + i;
    });
  }

  reset() { this.knife.visible = false; this.setSigils([]); }
}

const WAVE = new THREE.RingGeometry(0.02, 1.02, 48, 1).rotateX(-Math.PI / 2);

function starShape() {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 ? 0.2 : 0.42;
    s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: 0.14, bevelEnabled: false }).translate(0, 0, -0.07);
}
