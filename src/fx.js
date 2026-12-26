// 特效：粒子、天空、巨龍、光柱、彩虹、瀑布。全部用程式產生，不需要貼圖檔。
import * as THREE from 'three';
import { toon, outline } from './toon.js';

let glow;
export function glowTexture() {
  if (glow) return glow;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.35, 'rgba(255,255,255,.55)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  glow = new THREE.CanvasTexture(c);
  return glow;
}

export class Particles {
  constructor(max) {
    this.max = max;
    this.i = 0;
    this.p = Array.from({ length: max }, () => ({ life: 0 }));
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.col = new THREE.BufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.size = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos);
    g.setAttribute('tint', this.col);
    g.setAttribute('size', this.size);
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: `attribute vec4 tint; attribute float size; varying vec4 vC;
        void main(){ vC=tint; vec4 m=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*m; gl_PointSize=min(180.,size*900./-m.z); }`,
      fragmentShader: `varying vec4 vC; void main(){ float d=length(gl_PointCoord-.5)*2.; if(d>1.)discard;
        float a=smoothstep(1.,.55,d); gl_FragColor=vec4(mix(vC.rgb,vec3(1.),smoothstep(.55,0.,d)*.45),a*vC.a);
        #include <colorspace_fragment>
        }`,
    }));
    this.points.frustumCulled = false;
  }
  #add(x, y, z, vx, vy, vz, color, size, life, g = 0) {
    const o = this.p[(this.i = (this.i + 1) % this.max)];
    C.set(color);
    Object.assign(o, { x, y, z, vx, vy, vz, r: C.r, g: C.g, b: C.b, size, life, full: life, fall: g });
    this.live = true;
  }
  burst(at, { n = 12, color = '#fff', speed = 1, size = 0.2, life = 1, up = 0 } = {}) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283;
      const v = Math.random() * 2 - 1;
      const k = Math.sqrt(1 - v * v) * speed * (0.5 + Math.random() * 0.5);
      this.#add(at.x, at.y, at.z, Math.cos(a) * k, v * speed * 0.7 + up, Math.sin(a) * k, color, size * (0.7 + Math.random() * 0.6), life * (0.7 + Math.random() * 0.5));
    }
  }
  firework(at, color) {
    const n = this.max > 700 ? 46 : 28;
    for (let i = 0; i < n; i++) {
      const y = 1 - (2 * (i + 0.5)) / n;
      const r = Math.sqrt(1 - y * y);
      const a = i * 2.39996;
      const s = 2.6 + Math.random() * 0.5;
      this.#add(at.x, at.y, at.z, Math.cos(a) * r * s, y * s, Math.sin(a) * r * s, i % 6 ? color : '#fff6d0', 0.2, 1.1 + Math.random() * 0.5, 2.1);
    }
  }
  stream(at, dir, n) {
    for (let i = 0; i < n; i++) {
      const j = () => (Math.random() - 0.5) * 1.6;
      const s = 6 + Math.random() * 2;
      this.#add(at.x, at.y, at.z, dir.x * s + j(), dir.y * s + j(), dir.z * s + j(), ['#c65bff', '#ff5ba8', '#ffd0ff', '#7d3bff'][i % 4], 0.42, 0.5 + Math.random() * 0.25);
    }
  }
  update(dt) {
    if (!this.live) return;
    let any = false;
    for (let i = 0; i < this.max; i++) {
      const o = this.p[i];
      if (o.life <= 0) { this.size.array[i] = 0; continue; }
      any = true;
      o.life -= dt;
      const drag = Math.exp(-dt * 1.3);
      o.vx *= drag; o.vz *= drag; o.vy = o.vy * drag - o.fall * dt;
      o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt;
      const t = Math.max(0, o.life / o.full);
      this.pos.array.set([o.x, o.y, o.z], i * 3);
      this.col.array.set([o.r, o.g, o.b, Math.min(1, t * 2.2)], i * 4);
      this.size.array[i] = o.size * (0.45 + 0.55 * t);
    }
    this.live = any;
    this.pos.needsUpdate = this.col.needsUpdate = this.size.needsUpdate = true;
  }
}

