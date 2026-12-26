// 角色外觀：10 種村民頭像，以及 8 種身分的造型。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { toon, outline } from './toon.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

export const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const base = import.meta.env?.BASE_URL ?? './';
const cache = new Map();
export const loadGLB = (n) => {
  if (!cache.has(n)) {
    const p = loader.loadAsync(`${base}assets/${n}.glb`);
    cache.set(n, p);
    p.catch(() => cache.delete(n)); // 網路斷了下次再抓
  }
  return cache.get(n);
};

// hue: 衣服色相；color: 名牌與腳下光圈；keep: 要顯示的配件
export const AVATARS = [
  { model: 'knight', hue: 212, color: '#4a96ff', keep: ['Knight_Helmet', 'Badge_Shield'] },
  { model: 'barbarian', hue: 2, color: '#f0503c', keep: ['Barbarian_Hat', 'Mug'] },
  { model: 'rogue', hue: 128, color: '#45b649', keep: [] },
  { model: 'rogue_hooded', hue: 268, color: '#9a63f0', keep: [] },
  { model: 'knight', hue: 46, color: '#f7b52c', keep: ['Round_Shield'], cape: true },
  { model: 'barbarian', hue: 186, color: '#22b8c4', keep: ['Barbarian_Round_Shield'] },
  { model: 'rogue', hue: 330, color: '#f26ba6', keep: [] },
  { model: 'rogue_hooded', hue: 24, color: '#f28a35', keep: [] },
  { model: 'knight', hue: 160, color: '#35c99a', keep: ['Knight_Helmet', 'Spike_Shield'] },
  { model: 'barbarian', hue: 82, color: '#a3c92f', keep: ['Barbarian_Hat'] },
];

export const CAST = {
  merlin: { model: 'mage', hue: 212, keep: ['Mage_Hat', '2H_Staff'], glow: '#6fc3ff' },
  percival: { model: 'knight', hue: 48, keep: ['1H_Sword', 'Badge_Shield'], glow: '#ffd75e' },
  loyal: { model: 'barbarian', hue: 206, keep: ['Barbarian_Hat', 'Mug'], glow: '#8fd6ff' },
  assassin: { model: 'rogue_hooded', hue: 350, keep: ['Knife', 'Knife_Offhand'], glow: '#ff4058' },
  morgana: { model: 'mage', hue: 292, keep: ['Mage_Hat', '1H_Wand', 'Spellbook'], glow: '#e061ff' },
  mordred: { model: 'skeleton_warrior', hue: 350, keep: ['Skeleton_Warrior_Helmet'], glow: '#ff5a3c', scale: 1.12 },
  oberon: { model: 'skeleton_mage', hue: 158, keep: ['Skeleton_Mage_Hat'], glow: '#58f0b2' },
  minion: { model: 'skeleton_minion', hue: 278, keep: [], glow: '#b07cff' },
};

const EXTRAS = /^(1H_|2H_|Knife|Throwable|Mug|Spellbook|Badge_Shield|Rectangle_Shield|Round_Shield|Spike_Shield|Barbarian_Round_Shield)|(_Hat|_Helmet)$/;

/** 只換衣服的色相；皮膚、皮革、金屬保持原色。 */
const texCache = new Map();
function tinted(tex, hue, key) {
  if (texCache.has(key)) return texCache.get(key);
  const img = tex.image;
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height);
  const col = new THREE.Color();
  const hsl = {};
  const memo = new Map();
  for (let i = 0; i < d.data.length; i += 4) {
    const k = (d.data[i] << 16) | (d.data[i + 1] << 8) | d.data[i + 2];
    let v = memo.get(k);
    if (v === undefined) {
      col.setRGB(d.data[i] / 255, d.data[i + 1] / 255, d.data[i + 2] / 255).getHSL(hsl, THREE.LinearSRGBColorSpace);
      const h = hsl.h * 360;
      const cloth = hsl.s > 0.22 && (h > 48 || h < 6);
      if (cloth) { col.setHSL(hue / 360, Math.min(0.88, hsl.s), Math.min(0.62, hsl.l * 1.18 + 0.05), THREE.LinearSRGBColorSpace); v = (Math.round(col.r * 255) << 16) | (Math.round(col.g * 255) << 8) | Math.round(col.b * 255); } else v = k;
      memo.set(k, v);
    }
    d.data[i] = v >> 16; d.data[i + 1] = (v >> 8) & 255; d.data[i + 2] = v & 255;
  }
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = tex.flipY;
  texCache.set(key, t);
  return t;
}

/** 做出一個可以動的角色。 */
export async function makeActor(look) {
  const [gltf, anims] = await Promise.all([loadGLB(look.model), loadGLB('anims')]);
  const root = cloneSkinned(gltf.scene);
  const key = `${look.model}:${look.hue}`;
  const mats = new Map();
  const inked = [];
  root.traverse((o) => {
    if (EXTRAS.test(o.name) && !look.keep.some((k) => o.name === k || o.name.startsWith(k + '_'))) o.visible = false;
    if (!o.isMesh) return;
    o.frustumCulled = false;
    if (!mats.has(o.material)) {
      const eyes = /eyes/i.test(o.name) || /glow/i.test(o.material.name);
      mats.set(o.material, toon({
        map: o.material.map ? tinted(o.material.map, look.hue, key) : null,
        color: o.material.map ? 0xffffff : o.material.color,
        emissive: eyes ? new THREE.Color(look.glow ?? '#ff4040') : new THREE.Color(0),
        side: o.material.side,
      }));
    }
    o.material = mats.get(o.material);
    if (o.visible) inked.push(o);
  });
  inked.forEach((o) => outline(o, 0.022));
  root.scale.setScalar(0.46 * (look.scale ?? 1));
  const mixer = new THREE.AnimationMixer(root);
  const actions = {};
  let now = null;
  const actor = {
    root, mixer, look,
    /** once：播一次後回到待機。 */
    play(name, { once = false, fade = 0.22, speed = 1, hold = false } = {}) {
      const clip = THREE.AnimationClip.findByName(anims.animations, name);
      if (!clip) return 0;
      const a = (actions[name] ??= mixer.clipAction(clip));
      if (now === a && !once) return clip.duration;
      a.reset().setEffectiveTimeScale(speed).setEffectiveWeight(1);
      a.setLoop(once || hold ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
      a.clampWhenFinished = true;
      if (now && now !== a) a.crossFadeFrom(now, fade, false);
      a.play();
      now = a;
      actor.busy = once;
      return clip.duration / speed;
    },
    dispose() { mixer.stopAllAction(); root.removeFromParent(); root.traverse((o) => { if (o.isSkinnedMesh) o.skeleton.dispose(); }); mats.forEach((m) => m.dispose()); },
  };
  mixer.addEventListener('finished', () => { if (actor.busy) { actor.busy = false; actor.play(actor.rest ?? 'Unarmed_Idle'); } });
  actor.play('Unarmed_Idle');
  mixer.update(Math.random() * 2);
  return actor;
}
