// 3D 世界：漂浮在雲海上的村莊、圓桌、角色、巨龍與各種奇觀。
// 省電原則：靜態物件合併成一次繪製、陰影只算一次、手機鎖 30 FPS、過熱自動降畫質、切到背景就停。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loadGLB, makeActor, AVATARS, CAST } from './cast.js';
import { toon, outline } from './toon.js';
import { Show } from './show.js';
import { Particles, makeDragon, makeSky, makeBeam, makeRainbow, makeWaterfall, glowTexture } from './fx.js';

const TAU = Math.PI * 2;
const lerp = THREE.MathUtils.lerp;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** 五個任務地點，最後一關是城堡。 */
export const PLACES = [
  { key: 'windmill', piece: 'building_windmill_blue', at: [-6.1, -3.1], rot: 0.75, scale: 1.55, h: 2.4 },
  { key: 'mine', piece: 'building_mine_blue', at: [-4.1, -7.2], rot: 0.45, scale: 1.45, h: 1.9 },
  { key: 'church', piece: 'building_church_blue', at: [4.1, -7.2], rot: -0.45, scale: 1.55, h: 2.7 },
  { key: 'watermill', piece: 'building_watermill_blue', at: [6.1, -3.1], rot: -0.75, turn: 1.9, scale: 1.55, h: 2.1 },
  { key: 'castle', piece: 'building_castle_blue', at: [0, -9.3], rot: 0, scale: 1.35, h: 5.4 },
];

export class World {
  constructor(canvas) {
    this.canvas = canvas;
    this.mobile = matchMedia('(pointer: coarse)').matches;
    this.fps = this.mobile ? 30 : 60;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.ratio = Math.min(devicePixelRatio || 1, this.mobile ? 1.5 : 2);
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0xbfe4ff, 22, 60);
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
    this.actors = new Map();
    this.tweens = new Set();
    this.mood = { night: 0, evil: 0, dusk: 0 };
    this.moodTo = { night: 0, evil: 0, dusk: 0 };
    this.glow = 0;
    this.shot = 'table';
    this.camPos = new THREE.Vector3(0, 7, 15);
    this.camLook = new THREE.Vector3(0, 0.5, -1);
    this.shake = 0;
    this.time = 0;
    this.onFrame = () => {};
    this.onBang = () => {};
    this.placeState = [];
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  async load() {
    const s = this.scene;
    this.sky = makeSky();
    s.add(this.sky.mesh);
    this.hemi = new THREE.HemisphereLight(0xdff2ff, 0x9a8f6a, 1.9);
    this.sun = new THREE.DirectionalLight(0xffe6b8, 2.7);
    this.sun.position.set(-9, 15, 9);
    this.sun.castShadow = true;
    Object.assign(this.sun.shadow.camera, { left: -13, right: 13, top: 13, bottom: -13, near: 1, far: 42 });
    this.sun.shadow.mapSize.setScalar(this.mobile ? 1024 : 2048);
    this.sun.shadow.normalBias = 0.05;
    s.add(this.hemi, this.sun);

    const kit = await loadGLB('village');
    this.pieces = new Map(kit.scene.children.map((o) => [o.name, o]));
    this.#terrain();
    this.#village();
    this.#plaza();
    this.fx = new Particles(this.mobile ? 500 : 1100);
    s.add(this.fx.points);
    this.dragon = makeDragon();
    this.dragon.group.visible = false;
    s.add(this.dragon.group);
    this.beam = makeBeam();
    this.rainbow = makeRainbow();
    s.add(this.beam.mesh, this.rainbow.mesh);
    this.show = new Show(this);
    this.renderer.shadowMap.needsUpdate = true;
    this.resize();
    addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.#wake(); });
    this.#wake();
  }

  // ---------- 場景 ----------