export function makeSky() {
  const u = { night: { value: 0 }, evil: { value: 0 }, dusk: { value: 0 }, time: { value: 0 } };
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(90, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: u,
    vertexShader: 'varying vec3 d; void main(){ d=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec3 d; uniform float night, evil, dusk, time;
      float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      vec3 ramp(vec3 a, vec3 b, vec3 c, float y){ return y<.14 ? mix(a,b,smoothstep(-.3,.14,y)) : mix(b,c,smoothstep(.14,.75,y)); }
      void main(){
        vec3 n=normalize(d); float y=n.y;
        vec3 c=ramp(vec3(1.,.95,.86),vec3(.5,.82,1.),vec3(.16,.5,.95),y);
        c=mix(c, ramp(vec3(1.,.78,.5),vec3(1.,.56,.5),vec3(.42,.36,.78),y), dusk);
        c=mix(c, ramp(vec3(.36,.34,.72),vec3(.12,.15,.45),vec3(.04,.05,.2),y), night);
        c=mix(c, ramp(vec3(.98,.45,.42),vec3(.46,.17,.45),vec3(.13,.05,.24),y), evil*.85);
        // 太陽與月亮
        vec3 sd=normalize(vec3(-.42,.36,-.83));
        float s=dot(n,sd);
        vec3 orb=mix(mix(vec3(1.,.93,.6),vec3(1.,.62,.3),dusk),vec3(.93,.96,1.),night); orb=mix(orb,vec3(1.,.32,.3),evil);
        c+=orb*(pow(max(s,0.),60.)*.45+pow(max(s,0.),8.)*.12);
        c=mix(c,orb,smoothstep(.9945,.9955,s));
        // 星星
        vec2 g=vec2(atan(n.x,-n.z)*22.,y*30.); vec2 id=floor(g); float r=h(id);
        vec2 q=fract(g)-.5-(vec2(h(id+3.),h(id+7.))-.5)*.6;
        float dark=max(night,evil*.7);
        c+=step(.86,r)*smoothstep(.09,.0,length(q))*(.6+.4*sin(time*2.+r*90.))*dark*smoothstep(.02,.2,y);
        // 極光
        float a=atan(n.x,-n.z);
        float w=.34+.07*sin(a*3.+time*.25)+.04*sin(a*7.-time*.4);
        float band=smoothstep(0.,.02,y-w)*exp(-max(0.,y-w)*9.)*(.65+.35*sin(a*42.+sin(a*9.+time)*3.));
        c+=mix(vec3(.2,.95,.65),vec3(.62,.35,1.),smoothstep(0.,.22,y-w))*band*night*(1.-evil)*.75;
        gl_FragColor=vec4(c,1.);
      }`,
  }));
  mesh.renderOrder = 10; // 最後才畫，被村莊擋住的天空就不用算
  mesh.frustumCulled = false;
  return { mesh, set(n, e, t, k = 0) { u.dusk.value = k; u.night.value = n; u.evil.value = e; u.time.value = t; } };
}

export function makeDragon() {
  const group = new THREE.Group();
  const skin = toon({ color: 0x7a3fd0 });
  const belly = toon({ color: 0xf08fc0 });
  const horn = toon({ color: 0xffe3a8 });
  const wingMat = toon({ color: 0xd8509a, side: THREE.DoubleSide, emissive: 0x3a0a2a });
  const eye = new THREE.MeshBasicMaterial({ color: 0xffe44d });
  const N = 15;
  const segs = [];
  for (let i = 0; i < N; i++) {
    const g = new THREE.Group();
    const r = i < 5 ? 0.3 + i * 0.09 : 0.68 * (1 - (i - 5) / (N - 4)) + 0.07;
    const b = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), skin);
    b.scale.z = 1.25;
    const u = new THREE.Mesh(new THREE.IcosahedronGeometry(r * 0.85, 1), belly);
    u.position.y = -r * 0.26; u.scale.z = 1.2;
    const c = new THREE.Mesh(new THREE.ConeGeometry(r * 0.32, r * 0.85, 4), horn);
    c.position.y = r * 1.15;
    g.add(b, u, c);
    segs.push(g);
    group.add(g);
  }
  const head = new THREE.Group();
  const skull = new THREE.Mesh(new THREE.IcosahedronGeometry(0.52, 1), skin);
  const snout = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.26, 0.7), skin);
  snout.position.set(0, 0, 0.55);
  const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.62), belly);
  jaw.position.set(0, -0.26, 0.48); jaw.rotation.x = 0.35;
  head.add(skull, snout, jaw);
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), eye);
    e.position.set(s * 0.3, 0.2, 0.36);
    const p = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshBasicMaterial({ color: 0x2a0a30 }));
    p.position.set(s * 0.34, 0.2, 0.46);
    const h = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.7, 6), horn);
    h.position.set(s * 0.27, 0.5, -0.22); h.rotation.x = -0.7; h.rotation.z = -s * 0.25;
    const n = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 5), new THREE.MeshBasicMaterial({ color: 0x2a0a30 }));
    n.position.set(s * 0.13, 0.12, 0.88);
    head.add(e, p, h, n);
  }
  group.add(head);
  const shape = new THREE.Shape();
  shape.moveTo(0, 0); shape.lineTo(1.1, 1.15); shape.lineTo(3.1, 0.75);
  shape.quadraticCurveTo(2.5, 0.2, 2.45, -0.6); shape.quadraticCurveTo(1.9, -0.25, 1.55, -1.05); shape.quadraticCurveTo(1.1, -0.45, 0.45, -1.1); shape.lineTo(0, 0);
  const wg = new THREE.ShapeGeometry(shape, 5).rotateX(Math.PI / 2);
  const wings = [1, -1].map((s) => {
    const w = new THREE.Mesh(wg, wingMat);
    w.scale.set(s * 1.15, 1.15, -1.15);
    segs[4].add(w);
    return { w, s };
  });
  group.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
  for (const g of [...segs, head]) for (const m of g.children.filter((o) => o.material === skin || o.material === horn)) outline(m, 0.03);
  let path = null;
  const P = new THREE.Vector3();
  const T = new THREE.Vector3();
  return {
    group,
    fly(p) { path = p; path.getLength(); group.visible = true; this.at(0); },
    at(t) {
      const L = path.getLength();
      path.getPointAt(Math.min(1, t), head.position);
      path.getTangentAt(Math.min(1, t), T);
      head.lookAt(P.copy(head.position).add(T));
      segs.forEach((g, i) => {
        const k = Math.max(0, t - (0.45 + i * 0.5) / L);
        path.getPointAt(k, g.position);
        g.position.y += Math.sin(t * 34 - i * 0.55) * 0.05 * i;
        path.getTangentAt(k, T);
        g.lookAt(P.copy(g.position).add(T));
      });
    },
    mouth() { return head.localToWorld(P.set(0, -0.1, 1)).clone(); },
    update(time) { if (group.visible) for (const { w, s } of wings) w.rotation.z = s * (0.25 + Math.sin(time * 6.5) * 0.65); },
    hide() { group.visible = false; },
  };
}

export function makeBeam() {
  const u = { c: { value: new THREE.Color('#ffd86b') }, a: { value: 0 }, t: { value: 0 } };
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, 26, 28, 1, true).translate(0, 13, 0), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: u,
    vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'varying vec2 v; uniform vec3 c; uniform float a,t; void main(){ float s=.55+.45*sin(v.x*50.+t*2.+sin(v.y*9.-t*3.)); gl_FragColor=vec4(c,a*s*pow(1.-v.y,1.6)*.6); }',
  }));
  mesh.visible = false;
  let to = 0;
  return {
    mesh,
    show(p, color, k = 1.3) { mesh.position.copy(p); mesh.scale.set(k, 1, k); u.c.value.set(color); to = 1; mesh.visible = true; },
    hide() { to = 0; },
    update(dt, t) { if (!mesh.visible) return; u.t.value = t; u.a.value += (to - u.a.value) * Math.min(1, dt * 2.5); if (!to && u.a.value < 0.02) mesh.visible = false; },
  };
}

export function makeRainbow() {
  const u = { a: { value: 0 }, g: { value: 0 } };
  const mesh = new THREE.Mesh(new THREE.RingGeometry(3.3, 4.7, 64, 1, 0, Math.PI), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: u,
    vertexShader: 'varying vec2 p; void main(){ p=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec2 p; uniform float a,g; void main(){
      float r=(length(p)-3.3)/1.4; float an=1.-atan(p.y,p.x)/3.14159;
      vec3 c=clamp(abs(fract(vec3(0.,2./3.,1./3.)+(1.-r)*.8)*6.-3.)-1.,0.,1.); c=mix(c,vec3(1.),.22);
      gl_FragColor=vec4(c,a*.8*smoothstep(0.,.12,r)*smoothstep(1.,.88,r)*step(an,g)*smoothstep(0.,.12,p.y/4.)); }`,
  }));
  mesh.visible = false;
  let to = 0;
  return {
    mesh,
    show(p, world, k = 1) {
      mesh.position.copy(p); mesh.scale.setScalar(k); mesh.lookAt(world.camera.position.x, p.y, world.camera.position.z);
      mesh.visible = true; to = 1; u.g.value = 0;
    },
    hide() { to = 0; },
    update(dt) {
      if (!mesh.visible) return;
      u.g.value = Math.min(1, u.g.value + dt * 0.8);
      u.a.value += (to - u.a.value) * Math.min(1, dt * 2.5);
      if (!to && u.a.value < 0.02) mesh.visible = false;
    },
  };
}

