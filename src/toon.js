// 動漫風材質：三階明暗＋俐落的墨線輪廓。
import * as THREE from 'three';

const ramp = new THREE.DataTexture(new Uint8Array([150, 208, 255, 255]), 4, 1, THREE.RedFormat);
ramp.minFilter = ramp.magFilter = THREE.NearestFilter;
ramp.needsUpdate = true;

export const toon = (o = {}) => new THREE.MeshToonMaterial({ gradientMap: ramp, ...o });

const inks = new Map();
function inkMaterial(width, color) {
  const key = width + color;
  if (!inks.has(key)) {
    inks.set(key, new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: { w: { value: width }, c: { value: new THREE.Color(color) } },
      vertexShader: `
        #include <common>
        #include <skinning_pars_vertex>
        attribute vec3 smoothNormal;
        uniform float w;
        void main() {
          vec3 objectNormal = smoothNormal;
          vec3 transformed = position;
          #include <skinbase_vertex>
          #include <skinnormal_vertex>
          #include <skinning_vertex>
          vec4 mv = modelViewMatrix * vec4(transformed, 1.0);
          mv.xyz += normalize(normalMatrix * objectNormal) * w * clamp(-mv.z * 0.1, 0.35, 1.6);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform vec3 c;
        void main() {
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    }));
  }
  return inks.get(key);
}

/** 同一個位置的法線取平均，輪廓線才不會在硬邊裂開。 */
function smoothNormals(g) {
  if (g.attributes.smoothNormal) return;
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const sum = new Map();
  const keys = [];
  for (let i = 0; i < p.count; i++) {
    const k = `${Math.round(p.getX(i) * 2000)},${Math.round(p.getY(i) * 2000)},${Math.round(p.getZ(i) * 2000)}`;
    keys.push(k);
    const s = sum.get(k) ?? sum.set(k, [0, 0, 0]).get(k);
    s[0] += n.getX(i); s[1] += n.getY(i); s[2] += n.getZ(i);
  }
  const out = new Float32Array(p.count * 3);
  keys.forEach((k, i) => { const s = sum.get(k); const l = Math.hypot(...s) || 1; out.set([s[0] / l, s[1] / l, s[2] / l], i * 3); });
  g.setAttribute('smoothNormal', new THREE.BufferAttribute(out, 3));
}

export function outline(mesh, width = 0.02, color = '#2b1d3f') {
  smoothNormals(mesh.geometry);
  const mat = inkMaterial(width, color);
  const o = mesh.isSkinnedMesh ? new THREE.SkinnedMesh(mesh.geometry, mat) : new THREE.Mesh(mesh.geometry, mat);
  if (mesh.isSkinnedMesh) o.bind(mesh.skeleton, mesh.bindMatrix);
  o.frustumCulled = mesh.frustumCulled;
  o.name = 'ink';
  mesh.add(o);
  return o;
}