  /** 把一堆擺好的零件烘成一個網格，整座村莊只要一次繪製。 */
  #bake(list) {
    const geos = [];
    let map = null;
    for (const [name, x, z, rot = 0, scale = 1, y = 0] of list) {
      const src = this.pieces.get(name);
      if (!src) throw new Error('缺少素材 ' + name);
      const place = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot), new THREE.Vector3().setScalar(scale));
      src.updateMatrixWorld(true);
      src.traverse((o) => { if (o.isMesh) { map ??= o.material.map; geos.push(plain(o.geometry).applyMatrix4(o.matrixWorld).applyMatrix4(place)); } });
    }
    const mesh = new THREE.Mesh(mergeGeometries(geos), toon({ map }));
    geos.forEach((g) => g.dispose());
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  #terrain() {
    const tiles = [];
    const R = 6;
    this.edge = [];
    for (let q = -R; q <= R; q++) {
      for (let r = Math.max(-R, -q - R); r <= Math.min(R, -q + R); r++) {
        const x = 2 * (q + r / 2);
        const z = 1.7321 * r;
        const d = Math.hypot(x, z * 1.05);
        if (d > 11.6) continue;
        const rim = d > 9.9;
        tiles.push(['hex_grass', x, z, 0, 1, rim ? -0.16 : 0]);
        if (rim) this.edge.push([x, z]);
      }
    }
    const g = this.#bake(tiles);
    g.castShadow = false;
    g.material.color.set('#c9f5c6'); // 草地偏清爽的綠
    g.position.set(0, 0, -1.6);
    this.scene.add(g);

    // 島的底部：倒掛的岩石
    const rock = new THREE.IcosahedronGeometry(11.2, 5);
    const p = rock.attributes.position;
    const col = [];
    const c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      let [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
      const n = Math.sin(x * 1.3 + z * 0.7) * Math.cos(z * 1.1 - x * 0.5) * 0.9;
      const depth = Math.max(0, -y) / 11.2;
      y = y > 0 ? -0.95 : -0.95 - depth ** 1.5 * 9 - n * depth * 2;
      const k = 1 - depth * 0.25;
      p.setXYZ(i, x * k, y, z * k);
      c.set(depth < 0.35 ? '#b98a5c' : '#8f7f96').multiplyScalar(0.85 + 0.2 * Math.abs(n));
      col.push(c.r, c.g, c.b);
    }
    rock.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const flat = rock.index ? rock.toNonIndexed() : rock;
    flat.computeVertexNormals();
    const under = new THREE.Mesh(flat, toon({ vertexColors: true }));
    under.position.z = -1.6;
    this.scene.add(under);

    // 雲海
    const puff = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), toon({ color: 0xffffff, emissive: 0x8fa8c8, emissiveIntensity: 0.35 }), 90);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 90; i++) {
      const a = (i * 2.399963) % TAU;
      const far = 15 + (i % 30) * 1.15;
      const sz = 2.2 + ((i * 37) % 10) * 0.32;
      m.compose(new THREE.Vector3(Math.cos(a) * far, -7.4 - (i % 5) * 0.5, Math.sin(a) * far - 4), new THREE.Quaternion(), new THREE.Vector3(sz * 1.7, sz * 0.75, sz * 1.3));
      puff.setMatrixAt(i, m);
    }
    this.cloudSea = puff;
    this.scene.add(puff);
  }

  #village() {
    const B = [
      // 房舍沿著廣場兩側
      ['building_home_B_red', -8.6, -0.4, 1.2, 1.35], ['building_home_A_yellow', -8.1, 2.3, 1.7, 1.35], ['building_home_A_red', -8.2, -5.6, 0.7, 1.25],
      ['building_home_B_yellow', 8.7, -0.2, -1.2, 1.35], ['building_home_A_blue', 8.1, 2.4, -1.7, 1.35], ['building_home_B_green', 7.6, -6.2, -0.7, 1.25],
      ['building_tavern_red', -2.2, -8.9, 0.25, 1.2], ['building_market_blue', 2.4, -8.6, -0.25, 1.15],
      ['building_tower_A_blue', -5.8, -9.6, 0.4, 1.15], ['building_tower_A_blue', 5.8, -9.6, -0.4, 1.15],
      ['building_blacksmith_blue', 6.6, 4.9, -2.1, 1.25], ['building_well_blue', -5.9, 4.6, 2, 1.4],
      ['mountain_B_grass_trees', -2.7, -11.6, 0.4, 1.15], ['mountain_A_grass_trees', 2.8, -11.7, 2, 1.2], ['hills_A_trees', -7.8, -8, 0, 1.1], ['hills_B_trees', 8, -8.6, 1, 1.1],
      ['trees_A_large', -9.9, -3.3, 0, 0.95], ['trees_A_medium', 9.8, -3.4, 0, 1], ['trees_B_medium', -7.6, 6.3, 1, 0.9], ['trees_B_small', 7.9, 6.9, 0, 1],
      ['trees_A_medium', -10.2, 1, 2, 0.8], ['trees_B_medium', 10.2, 1.2, 0.6, 0.8],
      ['building_grain', -7.7, -1.7, 0, 0.001], ['tent', -4.6, 6.9, 0.7, 1.5], ['tent', 5.2, 7.2, -0.7, 1.5],
      ['barrel', -7.2, 1.4, 0, 1.6], ['barrel', -7.4, 0.9, 0, 1.6], ['crate_A_big', 7.3, 1.2, 0.4, 1.6], ['crate_long_A', 7.2, 3.4, 1.2, 1.7], ['crate_long_B', -7, 3.4, -1.1, 1.7],
      ['barrel', -4.9, -4.6, 0, 1.6], ['barrel', -4.45, -4.75, 0.6, 1.4], ['resource_lumber', 5.2, -5.4, 0.5, 1.5], ['weaponrack', 5.8, 5.9, 2.4, 1.8], ['sack', 6.9, 0.7, 1, 2],
      ['rock_single_C', -4.4, 7.8, 0, 1.6], ['rock_single_D', 3.6, 8.1, 0, 1.7], ['rock_single_A', 9.2, 5, 0, 2],
    ];
    for (let i = 0; i < 11; i++) { // 小樹點綴外圈
      const a = 0.25 + i * 0.59;
      B.push([i % 2 ? 'tree_single_A' : 'tree_single_B', Math.cos(a) * 9.6, Math.sin(a) * 8.6 - 1.4, a, 0.9 + (i % 3) * 0.18]);
    }
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) B.push(['fence_wood_straight', s * (5.5 + i * 0.95), 8.3 - i * 1.05, s * (Math.PI / 2 - 0.85), 0.95]);
    const paths = this.#paths();
    const town = this.#bake(B);
    outline(town, 0.026);
    this.scene.add(paths, town);

    this.places = PLACES.map((d, i) => {
      const g = new THREE.Group();
      const src = this.pieces.get(d.piece);
      const mat = toon({ map: null });
      const inner = src.clone(true);
      inner.traverse((o) => { if (o.isMesh) { mat.map = o.material.map; o.geometry = plain(o.geometry); o.material = mat; o.castShadow = o.receiveShadow = true; } });
      const solid = [];
      inner.traverse((o) => { if (o.isMesh) solid.push(o); });
      solid.forEach((o) => outline(o, 0.03));
      inner.rotation.y = d.turn ?? 0;
      g.add(inner);
      g.position.set(d.at[0], 0, d.at[1]);
      g.rotation.y = d.rot;
      g.scale.setScalar(d.scale);
      g.userData.place = i;
      this.scene.add(g);
      const spin = [];
      // 只轉葉片和水輪，不能連屋頂一起轉
      inner.traverse((o) => { if (/windmill_top_fan|watermill_wheel/.test(o.name)) spin.push({ o, speed: /windmill/.test(o.name) ? 0.9 : 0.7 }); });
      if (d.key === 'watermill') inner.add(pond());
      return { ...d, group: g, mat, spin, pos: new THREE.Vector3(d.at[0], 0, d.at[1]) };
    });

    this.waterfall = makeWaterfall();
    this.waterfall.mesh.position.set(8.2, 0.03, 3.9);
    this.scene.add(this.waterfall.mesh);
    this.clouds = [];
    for (const [n, x, y, z, k] of [['cloud_big', -11, 8, -16, 1.5], ['cloud_small', 9, 9.5, -18, 1.6], ['cloud_big', 17, 7, -12, 1.3], ['cloud_small', -17, 6, -8, 1.4]]) {
      const c = this.pieces.get(n).clone(true);
      c.traverse((o) => { if (o.isMesh) o.material = toon({ map: o.material.map, emissive: 0x667799, emissiveIntensity: 0.4 }); });
      c.position.set(x, y, z);
      c.scale.setScalar(k);
      this.scene.add(c);
      this.clouds.push(c);
    }
  }

  #paths() {
    const geos = [];
    for (const p of PLACES) {
      const end = new THREE.Vector3(p.at[0], 0, p.at[1]);
      const dir = end.clone().normalize();
      const front = new THREE.Vector3(Math.sin(p.rot), 0, Math.cos(p.rot));
      const curve = new THREE.CatmullRomCurve3([dir.clone().multiplyScalar(3), end.clone().addScaledVector(front, 2), end.clone().addScaledVector(front, 0.7)]);
      geos.push(ribbon(curve, 0.52, 18));
    }
    const m = new THREE.Mesh(mergeGeometries(geos), toon({ color: 0xf0c391 }));
    m.position.y = 0.025;
    m.receiveShadow = true;
    return m;
  }

  #plaza() {
    const g = new THREE.Group();
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 4.65, 0.12, 48), [toon({ color: 0xa79a8f }), toon({ map: plazaTexture() }), toon()]);
    floor.position.y = 0.02;
    floor.receiveShadow = true;
    const wood = toon({ color: 0x9a5a34 });
    const top = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.1, 0.13, 40), [wood, toon({ map: tableTexture() }), wood]);
    top.position.y = 0.62;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.55, 0.6, 12), wood);
    leg.position.y = 0.3;
    top.castShadow = leg.castShadow = top.receiveShadow = true;
    // 石中劍
    const stone = this.#bake([['rock_single_C', 0, 0, 0.4, 2]]);
    stone.position.y = 0.68;
    this.sword = new THREE.Group();
    const steel = toon({ color: 0xeaf4ff, emissive: 0x7fb8ff, emissiveIntensity: 0.35 });
    const gold = toon({ color: 0xffc83d, emissive: 0x8a5200, emissiveIntensity: 0.4 });
    const blade = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.05, 0.85, 4), steel);
    blade.scale.z = 0.35;
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.07, 0.1), gold);
    guard.position.y = 0.44;
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.22, 8), toon({ color: 0x3557b8 }));
    grip.position.y = 0.58;
    const gem = new THREE.Mesh(new THREE.IcosahedronGeometry(0.075, 0), gold);
    gem.position.y = 0.72;
    this.sword.add(blade, guard, grip, gem);
    this.sword.position.y = 1.28;
    this.swordMat = steel;
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffe9a0, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.halo.scale.setScalar(1.9);
    this.halo.position.y = 1.4;
    [top, leg, stone, blade, guard, grip, gem].forEach((o) => outline(o, 0.02));
    g.add(floor, top, leg, stone, this.sword, this.halo);
    this.scene.add(g);
  }

  // ---------- 玩家 ----------

  seat(i, n, me) {
    const k = (((i - Math.max(0, me)) % n) + n) % n;
    const a = Math.PI / 2 + (k / n) * TAU; // 自己永遠坐在最靠近鏡頭的位置
    const [rx, rz] = this.portrait ? [1.95, 2.65] : [2.85, 2.35];
    return new THREE.Vector3(Math.cos(a) * rx, 0.09, Math.sin(a) * rz);
  }

  /** list: [{id, avatar}]，順序就是座位順序。 */
  async setPlayers(list, meId) {
    this.meId = meId;
    this.list = list;
    const ids = new Set(list.map((p) => p.id));
    for (const [id, a] of this.actors) if (!ids.has(id)) { this.#remove(a); this.actors.delete(id); }
    await Promise.allSettled(list.map(async (p) => {
      const old = this.actors.get(p.id);
      if (old && old.look === p.avatar) return;
      if (old) this.#remove(old);
      const slot = { look: p.avatar, id: p.id };
      this.actors.set(p.id, slot);
      const actor = await makeActor(AVATARS[p.avatar]).catch((e) => { this.actors.delete(p.id); throw e; });
      if (this.actors.get(p.id) !== slot) return actor.dispose();
      Object.assign(slot, { actor, ring: this.#ring(AVATARS[p.avatar].color) });
      this.scene.add(actor.root, slot.ring);
      slot.fresh = true;
    }));
    this.#seatAll();
  }
  #remove(s) {
    s.actor?.dispose();
    s.ring?.removeFromParent();
    s.ring?.children.forEach((m) => m.material.dispose());
    s.aura?.removeFromParent();
    s.aura?.material.dispose();
  }

  #ring(color) {
    const g = new THREE.Group();
    const blob = new THREE.Mesh(BLOB, new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false }));
    const r = new THREE.Mesh(RING, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthWrite: false }));
    blob.renderOrder = 1; r.renderOrder = 2;
    g.add(blob, r);
    g.userData.ring = r;
    return g;
  }

  #seatAll(snap = false) {
    const n = this.list?.length ?? 0;
    const me = this.list?.findIndex((p) => p.id === this.meId) ?? -1;
    this.list?.forEach((p, i) => {
      const s = this.actors.get(p.id);
      if (!s?.actor) return;
      s.home = this.seat(i, n, me);
      if (s.away) return;
      if (s.fresh || snap) {
        s.actor.root.position.copy(s.home);
        this.#face(s, new THREE.Vector3(0, 0, 0));
        if (s.fresh) { s.fresh = false; this.#drop(s, i, AVATARS[p.avatar].color); }
      } else if (s.actor.root.position.distanceTo(s.home) > 0.05) this.#walk(s, s.home, 0.6).then(() => this.#face(s, new THREE.Vector3()));
    });
  }
  /** 新朋友從天而降，落地時揚起一圈光。 */
  #drop(s, i, color) {
    const token = (s.walk = {});
    const r = s.actor.root;
    const y = s.home.y;
    if (this.calm) return;
    r.position.y = y + 9;
    this.tween(0.75 + i * 0.09, (t) => { if (s.walk === token) r.position.y = y + 9 * (1 - t); }, (t) => Math.max(0, (t * (0.75 + i * 0.09) - i * 0.09) / 0.75) ** 2).then(() => {
      if (s.walk !== token || !s.actor) return;
      this.show.wave(s.home.clone(), color, 1.3, 0.7);
      this.fx.burst(s.home.clone().setY(0.35), { n: 14, color, speed: 1.6, size: 0.17, life: 0.7 });
      s.actor.play('Jump_Full_Short', { once: true });
    });
  }
  fallen(id) { for (const [k, s] of this.actors) s.fallen = k === id; }
  face(id, to) { const s = this.actors.get(id); if (s?.actor) this.#face(s, to); }
  #face(s, to) { const p = s.actor.root.position; s.yaw = Math.atan2(to.x - p.x, to.z - p.z); }

  #walk(s, to, sec, clip = 'Running_A') {
    const from = s.actor.root.position.clone();
    const d = from.distanceTo(to);
    if (d < 0.05) return Promise.resolve();
    s.yaw = Math.atan2(to.x - from.x, to.z - from.z);
    s.actor.busy = false;
    s.actor.play(clip);
    const token = (s.walk = {});
    return this.tween(sec, (t) => { if (s.walk === token) s.actor.root.position.lerpVectors(from, to, t); }, (t) => t)
      .then(() => { if (s.walk === token) s.actor.play(s.actor.rest ?? 'Unarmed_Idle'); });
  }

  /** 隊伍出發去任務地點，或全部走回圓桌。 */
  async travel(ids, place) {
    const p = this.places[place];
    const front = new THREE.Vector3(Math.sin(p.rot), 0, Math.cos(p.rot));
    const side = new THREE.Vector3(front.z, 0, -front.x);
    await Promise.all(ids.map((id, i) => {
      const s = this.actors.get(id);
      if (!s?.actor) return null;
      s.away = true;
      const to = p.pos.clone().addScaledVector(front, 2.05).addScaledVector(side, (i - (ids.length - 1) / 2) * 0.72).setY(0.03);
      return this.#walk(s, to, 2.3).then(() => { if (s.away) s.yaw = Math.atan2(front.x, front.z); });
    }));
  }
  comeHome() {
    this.rainbow.hide();
    for (const s of this.actors.values()) if (s.away) { s.away = false; if (s.home) this.#walk(s, s.home, 1.8).then(() => this.#face(s, new THREE.Vector3())); }
  }

  emote(id, name, opt = { once: true }) { this.actors.get(id)?.actor?.play(name, opt); }
  burstAt(id, o) { const s = this.actors.get(id); if (s?.actor) this.fx.burst(s.actor.root.position.clone().setY(0.9), o); }

  /** 只有自己看得到的光環：紅＝壞人、紫＝梅林或莫甘娜。 */
  setAuras(map) {
    for (const [id, s] of this.actors) {
      const color = map[id];
      if (!s.actor) continue;
      if (!color) { s.aura?.removeFromParent(); s.aura = null; continue; }
      if (!s.aura) {
        s.aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), transparent: true, depthWrite: false, fog: false, opacity: 0.9 }));
        s.aura.scale.set(2.3, 2.8, 1);
        this.scene.add(s.aura);
      }
      s.aura.material.color.set(color);
    }
  }
  setChosen(ids) {
    for (const [id, s] of this.actors) {
      const on = ids.includes(id);
      if (!!s.chosen === on) continue;
      s.chosen = on;
      if (!s.actor || !s.home || s.away) continue;
      const to = s.home.clone(); // 被選上就往圓桌站前一步
      if (on) { to.x *= 0.84; to.z *= 0.84; }
      this.#walk(s, to, 0.35, 'Walking_A').then(() => { if (!s.away) this.#face(s, new THREE.Vector3()); });
    }
  }
  /** 大家坐下來睡覺，或站起來。 */
  sleep(on, only = null) {
    for (const [id, s] of this.actors) {
      if (!s.actor || (only && !only.includes(id))) continue;
      s.actor.rest = on ? 'Sit_Floor_Idle' : 'Unarmed_Idle';
      s.actor.play(s.actor.rest);
    }
  }
  /** 天亮時，大家抓到的螢火蟲一起飛上天。 */
  fireflies(n) {
    for (let i = 0; i < Math.min(90, n * 2 + 12); i++) this.fx.burst(new THREE.Vector3((Math.random() - 0.5) * 7, 0.4 + Math.random(), (Math.random() - 0.5) * 6), { n: 1, color: i % 3 ? '#e6ff6b' : '#ffd84d', speed: 0.7, size: 0.2, life: 3, up: 1.6 + Math.random() * 1.6 });
  }
  swordGlow(v) { this.glow = v; }
  /** 房子開心地彈一下。 */
  bounce(i, k = 0.1) {
    const p = this.places[i];
    p.kick = 5;
    this.tween(0.7, (t) => p.group.scale.set(p.scale * (1 - Math.sin(t * Math.PI * 3) * k * 0.6 * (1 - t)), p.scale * (1 + Math.sin(t * Math.PI * 3) * k * (1 - t)), p.scale * (1 - Math.sin(t * Math.PI * 3) * k * 0.6 * (1 - t))), (t) => t);
  }
  /** 點到村莊：房子會彈，地面會冒花。回傳點到什麼。 */
  poke(x, y) {
    let hit = -1;
    let min = 0.1 * Math.min(this.w, this.h) + 16;
    this.places.forEach((p, i) => {
      V1.copy(p.pos).setY(p.h * 0.45).project(this.camera);
      const d = Math.hypot((V1.x * 0.5 + 0.5) * this.w - x, (-V1.y * 0.5 + 0.5) * this.h - y);
      if (V1.z < 1 && d < min) { min = d; hit = i; }
    });
    if (hit >= 0) {
      const p = this.places[hit];
      this.bounce(hit, 0.16);
      for (const c of ['#ffd34d', '#ff7aa8', '#6fd0ff']) this.fx.burst(p.pos.clone().setY(p.h), { n: 7, color: c, speed: 1.8, size: 0.17, life: 1, up: 1.2 });
      return 'place';
    }
    RAY.setFromCamera(V1.set((x / this.w) * 2 - 1, 1 - (y / this.h) * 2, 0), this.camera);
    const at = RAY.ray.intersectPlane(GROUND, V2);
    if (!at || Math.hypot(at.x, at.z + 1.6) > 11) return null;
    this.show.wave(at.clone(), '#fff2b0', 0.9, 0.6);
    this.fx.burst(at.clone().setY(0.2), { n: 8, color: ['#ff9ac8', '#ffe27a', '#9be87a', '#8fd6ff'][Math.floor(Math.random() * 4)], speed: 1, size: 0.16, life: 0.9, up: 1.3 });
    return 'ground';
  }

  /** 結局：每個人變回真正的身分。 */
  async unmask(roles) {
    const token = (this.maskToken = {});
    for (const id of this.list.map((p) => p.id)) {
      if (this.maskToken !== token) return;
      const s = this.actors.get(id);
      if (!s?.actor || s.role) continue;
      const look = CAST[roles[id]];
      const actor = await makeActor(look);
      if (this.maskToken !== token || this.actors.get(id) !== s) { actor.dispose(); return; }
      actor.root.position.copy(s.actor.root.position);
      actor.root.rotation.copy(s.actor.root.rotation);
      s.actor.dispose();
      s.actor = actor;
      s.role = roles[id];
      s.look = null; // 下一局重建原本的頭像
      this.scene.add(actor.root);
      this.show.wave(actor.root.position.clone(), look.glow, 1.6, 0.8);
      actor.play(s.fallen ? 'Death_A' : 'Taunt', s.fallen ? { hold: true } : { once: true });
      this.fx.burst(actor.root.position.clone().setY(0.7), { n: 26, color: look.glow, speed: 2, size: 0.2, life: 0.9 });
      await wait(260);
    }
  }

  // ---------- 鏡頭 ----------

  setShot(shot) { this.shot = shot; }
  #shotTarget(pos, look) {
    const pt = this.portrait;
    if (this.shot?.follow !== undefined) { // 跟在隊伍後面走
      const p = this.places[this.shot.follow];
      let n = 0;
      look.set(0, 0, 0);
      for (const s of this.actors.values()) if (s.away && s.actor) { look.add(s.actor.root.position); n++; }
      if (n) look.divideScalar(n); else look.copy(p.pos);
      const back = V3.copy(p.pos).setY(0).normalize().negate();
      pos.copy(look).addScaledVector(back, pt ? 6.2 : 4.6).setY(pt ? 4.6 : 3.1);
      look.lerp(p.pos, 0.35).setY(0.9);
    } else if (this.shot?.duel) { // 刺客與目標的側面
      const [a, b] = this.shot.duel;
      const mid = look.addVectors(a, b).multiplyScalar(0.5);
      const d = V3.subVectors(b, a);
      const len = d.length();
      const side = d.set(-d.z, 0, d.x).normalize();
      if (side.z < 0) side.negate();
      pos.copy(mid).addScaledVector(side, (pt ? 5.4 : 2.6) + len * (pt ? 1.15 : 0.62)).setY(pt ? 3.4 : 2.5);
      look.setY(0.8);
    } else if (typeof this.shot === 'number' || this.shot?.wide !== undefined) {
      const wide = this.shot.wide !== undefined;
      const p = this.places[wide ? this.shot.wide : this.shot];
      const f = new THREE.Vector3(Math.sin(p.rot), 0, Math.cos(p.rot));
      pos.copy(p.pos).addScaledVector(f, (pt ? 9.4 : 6.6) * (wide ? 1.5 : 1)).setY(pt ? 4 + p.h * 0.35 : 2.6 + p.h * 0.35);
      look.copy(p.pos).addScaledVector(f, 0.8).setY(p.h * (wide ? 0.95 : pt ? 0.42 : 0.24));
    } else if (this.shot === 'intro') {
      const a = Math.sin(this.time * 0.09) * 0.45;
      const d = pt ? 27 : 19;
      pos.set(Math.sin(a) * d, pt ? 10 : 7.4, Math.cos(a) * d - 2);
      look.set(0, pt ? 1 : 1.4, -3);
    } else if (this.shot === 'sky') {
      pos.set(0, pt ? 5 : 3.4, pt ? 15 : 11);
      look.set(0, pt ? 4.2 : 4, -7);
    } else {
      // 圓桌：依畫面比例自動退到剛好裝得下所有人
      const halfV = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
      const need = (pt ? 2.75 : 3.7) / (halfV * this.camera.aspect);
      const many = (this.list?.length ?? 0) > 6;
      const d = Math.max(need, pt ? 9 : many ? 10.4 : 8.8); // 人多就站遠一點，名牌才不會疊到任務列
      const tilt = pt ? 0.72 : 0.66;
      pos.set(Math.sin(this.time * 0.13) * 0.25, Math.sin(tilt) * d, Math.cos(tilt) * d);
      look.set(0, pt ? -0.25 : many ? 0.1 : -0.15, pt ? -0.7 : many ? -0.35 : 0);
    }
  }

  // ---------- 天氣與奇觀 ----------

  setMood(m) { Object.assign(this.moodTo, m); }

  /** 依照任務結果替村莊上色：成功發光、失敗焦黑。 */
  setResults(results, quiet = false) {
    this.places.forEach((p, i) => {
      const st = results[i] === undefined ? null : results[i];
      if (this.placeState[i] === st) return;
      this.placeState[i] = st;
      p.mat.color.set(st === false ? '#6d5a80' : '#ffffff');
      p.mat.emissive.set(st === true ? '#5a3c00' : st === false ? '#1c0030' : '#000000');
    });
    this.show.setSigils(results, quiet);
  }

  async triumph(i) {
    const p = this.places[i];
    const top = p.pos.clone().setY(p.h);
    this.beam.show(p.pos, '#ffd86b');
    this.rainbow.show(p.pos.clone().add(new THREE.Vector3(0, -0.4, -1.8)), this);
    this.tween(0.9, (t) => p.group.scale.setScalar(p.scale * (1 + Math.sin(t * Math.PI * 3) * 0.1 * (1 - t))), (t) => t);
    for (let k = 0; k < 6; k++) {
      const at = top.clone().add(new THREE.Vector3((Math.random() - 0.5) * 4, 0.6 + Math.random() * 1.6, (Math.random() - 0.5) * 2));
      this.onBang();
      this.fx.firework(at, ['#ffd34d', '#ff7aa8', '#6fd0ff', '#8cf08a', '#ff9a4d'][k % 5]);
      await wait(330);
    }
    await wait(1200);
    this.beam.hide();
  }

  async disaster(i) {
    const p = this.places[i];
    await this.flyDragon(p, true);
  }

  /** 巨龍：從遠方飛來，對著目標噴紫火，再飛走。 */
  async flyDragon(p, fire) {
    const f = new THREE.Vector3(Math.sin(p.rot), 0, Math.cos(p.rot));
    const s = new THREE.Vector3(f.z, 0, -f.x);
    const h = p.h + 1.5;
    const at = (a, b, y) => p.pos.clone().addScaledVector(f, a).addScaledVector(s, b).setY(y);
    const path = new THREE.CatmullRomCurve3([at(-16, -15, h + 6), at(-7, -7.5, h + 2.2), at(-2.6, -3.4, h + 0.9), at(-0.9, -0.6, h + 0.9), at(-1.6, 2.6, h + 1.8), at(-7, 8, h + 4), at(-16, 17, h + 9)]);
    const flight = (this.flight = {});
    this.dragon.fly(path);
    let hit = false;
    await this.tween(5.2, (t) => {
      if (this.flight !== flight) return;
      this.dragon.at(t);
      if (!fire || t < 0.36 || t > 0.66) return;
      if (!hit) { hit = true; this.shake = this.calm ? 0 : 0.35; p.mat.color.set('#6d5a80'); p.mat.emissive.set('#1c0030'); }
      const m = this.dragon.mouth();
      const to = p.pos.clone().setY(p.h * 0.45).sub(m).normalize();
      this.fx.stream(m, to, 5);
      if (Math.random() < 0.6) this.fx.burst(p.pos.clone().setY(p.h * (0.3 + Math.random() * 0.6)), { n: 5, color: Math.random() < 0.5 ? '#b14dff' : '#ff4d8d', speed: 1.6, size: 0.45, life: 0.8, up: 1.6 });
    }, (t) => t);
    if (this.flight === flight) this.dragon.hide();
  }

  /** 結局：拔出石中劍，或巨龍盤旋。 */
  async finale(good) {
    const token = (this.endToken = {});
    if (good) {
      this.beam.show(new THREE.Vector3(), '#fff0a8', 2.2);
      this.tween(2.4, (t) => { this.sword.position.y = 1.28 + t * 1.5; this.sword.rotation.y = t * TAU * 2; this.swordMat.emissiveIntensity = 0.35 + t; });
      this.rainbow.show(new THREE.Vector3(0, -1.5, -13), this, 3);
      for (let k = 0; this.endToken === token && k < 60; k++) {
        if (!document.hidden && k < 14) this.onBang();
        if (!document.hidden) this.fx.firework(new THREE.Vector3((Math.random() - 0.5) * 13, 4 + Math.random() * 4, -5 - Math.random() * 5), ['#ffd34d', '#ff7aa8', '#6fd0ff', '#8cf08a', '#c08cff'][k % 5]);
        await wait(k < 14 ? 380 : 1500);
      }
    } else {
      const castle = this.places[4];
      while (this.endToken === token) { await this.flyDragon(castle, true); await wait(3000); }
    }
  }
  endFinale() {
    this.endToken = this.maskToken = this.flight = null;
    this.placeState = [];
    this.show.reset();
    this.dragon.hide();
    this.beam.hide();
    this.rainbow.hide();
    this.sword.position.y = 1.28;
    this.sword.rotation.y = 0;
    this.swordMat.emissiveIntensity = 0.35;
    for (const s of this.actors.values()) { s.role = null; s.away = s.fallen = false; if (s.actor) s.actor.rest = 'Unarmed_Idle'; }
  }

  // ---------- 迴圈 ----------

  tween(sec, fn, curve = ease) {
    return new Promise((done) => this.tweens.add({ t: 0, sec, fn, curve, done }));
  }

  resize() {
    const w = (this.w = innerWidth);
    const h = (this.h = innerHeight);
    const was = this.portrait;
    this.portrait = h > w * 1.05;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = this.portrait ? 50 : 42;
    this.camera.updateProjectionMatrix();
    if (was !== undefined && was !== this.portrait) this.#seatAll(true);
  }

  #wake() {
    if (this.raf) return;
    let last = performance.now();
    let slow = 0;
    let quick = 0;
    const loop = (t) => {
      this.raf = document.hidden ? 0 : requestAnimationFrame(loop);
      const dt = (t - last) / 1000;
      const lazy = this.lazy && !this.tweens.size ? Math.min(24, this.fps) : this.fps;
      if (dt < 1 / lazy - 0.004) return;
      last = t;
      this.update(Math.min(dt, this.maxStep ?? 0.1));
      if (!this.asleep) this.renderer.render(this.scene, this.camera);
      // 量每一格的間隔：跟不上就降解析度，讓手機維持涼爽
      const target = 1 / lazy;
      if (dt > target * 1.6 && dt < 0.5) slow++; else quick++;
      if (slow + quick >= 90) {
        if (slow > 45 && !this.maxStep) this.#cooler();
        slow = quick = 0;
      }
    };
    this.raf = requestAnimationFrame(loop);
  }
  #cooler() {
    if (this.ratio > 0.8) { this.ratio = Math.max(0.8, this.ratio * 0.82); this.resize(); } else if (this.fps > 30) this.fps = 30; else if (this.fps > 24) this.fps = 24;
  }
  /** 省電模式：低解析度、24 FPS。 */
  setEco(on) { this.fps = on ? 24 : this.mobile ? 30 : 60; this.ratio = on ? 0.9 : Math.min(devicePixelRatio || 1, this.mobile ? 1.5 : 2); this.resize(); }

  update(dt) {
    this.time += dt;
    for (const w of [...this.tweens]) {
      w.t = Math.min(1, w.t + dt / w.sec);
      w.fn(w.curve(w.t));
      if (w.t >= 1) { this.tweens.delete(w); w.done(); }
    }
    const k = 1 - Math.exp(-dt * 1.6);
    this.mood.night = lerp(this.mood.night, this.moodTo.night, k);
    this.mood.evil = lerp(this.mood.evil, this.moodTo.evil, k);
    this.mood.dusk = lerp(this.mood.dusk, this.moodTo.dusk, k * 0.6);
    this.#light();
    if (this.glow > 0.01) { this.glow *= Math.exp(-dt * 1.4); this.swordMat.emissiveIntensity = 0.35 + this.glow; }

    for (const s of this.actors.values()) {
      if (!s.actor) continue;
      const r = s.actor.root;
      s.actor.mixer.update(dt);
      const d = Math.atan2(Math.sin((s.yaw ?? 0) - r.rotation.y), Math.cos((s.yaw ?? 0) - r.rotation.y));
      r.rotation.y += d * Math.min(1, dt * 9);
      s.ring.position.set(r.position.x, s.away ? 0.05 : 0.1, r.position.z);
      const ring = s.ring.userData.ring;
      const big = s.chosen ? 1.28 + Math.sin(this.time * 5) * 0.08 : 1;
      ring.scale.setScalar(lerp(ring.scale.x, big, Math.min(1, dt * 10)));
      if (s.aura) { s.aura.position.set(r.position.x, 0.75, r.position.z - 0.25); s.aura.material.opacity = 0.82 + Math.sin(this.time * 3) * 0.18; }
    }
    this.places.forEach((p, i) => {
      p.kick = Math.max(0, (p.kick ?? 0) - dt * 2.5);
      for (const x of p.spin) x.o.rotateOnAxis(AXIS_Z, dt * (1 + p.kick * 2.5) * x.speed);
      if (this.placeState[i] === false && Math.random() < dt * 3) this.fx.burst(p.pos.clone().setY(p.h * 0.75), { n: 1, color: '#5b3a78', speed: 0.3, size: 0.8, life: 2.2, up: 0.9 });
      if (this.placeState[i] === true && Math.random() < dt * 4) this.fx.burst(p.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.8, Math.random() * p.h, 0.7)), { n: 1, color: '#ffe27a', speed: 0.15, size: 0.17, life: 1.4, up: 0.4 });
    });
    if (Math.random() < dt * (this.mood.night > 0.5 ? 7 : 3)) { // 白天飄花瓣，夜裡是螢火蟲
      const pt = new THREE.Vector3((Math.random() - 0.5) * 15, 0.5 + Math.random() * 3, (Math.random() - 0.5) * 13);
      this.fx.burst(pt, this.mood.night > 0.5 ? { n: 1, color: '#d9ff7a', speed: 0.25, size: 0.13, life: 3 } : { n: 1, color: '#ffc4dd', speed: 0.5, size: 0.12, life: 3, up: -0.2 });
    }
    this.clouds.forEach((c, i) => { c.position.x += dt * (0.12 + i * 0.04); if (c.position.x > 24) c.position.x = -24; });
    this.cloudSea.rotation.y += dt * 0.004;
    this.halo.material.opacity = Math.min(1, 0.35 + Math.sin(this.time * 2) * 0.12 + this.glow * 0.4);
    this.halo.scale.setScalar(1.9 + this.glow * 1.4);
    this.show.update(dt, this.time);
    this.waterfall.update(this.time);
    this.beam.update(dt, this.time);
    this.rainbow.update(dt);
    this.dragon.update(this.time);
    this.fx.update(dt);

    const c = 1 - Math.exp(-dt * (this.cut ? 1e3 : 2.6));
    this.cut = false;
    this.#shotTarget(V1, V2);
    this.camPos.lerp(V1, c);
    this.camLook.lerp(V2, c);
    this.camera.position.copy(this.camPos);
    if (this.shake > 0.01) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake;
      this.shake *= Math.exp(-dt * 1.5);
    }
    this.camera.lookAt(this.camLook);
    this.sky.mesh.position.copy(this.camera.position);
    this.onFrame();
  }

  #light() {
    const { night, evil, dusk } = this.mood;
    this.sky.set(night, evil, this.time, dusk);
    C1.set('#ffe6b8').lerp(C2.set('#ff9d5c'), dusk * 0.75).lerp(C2.set('#8fb0ff'), night).lerp(C2.set('#ff9ac0'), evil * 0.6);
    this.sun.color.copy(C1);
    this.sun.intensity = lerp(2.7, 1.1, Math.max(night, evil * 0.5));
    C1.set('#dff2ff').lerp(C2.set('#ffd9c4'), dusk * 0.7).lerp(C2.set('#6f7fd8'), night).lerp(C2.set('#c08adf'), evil * 0.6);
    this.hemi.color.copy(C1);
    this.hemi.intensity = lerp(1.9, 1.35, night);
    C1.set('#bfe4ff').lerp(C2.set('#ffc09a'), dusk * 0.8).lerp(C2.set('#232a63'), night).lerp(C2.set('#6a2f6e'), evil * 0.75);
    this.scene.fog.color.copy(C1);
  }

  /** 角色頭頂在螢幕上的位置，給名牌用。 */
  headAt(id, out) {
    const s = this.actors.get(id);
    if (!s?.actor) return false;
    V1.copy(s.actor.root.position);
    V1.y += 1.28 * (s.actor.look.scale ?? 1);
    V1.project(this.camera);
    out.x = (V1.x * 0.5 + 0.5) * this.w;
    out.y = (-V1.y * 0.5 + 0.5) * this.h;
    out.z = V1.z;
    return V1.z < 1;
  }

  /** 點到的是哪位玩家。 */
  pick(x, y) {
    let best = null;
    let min = 0.09 * Math.min(innerWidth, innerHeight) + 14;
    const o = {};
    for (const id of this.actors.keys()) {
      const s = this.actors.get(id);
      if (!s.actor) continue;
      V1.copy(s.actor.root.position).setY(0.6).project(this.camera);
      o.x = (V1.x * 0.5 + 0.5) * innerWidth; o.y = (-V1.y * 0.5 + 0.5) * innerHeight;
      const d = Math.hypot(o.x - x, o.y - y);
      if (d < min) { min = d; best = id; }
    }
    return best;
  }
}