/** 從島邊流下雲海的瀑布。 */
export function makeWaterfall() {
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(-0.6, 0.02, -3.6), new THREE.Vector3(0.5, 0.02, -2), new THREE.Vector3(0.9, 0.02, -0.2), new THREE.Vector3(2.4, -0.05, 0.9), new THREE.Vector3(3.3, -0.9, 1.5), new THREE.Vector3(3.6, -4, 1.7), new THREE.Vector3(3.7, -9, 1.8)]);
  const n = 46;
  const pos = [];
  const uv = [];
  const idx = [];
  for (let i = 0; i <= n; i++) {
    const p = curve.getPoint(i / n);
    const t = curve.getTangent(i / n);
    const s = new THREE.Vector3(-t.z, 0, t.x);
    if (s.lengthSq() < 0.05) s.set(-0.5, 0, 0.86);
    s.normalize().multiplyScalar(0.42 + (i / n) * 0.35);
    pos.push(p.x - s.x, p.y, p.z - s.z, p.x + s.x, p.y, p.z + s.z);
    uv.push(0, i / n, 1, i / n);
    if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const u = { t: { value: 0 } };
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    side: THREE.DoubleSide, transparent: true, uniforms: u,
    vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec2 v; uniform float t; void main(){
      float w=sin(v.x*17.+sin(v.y*40.-t*5.)*1.2)*.5+.5; float f=step(.82,w*(.6+.4*sin(v.y*60.-t*7.)));
      vec3 c=mix(vec3(.25,.64,.95),vec3(.6,.87,1.),smoothstep(.45,.9,v.y)); c=mix(c,vec3(1.),f*.75+step(.42,abs(v.x-.5))*.6);
      gl_FragColor=vec4(c,smoothstep(1.,.7,v.y)*smoothstep(0.,.02,v.y)); }`,
  }));
  return { mesh, update(t) { u.t.value = t; } };
}

const C = new THREE.Color();