const V1 = new THREE.Vector3();
const V2 = new THREE.Vector3();
const V3 = new THREE.Vector3();
/** 水輪下面的小水池：白邊加藍色水面。 */
function pond() {
  const pos = [];
  const col = [];
  const c = new THREE.Color();
  const disc = (r, y, color) => {
    c.set(color);
    for (let i = 0; i < 28; i++) {
      for (const a of [null, (i + 1) / 28 * TAU, i / 28 * TAU]) {
        const k = a === null ? 0 : r * (1 + 0.05 * Math.sin(a * 3 + 1));
        pos.push(Math.cos(a ?? 0) * k * 0.86, y, Math.sin(a ?? 0) * k * 0.44);
        col.push(c.r, c.g, c.b);
      }
    }
  };
  disc(1, 0.024, '#ffffff');
  disc(0.9, 0.034, '#4aa8f0');
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, toon({ vertexColors: true }));
  m.receiveShadow = true;
  m.position.z = -0.12;
  return m;
}

const RAY = new THREE.Raycaster();
const GROUND = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const C1 = new THREE.Color();
const C2 = new THREE.Color();
const AXIS_Z = new THREE.Vector3(0, 0, 1);
const RING = new THREE.RingGeometry(0.37, 0.47, 36).rotateX(-Math.PI / 2).translate(0, 0.015, 0);
const BLOB = new THREE.PlaneGeometry(1.35, 1.35).rotateX(-Math.PI / 2);

/** 壓縮過的頂點資料還原成一般浮點數，才能合併。 */
function plain(g) {
  const out = new THREE.BufferGeometry();
  for (const [n, size] of [['position', 3], ['normal', 3], ['uv', 2]]) {
    const a = g.attributes[n];
    const f = new Float32Array(a.count * size);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < size; k++) f[i * size + k] = a.getComponent(i, k);
    out.setAttribute(n, new THREE.BufferAttribute(f, size));
  }
  out.setIndex(g.index ? Array.from(g.index.array) : null);
  return out;
}

function ribbon(curve, w, n) {
  const pos = [];
  const idx = [];
  for (let i = 0; i <= n; i++) {
    const p = curve.getPoint(i / n);
    const t = curve.getTangent(i / n);
    const wob = w * (1 + Math.sin(i * 2.1) * 0.08);
    pos.push(p.x - t.z * wob, 0, p.z + t.x * wob, p.x + t.z * wob, 0, p.z - t.x * wob);
    if (i < n) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (g.attributes.normal.getY(0) < 0) { g.setIndex(idx.reverse()); g.computeVertexNormals(); }
  return g;
}

function canvasTexture(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.translate(size / 2, size / 2);
  draw(g, size / 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function plazaTexture() {
  return canvasTexture(1024, (g, R) => {
    g.fillStyle = '#b8a48f';
    g.fillRect(-R, -R, R * 2, R * 2);
    const tones = ['#e8d3b4', '#dcc4a4', '#f0dfc4', '#d4b998'];
    let s = 7;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let ring = 0; ring < 9; ring++) { // 一圈圈的石板
      const r0 = (R * ring) / 9;
      const r1 = (R * (ring + 1)) / 9 - 6;
      const n = Math.max(1, Math.round(ring * 5.2));
      for (let i = 0; i < n; i++) {
        const a = ((i + (ring % 2) * 0.5) / n) * TAU;
        const b = a + TAU / n - 7 / (r1 + 1);
        g.beginPath(); g.arc(0, 0, r1, a, b); g.arc(0, 0, r0 + 2, b, a, true); g.closePath();
        g.fillStyle = tones[Math.floor(rnd() * 4)];
        g.fill();
      }
    }
    g.lineWidth = 16; g.strokeStyle = '#e8a93a';
    g.beginPath(); g.arc(0, 0, R * 0.965, 0, TAU); g.stroke();
  });
}

function tableTexture() {
  return canvasTexture(512, (g, R) => {
    g.fillStyle = '#c67b43'; g.fillRect(-R, -R, R * 2, R * 2);
    for (let i = 0; i < 12; i++) { // 十二等分，像圓桌武士的圓桌
      g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, R * 0.86, (i / 12) * TAU, ((i + 1) / 12) * TAU); g.closePath();
      g.fillStyle = i % 2 ? '#fff0cf' : '#3f7fd0'; g.fill();
    }
    g.lineWidth = 12; g.strokeStyle = '#f3b93b';
    for (const r of [0.86, 0.95]) { g.beginPath(); g.arc(0, 0, R * r, 0, TAU); g.stroke(); }
    g.fillStyle = '#d8503f'; g.beginPath(); g.arc(0, 0, R * 0.36, 0, TAU); g.fill(); g.stroke();
  });
}
